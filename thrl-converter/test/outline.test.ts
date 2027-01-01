// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { between, outline, paces, points, secondsLeft, words, type Point } from '../src/core/drawing';

// the firmware's own code makes the outline, this page's code reads it
const lab = join(__dirname, '../../oasis-lab'), dir = mkdtempSync(join(tmpdir(), 'outline-')), tool = join(dir, 'outline');
beforeAll(() => { execFileSync('cc', ['-O1', '-o', tool, join(lab, 'format/test_outline.c'), join(lab, 'firmware/main/thrl.c'), '-lm']); });
const made = (text: string) => { writeFileSync(join(dir, 'f'), text); const b = execFileSync(tool, [join(dir, 'f')], { maxBuffer: 1e9 }); return { size: b.length, ...outline(new Uint8Array(b).buffer) }; };
const xy = (p: Point) => [p[1] * Math.cos(p[0]), p[1] * Math.sin(p[0])];
/** the furthest any point of the file is from the outline's line */
function off(all: Point[], thin: Point[]) {
  const line = thin.slice(1).reduce<number[][]>((l, p, i) => { between(thin[i], p, (q) => l.push(xy(q))); return l; }, [xy(thin[0])]);
  return Math.max(...all.map((p) => { const [x, y] = xy(p); return Math.min(...line.map(([a, b]) => Math.hypot(a - x, b - y))); }));
}
const flower = Array.from({ length: 1500 }, (_, i) => `${(i / 40).toFixed(4)} ${(0.5 + 0.45 * Math.sin(i / 23)).toFixed(4)}`).join('\n');

describe('the outline a table sends', () => {
  it('keeps the words, the line and how long it takes', () => {
    const text = readFileSync(join(__dirname, '../examples/two-suns.thrl'), 'utf8'), o = made(text), all = points(text);
    expect(o.words).toEqual(words(text)); expect(o.size).toBeLessThan(text.length / 3); expect(off(all, o.track)).toBeLessThan(0.03);
    expect(secondsLeft(o.track, 0, 15, o.pace) / secondsLeft(all, 0, 15, paces(text, all.length))).toBeCloseTo(1, 1);
  }, 60_000);       // 12,000 points against a line: seconds on a small machine
  it('fits speeds and rests to the thinner line', () => {
    const text = `#@ thrl: 1\n#@ title: "Ä \\"b\\""\n#@ light[1]{point,leds,level}:\n#@   0,all,50\n#@ ball[3]{point,speed,over,rest}:\n#@   100,50,0,0\n#@   700.5,null,0,5000\n#@   900,100,200,0\n${flower}\n`;
    const o = made(text), all = points(text), was = paces(text, all.length);
    expect(o.words.title).toBe('Ä "b"'); expect(o.pace.length).toBe(3); expect(o.track.length).toBeLessThan(all.length);
    const at = (t: Point[], p: number) => xy(t[Math.round(p)]); o.pace.forEach((p, i) => { const [a, b] = at(o.track, p.point), [c, d] = at(all, was[i].point); expect(Math.hypot(a - c, b - d)).toBeLessThan(0.2); });
    expect(Math.abs(secondsLeft(o.track, 0, 15, o.pace) / secondsLeft(all, 0, 15, was) - 1)).toBeLessThan(0.02);
  });
  it('takes long turns, a plain .thr and a file without a track', () => {
    const wide = made('0 0\n400 1\n-100 0.5\n'); expect(wide.track.at(-1)![0]).toBeCloseTo(-100, 3); expect(wide.track.at(-1)![1]).toBeCloseTo(0.5, 4); expect(wide.track.some((p) => Math.abs(p[0] - 400) < 1e-3 && p[1] === 1)).toBe(true);
    const mid = wide.track.find((p) => p[0] >= 200)!; expect(mid[1]).toBeCloseTo(mid[0] / 400, 3);      // evenly, as the ball goes
    expect(made('# a\n\nnot a point\n').track).toEqual([]); expect(made('').track).toEqual([]); expect(made('1 0.5').track.length).toBe(1);
    expect(() => outline(new TextEncoder().encode('#@ thrl: 1\n').buffer as ArrayBuffer)).toThrow();
  });
});
