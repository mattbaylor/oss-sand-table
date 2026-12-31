// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
// @vitest-environment happy-dom
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { carry } from '../src/core/carry';
import { dark, frames, lightAt, put, Ruler, type Frame, type Light } from '../src/core/light';
import type { Point, RGB } from '../src/core/thrl';
import { MAX_LINE, onTable, read, toLight, write } from '../src/core/thrl1';
import { finish, openFile, places, saveProject, STARTERS, lit, type Doc } from '../src/ui/doc';

const T = join(__dirname, 'fixtures/thrl1'), dir = mkdtempSync(join(tmpdir(), 'thrl1-')), bytes = (s: string) => new TextEncoder().encode(s);
/** What the reference reader says a file's LEDs show at some places, and what its checker reports. */
export function reference(text: string, at: readonly number[]): { light: RGB[][]; problems: unknown[]; used: boolean } {
  const f = join(dir, 'x.thrl'); writeFileSync(f, text);
  const py = `import sys, json; sys.path.insert(0, ${JSON.stringify(T)}); import thrl1; d = thrl1.parse(open(${JSON.stringify(f)}, 'rb').read()); print(json.dumps(dict(light=[d.light_at(p) for p in ${JSON.stringify(at)}], problems=d.problems, used=d.light_used)))`;
  return JSON.parse(execFileSync('python3', ['-I', '-B', '-c', py], { encoding: 'utf8', maxBuffer: 1e9 }));
}
const worst = (a: readonly (readonly number[])[], b: readonly (readonly number[])[]) => Math.max(...a.flatMap((c, k) => c.map((v, i) => Math.abs(v - b[k][i]))));

describe('the test files that come with the definition', () => {
  for (const t of JSON.parse(readFileSync(join(T, 'vectors.json'), 'utf8')).tests as any[]) it(t.file, () => {
    const d = read(new Uint8Array(readFileSync(join(T, t.file))));
    expect(d.used).toBe(t.light_used); expect(d.points.length).toBe(t.points); expect(d.problems.length > 0).toBe(t.problems);
    if (!d.used) return;
    const l = toLight(d.rows, d.leds!, d.points.length), r = new Ruler(d.points);
    for (const w of t.light ?? []) { let got = l.map((f) => lightAt(f, w.at, r)); if (w.table) got = onTable(got, w.table.count, w.table.zero, w.table.clockwise); for (const [k, rgb] of Object.entries(w.leds)) (rgb as number[]).forEach((v, i) => expect(Math.abs(got[Number(k)][i] - v), `at ${w.at} LED ${k}`).toBeLessThan(0.005)); }
  });
});

let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }, int = (n: number) => Math.floor(rnd() * n), hex = () => `#${int(16777216).toString(16).padStart(6, '0')}`;
const track = (n: number): Point[] => Array.from({ length: n }, (_, i) => [i * 0.3, 0.5 + 0.4 * Math.sin(i)]);
it('random files show what the reference reader shows, before and after being opened and saved here', () => {
  let most = 0, again = 0; // places a binary fraction can hold: the reference reader's own rounding decides whether a light that has just faded out is dark
  for (let q = 0; q < 60; q++) {
    const pts = track(30), rows: string[] = []; let at = 0;
    for (let i = 0; i < 25; i++) { at = Math.min(29, at + [0, 0, 1, 0.5, 2, 0.125][int(6)]); rows.push(`#@   ${+at.toFixed(3)},${['all', '3', '1-2', '4-0', '0 2'][int(5)]},${rnd() < 0.3 ? 'null' : `"${hex()}"`},${rnd() < 0.3 ? 'null' : [0, 100, 40, 7.5][int(4)]},${[0, 0, 1, 3.5, 8, 40][int(6)]}`); }
    const text = ['#@ thrl: 1', '#@ leds: 5', '#@ points: 30', `#@ light[25]{point,leds,color,level,fade}:`, ...rows, ...pts.map((p) => `${p[0].toFixed(5)} ${p[1].toFixed(5)}`)].join('\n') + '\n';
    const d = read(bytes(text)), l = toLight(d.rows, 5, 30), r = new Ruler(d.points), where = Array.from({ length: 80 }, () => +(rnd() * 29).toFixed(3) + 0.0004), want = reference(text, where);
    const back = write(d.points, l, (p) => p, {}), second = reference(back, where); expect(second.problems).toEqual([]);
    where.forEach((p, i) => { most = Math.max(most, worst(l.map((f) => lightAt(f, p, r)), want.light[i])); again = Math.max(again, worst(second.light[i], want.light[i])); });
  }
  console.log('random files: worst', most.toFixed(4), 'after saving', again.toFixed(4)); expect(most).toBeLessThan(0.01); expect(again).toBeLessThan(0.015);
}, 60000);
it('random keyframes are saved as a file that shows the same light', () => {
  let most = 0;
  for (let q = 0; q < 60; q++) {
    const pts = track(30), r = new Ruler(pts); let l: Light = dark(6);
    for (let i = 0; i < 30; i++) l = put(l, [int(6)], [0, 29, int(30), +(rnd() * 29).toFixed(3)][int(4)], [{ color: hex() }, { bright: int(3) / 2 }, { color: hex(), bright: Math.round(rnd() * 1000) / 1000 }][int(3)], rnd() < 0.6);
    const text = write(pts, l, (p) => p, {}), where = Array.from({ length: 60 }, () => +(rnd() * 29).toFixed(3) + 0.0004), got = reference(text, where); expect(got.problems).toEqual([]);
    if (got.used) where.forEach((p, i) => { most = Math.max(most, worst(l.map((f) => lightAt(f, p, r)), got.light[i])); });
  }
  console.log('random keyframes: worst', most.toFixed(4)); expect(most).toBeLessThan(0.01);
}, 60000);
it('the smallest useful light, and one fade, are one row each', () => {
  let l = put(dark(43), [...Array(43).keys()], 0, { color: '#102040', bright: 1 }, false); l = put(l, [5], 12, { color: '#ff0000' }, false); l = put(l, [0, 1, 2, 7], 20, { bright: 0.5 }, true);
  expect(write(track(30), l, (p) => p, { title: 'Dawn: "one"', by: 'M' }).split('\n').slice(0, 9)).toEqual(['#@ thrl: 1', '#@ title: "Dawn: \\"one\\""', '#@ by: M', '#@ leds: 43', '#@ points: 30', '#@ light[3]{point,leds,color,level,fade}:', '#@   0,all,"#102040",100,0', '#@   0,0-2 7,null,50,20', '#@   12,5,"#ff0000",null,0']);
});
it('a hostile title or comment cannot add lines, and long ones are cut', () => {
  const t = write([[0, 0], [1, 1]], dark(43), (p) => p, { title: 'a\n#@ leds: 3\n' + '"é'.repeat(300) }, ['# x\n#@ leds: 2', 'é'.repeat(300)]), d = read(bytes(t));
  expect(d.problems).toEqual([]); expect(d.leds).toBeUndefined(); expect(t.split('\n').every((x) => bytes(x).length <= MAX_LINE)).toBe(true); expect(reference(t, []).problems).toEqual([]);
});
it('1024 LEDs, every other one lit, stay inside the line limit', () => {
  const l = put(dark(1024), Array.from({ length: 512 }, (_, k) => k * 2), 0, { color: '#ff0000', bright: 1 }, false), t = write(track(5), l, (p) => p, {}), g = reference(t, [2]);
  expect(g.problems).toEqual([]); expect(g.light[0].filter((c) => c[0] === 1).length).toBe(512);
});

const fix = (n: string) => openFile(n, new Uint8Array(readFileSync(join(__dirname, 'fixtures', n))));
it.each(['twin-arc-infinity.thr', 'colorado-flag.svg', 'dawn-spiral.thrl'])('%s: every look, with and without the eye, is saved as it is shown', (n) => {
  for (const s of STARTERS) for (const crossing of ['through', 'eye'] as const) {
    const d: Doc = { ...fix(n), crossing }, light = lit(d, s.make(d)), out = finish(d), at = places(out.to), r = new Ruler(out.points, at), text = write(out.points, light, at.out, d.info, d.comments);
    const where = Array.from({ length: 25 }, (_, i) => +((out.points.length - 1) * (i + 0.37) / 25).toFixed(3)), g = reference(text, where); expect(g.problems).toEqual([]);
    const e = Math.max(...where.map((p, i) => worst(light.map((f) => lightAt(f, at.own(p), r)), g.light[i])));
    const back = openFile('x.thrl', bytes(text)), o2 = finish(back); expect(back.notes).toEqual([]); expect(o2.points.length).toBe(out.points.length); const a2 = places(o2.to), r2 = new Ruler(o2.points, a2), e2 = Math.max(...where.map((p, i) => worst(back.light.map((f) => lightAt(f, a2.own(p), r2)), g.light[i])));
    console.log(n, s.name, crossing, frames(light), 'keyframes', text.split('\n').filter((x) => x.startsWith('#@   ')).length, 'rows', Math.round(text.length / 1000), 'kB; worst', e.toFixed(4), 'opened again', e2.toFixed(4)); expect(e).toBeLessThan(0.02); expect(e2).toBeLessThan(0.02);
  }
}, 120000);

it('a project saved before the format was settled looks the same', () => {
  const d = fix('twin-arc-infinity.thr'), last = d.points.length - 1, f: Frame[] = [{ at: 10, fade: false, color: '#ff8000', bright: 0.2 }, { at: 900.5, fade: true, bright: 1 }, { at: 1500, fade: true, color: '#0040ff', bright: 0 }, { at: 1500.5, fade: false, bright: 0.5 }, { at: last, fade: true, bright: 0 }];
  const l: Light = d.light.map((_, k) => (k === 3 ? f : k === 4 ? [{ at: 400, fade: true, color: '#ffffff', bright: 0.8 }] : [])), old = saveProject({ ...d, light: l }).replace('project":2', 'project":1');
  const now = openFile('x.json', bytes(old)), out = finish(now), at = places(out.to), r = new Ruler(out.points, at); expect(now.light.length).toBe(43); expect(now.light[0]).toEqual([]); for (const x of f) expect(now.light[3].some((y) => y.at === x.at)).toBe(true);
  // by hand: before, brightness was an amount of light and a fade ran evenly along the travelled line
  const u = (a: number, b: number, p: number) => r.travel(a, b, p); let e = 0;
  for (let p = 10; p < 900; p += 7.3) e = Math.max(e, Math.abs(lightAt(now.light[3], p, r)[0] - (0.2 + 0.8 * u(10, 900.5, p)) * (1 - u(10, 1500, p)))); for (let p = 0; p < 400; p += 3.1) e = Math.max(e, Math.abs(lightAt(now.light[4], p, r)[0] - 0.8 * u(0, 400, p)));
  console.log('old project: worst', e.toFixed(4), 'keyframes', frames(l), '->', frames(now.light)); expect(e).toBeLessThan(0.03); expect(carry(dark(3), r)).toEqual(dark(3));
  expect(openFile('x.json', bytes(saveProject(now))).light).toEqual(now.light);
});
it('says when light was left out', () => {
  const b = (n: string) => openFile(n, new Uint8Array(readFileSync(join(T, n))));
  expect(b('bad-points-mismatch.thrl').notes[0]).toMatch(/points/); expect(b('bad-version-2.thrl').notes[0]).toMatch(/left out/); expect(b('bad-bom.thrl').notes[0]).toMatch(/left out/); expect(b('good-basic.thrl').notes).toEqual([]); expect(frames(b('good-basic.thrl').light)).toBeGreaterThan(40);
});
it('the example light opens and shows what the reference reader shows', () => {
  const text = readFileSync(join(__dirname, '../examples/two-suns.thrl'), 'utf8'), d = openFile('two-suns.thrl', bytes(text)), out = finish(d), at = places(out.to), r = new Ruler(out.points, at), where = Array.from({ length: 200 }, (_, i) => (3735 * i) / 199), g = reference(text, where);
  expect(d.notes).toEqual([]); expect(g.problems).toEqual([]); const e = Math.max(...where.map((p, i) => worst(d.light.map((f) => lightAt(f, p, r)), g.light[i]))); expect(e).toBeLessThan(0.005);
});
