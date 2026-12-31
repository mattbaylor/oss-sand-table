// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { Expected, gap, Pace, type Now, type Table } from '../src/live/compare';
import { colours, events, fileName, patiently, Refused, stoppedAt } from '../src/live/feed';
import { openFile } from '../src/ui/doc';

const table: Table = { leds: 43, zero: 102, clockwise: true, dimmer: 1, limit: 500, speed: 6 };
const open = (text: string) => openFile('a.thrl', new TextEncoder().encode(text));
const suns = openFile('two-suns.thrl', new Uint8Array(readFileSync(join(__dirname, '../examples/two-suns.thrl'))));

it('the stream is put together again wherever it is cut', () => {
  const text = 'event: hello\ndata: {"live":1}\n\nevent: later\ndata: {}\n\nevent: frame\ndata: {"t":1,"leds":null}\n\n';
  for (let cut = 1; cut < text.length; cut++) { const got: unknown[] = [], take = events({ hello: (h) => got.push(h), drawing: () => {}, settings: () => {}, frame: (f) => got.push(f) }); take(text.slice(0, cut)); take(text.slice(cut)); expect(got).toEqual([{ live: 1 }, { t: 1, leds: null }]); }
});
it('file names come out as the table wants them', () => {
  expect(fileName('Two suns on Twin Arc Infinity')).toBe('two-suns-on-twin-arc-i.thrl'); expect(fileName('Ünï / *')).toBe('uni.thrl'); expect(fileName('日本')).toBe('drawing.thrl'); expect(fileName('x'.repeat(60)).length).toBeLessThanOrEqual(27);
});
it("a file's LED lands on the table LED at the same angle, dimmed and held under the power limit", () => {
  const e = new Expected(open('#@ thrl: 1\n#@ leds: 43\n#@ points: 2\n#@ light[1]{point,leds,color,level,fade}:\n#@   0,0,"#ff0000",100,0\n0 0.5\n1 0.5\n'), { ...table, dimmer: 0.5 }), l = e.leds(0);
  const lit = l.map((c, k) => (c[0] > 0 ? k : -1)).filter((k) => k >= 0); expect(lit).toEqual([12]); expect(l[12][0]).toBeCloseTo(0.5, 6); // 102 - 12 x 8.37 = 1.5 degrees
  const all = new Expected(open('#@ thrl: 1\n#@ leds: 43\n#@ points: 2\n#@ light[1]{point,leds,color,level,fade}:\n#@   0,all,"#ffffff",100,0\n0 0.5\n1 0.5\n'), table).leds(0);
  expect(Math.round(all[0][0] * 255)).toBe(49); // the feed's own figure for full white
});
it('a table that does what the file says shows no gap; one that does not, shows where', () => {
  const e = new Expected(suns, table);
  for (const place of [3.5, 1324, 1390.5, 2800.25, 3735]) {
    const [x, y] = e.ball(place), now: Now = { t: 0, state: 'moving', file: '', place, x, y, leds: colours(e.leds(place).flat().map((v) => v * 255)) }, g = gap(e, now); expect(g.ball).toBeLessThan(1e-6); expect(g.steps).toBeLessThan(1e-6);
    const off = gap(e, { ...now, x: x + 0.05, leds: now.leds.map((c, k) => (k === 7 ? [c[0], c[1] + 0.2, c[2]] : c)) }); expect(off.ball).toBeCloseTo(4.92, 2); expect(off.led).toBe(7); expect(off.steps).toBeCloseTo(51, 3);
  }
});
it('time is compared from where watching began, without pauses', () => {
  const e = new Expected(suns, table), p = new Pace(e), at = (t: number, place: number): Now => ({ t, state: 'moving', file: '', place, x: 0, y: 0, leds: [] }), a = e.time(500);
  let t = 100; for (let q = 500; q <= 700; q += 0.25) p.add(at(t + (e.time(q) - a) * 1.1, q), true); expect(p.real / p.expected).toBeCloseTo(1.1, 3);
  const was = p.real; p.add(at(t + (e.time(700) - a) * 1.1 + 3, 700), false); expect(p.real).toBe(was);
  p.add(at(5000, 900), true); expect(p.real).toBe(0); // a long gap starts the count again
});
it('a drawing that ended early says where; one that finished, or still runs, does not', () => {
  const d = { run: 1, playing: false, points: 987 }; expect(stoppedAt(d, 18.3)).toBe(18); expect(stoppedAt(d, 0)).toBe(0); expect(stoppedAt(d, 986)).toBeUndefined(); expect(stoppedAt(d, 985.9)).toBeUndefined();
  expect(stoppedAt({ ...d, playing: true }, 18)).toBeUndefined(); expect(stoppedAt({ ...d, run: 0 }, 0)).toBeUndefined(); expect(stoppedAt(d, undefined)).toBeUndefined();
});
it('a refusal right after a stop is tried again, any other is not', async () => {
  let n = 0; expect(await patiently(async () => { if (++n < 4) throw new Refused('that file is playing', 409); return 'ok'; }, 9, 1)).toBe('ok'); expect(n).toBe(4);
  n = 0; await expect(patiently(async () => { n++; throw new Refused('that file is playing', 409); }, 5, 1)).rejects.toThrow('that file is playing'); expect(n).toBe(5);
  n = 0; await expect(patiently(async () => { n++; throw new Refused('too big', 413); }, 5, 1)).rejects.toThrow('too big'); expect(n).toBe(1);
});
