// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { analyse, CUSTOM } from '../src/core/arm';
import { alter, angles, clear, copy, dark, frames, lightAt, mirror, nearest, OASIS_MINI, paste, picks, put, relayout, remove, Ruler, slide, thin, valueAt, type Light } from '../src/core/light';
import type { Point } from '../src/core/thrl';
import { Timeline } from '../src/core/timeline';
import { finish, lit, openFile, places, STARTERS } from '../src/ui/doc';

const line: Point[] = [[0, 1], [0, 0], [Math.PI, 0], [Math.PI, 1]], r = new Ruler(line), G = OASIS_MINI;
it('a turn at the centre has a length of its own', () => { expect(r.length).toBeCloseTo(2 + 0.1 * Math.PI); for (const p of [0, 0.3, 1.5, 2.2, 3]) expect(r.place(r.at(p))).toBeCloseTo(p); });
it('jumps, fades and leaves the other value alone', () => {
  let l = put(dark(43), [5], 0.5, { color: '#ff0000', bright: 0.4 }, false); l = put(l, [5], 1.5, { bright: 0.8 }, true);
  expect(lightAt(l[5], 0.4, r)).toEqual([0, 0, 0]); expect(lightAt(l[5], 0.5, r)).toEqual([0.4 ** 2.2, 0, 0]); expect(valueAt(l[5], 2, r)).toEqual({ color: '#ff0000', bright: 0.8 });
  expect(lightAt(l[5], 1, r)[0]).toBeCloseTo(0.6 ** 2.2); expect(lightAt(l[4], 2, r)).toEqual([0, 0, 0]);
  expect(l[4]).toBe(put(l, [5], 1, { bright: 0 }, false)[4]);
});
it('slides, copies, pastes and deletes', () => {
  const l = put(put(dark(43), [1, 2], 0.2, { bright: 1 }, false), [1], 0.4, { bright: 0 }, true), p = picks([[1, 0.2], [1, 0.4]]);
  const s = slide(l, p, 0.1, r); expect(s.light[1].map((f) => +f.at.toFixed(4))).toEqual([0.3, 0.5]); expect(s.light[2]).toBe(l[2]); expect([...s.picked.get(1)!].length).toBe(2);
  const v = paste(l, copy(l, p, r), 2.1, [7, 8], r); expect(v.light[7].map((f) => +f.at.toFixed(4))).toEqual([2.1, 2.3]); expect(v.light[8]).toEqual(v.light[7]);
  const two = paste(l, copy(l, picks([[1, 0.2], [2, 0.2]]), r), 1, [42], r); expect(two.light[42].length).toBe(1); expect(two.light[0].length).toBe(1);
  expect(remove(l, p)[1]).toEqual([]); expect(alter(l, p, { fade: true })[1].every((f) => f.fade)).toBe(true);
});
it('thins a recording without changing it, and clears only what was recorded over', () => {
  let l: Light = put(dark(43), [3], 0.5, { color: '#00ff00' }, false);
  for (let i = 0; i <= 100; i++) l = put(l, [3], 0.1 + i * 0.005, { bright: i < 50 ? i / 50 : 1 - (i - 50) / 50 }, i > 0);
  const t = thin(l, [3], 'bright', 0.1, 0.6, r); expect(t[3].length).toBeLessThan(6); for (let p = 0.1; p < 0.6; p += 0.013) expect(valueAt(t[3], p, r).bright).toBeCloseTo(valueAt(l[3], p, r).bright, 1);
  const c = clear(t, [3], 'bright', 0, 3); expect(c[3]).toEqual([{ at: 0.5, fade: false, color: '#00ff00' }]);
});
it('fits any number of LEDs', () => {
  for (const g of [G, { count: 60, zero: 30, clockwise: true }, { count: 1, zero: 0, clockwise: true }]) angles(g).forEach((a, k) => { expect(nearest(g, a)).toBe(k); expect(nearest(g, a + 720)).toBe(k); });
  const l = put(dark(43), [0, 1], 0, { bright: 1 }, false), to = { count: 144, zero: 0, clockwise: false }; expect(relayout(l, G, to).filter((f) => f.length).length).toBeCloseTo((2 / 43) * 144, -1);
  expect(mirror(l, G)[42].length).toBe(1); expect(mirror(mirror(l, G), G)).toEqual(l);
});
it.each(['twin-arc-infinity.thr', 'dawn-spiral.thrl', 'colorado-flag.svg'])('ready-made looks on %s become keyframes that look the same', (name) => {
  const d = openFile(name, new Uint8Array(readFileSync(join(__dirname, 'fixtures', name))));
  for (const s of STARTERS) {
    const cues = s.make(d), t0 = performance.now(), l = lit(d, cues), ms = performance.now() - t0, out = finish({ ...d, cues }), at = places(out.to), rule = new Ruler(out.points, at);
    const t = new Timeline(out.points, out.cues, 0.3, analyse(out.points, CUSTOM).dur), run = t.player(); let worst = 0, sum = 0, n = 0;
    for (let i = 1; i < 400; i++) { const x = t.start + ((t.end - t.start) * i) / 400, b = t.ball(x), want = run(x).ring(angles(G), x, b.s, (b.theta * 180) / Math.PI), p = at.own(t.placeAt(x)); want.forEach((c, k) => { const got = lightAt(l[k], p, rule); c.forEach((v, q) => { const e = Math.abs(v - got[q]); worst = Math.max(worst, e); sum += e; n++; }); }); }
    const places_ = new Set(l.flatMap((f) => f.map((x) => x.at))).size, near = l.flat().map((x) => x.at).sort((a, b) => a - b); let burst = 0; for (let i = 0, j = 0; j < near.length; j++) { while (near[j] - near[i] > 64) i++; burst = Math.max(burst, j - i + 1); }
    console.log(name, s.name, frames(l), 'keyframes at', places_, 'places,', burst, 'within 64 points; worst', worst.toFixed(3), 'mean', (sum / n).toFixed(4), Math.round(ms), 'ms');
    expect(worst).toBeLessThan(0.08);
  }
});
