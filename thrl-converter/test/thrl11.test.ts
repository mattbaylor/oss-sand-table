// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
// @vitest-environment happy-dom
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, describe, it } from 'vitest';
import { alter, lightAt, picks, put, Ruler } from '../src/core/light';
import type { Point, RGB } from '../src/core/thrl';
import { read, toLight, write } from '../src/core/thrl1';
import { finish, openFile, places, saveProject, type Doc } from '../src/ui/doc';
import { measure } from '../src/ui/fixes';
import { CUSTOM } from '../src/core/arm';
import { Timeline } from '../src/core/timeline';

/** THRL 1.1 against the approved text's own reader and test files, where they live. */
const F = join(__dirname, '../../oasis-lab/format'), T = join(F, 'tests-1.1'), dir = mkdtempSync(join(tmpdir(), 'thrl11-')), bytes = (s: string) => new TextEncoder().encode(s);
type Journey = [ms: number, place: number][];
interface Said { light: (RGB[] | null)[]; speed: number[]; rests: [number, number][]; problems: [number, string][] }
/** What the reference reader says of many files at once. */
function reference(jobs: { text: string; journeys?: Journey[]; at?: number[] }[]): Said[] {
  const f = join(dir, 'jobs.json'); writeFileSync(f, JSON.stringify(jobs));
  const py = `import sys, json; sys.path.insert(0, ${JSON.stringify(F)}); import thrl1_1 as T
out = []
for j in json.load(open(${JSON.stringify(f)})):
    d = T.parse(j['text'].encode()); out.append(dict(light=[d.light_at(None, w) for w in j.get('journeys', [])], speed=[d.speed_at(p) for p in j.get('at', [])], rests=d.rests(), problems=d.problems))
print(json.dumps(out))`;
  return JSON.parse(execFileSync('python3', ['-I', '-B', '-c', py], { encoding: 'utf8', maxBuffer: 1e9 }));
}
/** When a journey first gets to a place, as the reference reader has it. */
const reach = (w: Journey) => (p: number) => { const i = w.findIndex(([, q]) => q >= p - 1e-9); if (i < 0) return Infinity; const [t, q] = w[i]; if (!i || q <= p + 1e-9) return t; const [t0, q0] = w[i - 1]; return t0 + ((p - q0) / (q - q0)) * (t - t0); };
const shown = (d: Pick<Doc, 'light'>, pts: readonly Point[], w: Journey) => { const r = new Ruler(pts, undefined, reach(w)), [t, p] = w[w.length - 1]; return d.light.map((f) => lightAt(f, p, r, t)); };
const worst = (a: readonly (readonly number[])[], b: readonly (readonly number[])[]) => Math.max(...a.flatMap((c, k) => c.map((v, i) => Math.abs(v - b[k][i]))));
/** opened and saved again without a change */
const again = (text: string) => { const d = openFile('x.thrl', bytes(text)), out = finish(d); return write(out.points, d.light, places(out.to).out, d.info, d.comments, d.ball); };

describe('the test files that come with THRL 1.1', () => {
  for (const t of JSON.parse(readFileSync(join(T, 'vectors.json'), 'utf8')).tests as any[]) it(t.file, () => {
    const data = new Uint8Array(readFileSync(join(T, t.file))), d = read(data), text = new TextDecoder().decode(data);
    expect(d.used).toBe(t.light_used); expect(d.points.length).toBe(t.points); expect(d.problems.length > 0, d.problems.join()).toBe(t.problems);
    const js = (t.light ?? []).map((w: any) => w.journey as Journey), at = (t.speed ?? []).map((w: any) => w.at as number), saved = again(text), [g] = reference([{ text: saved, journeys: js, at }]);
    expect(g.problems).toEqual([]);
    if (t.rests) { expect(d.ball.filter((b) => b.rest).map((b) => [b.at, b.rest])).toEqual(t.rests); expect(g.rests).toEqual(t.rests); }
    (t.speed ?? []).forEach((w: any, i: number) => expect(Math.abs(g.speed[i] - w.is), `speed at ${w.at}`).toBeLessThan(0.005));
    (t.light ?? []).forEach((w: any, i: number) => {
      const here = shown({ light: toLight(d.rows, d.leds!, d.points.length) }, d.points, w.journey);
      for (const [k, rgb] of Object.entries(w.leds)) (rgb as number[]).forEach((v, c) => { expect(Math.abs(here[Number(k)][c] - v), `shown, ${JSON.stringify(w.journey)} LED ${k}`).toBeLessThan(0.005); expect(Math.abs((g.light[i]?.[Number(k)][c] ?? 0) - v), `saved, ${JSON.stringify(w.journey)} LED ${k}`).toBeLessThan(0.005); });
    });
  });
});

let seed = 11; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }, int = (n: number) => Math.floor(rnd() * n), pick = <V>(...v: V[]) => v[int(v.length)], hex = () => `#${int(16777216).toString(16).padStart(6, '0')}`;
const track = (n: number): Point[] => Array.from({ length: n }, (_, i) => [i * 0.3, 0.5 + 0.4 * Math.sin(i)]);
const lines = (pts: readonly Point[]) => pts.map((p) => `${p[0].toFixed(5)} ${p[1].toFixed(5)}`);
/** A ball that hurries, dawdles and stands still, in ways no table would, ending at a moment of its own. */
function journey(last: number): Journey { const w: Journey = [[0, 0]]; let t = 0, p = 0; const stop = rnd() * last; while (p < stop) { t += Math.round(rnd() * 3000); if (rnd() < 0.75) p = Math.min(last, +(p + rnd() * 5).toFixed(2)); w.push([t, p]); } if (rnd() < 0.3) w.push([t + 2000, last], [t + 2000 + int(4000), last]); return w; }
const lightRow = (at: number, leds: string) => `#@   ${+at.toFixed(3)},${leds},${rnd() < 0.3 ? 'null' : `"${hex()}"`},${rnd() < 0.3 ? 'null' : pick(0, 100, 40, 7.5)},${Math.min(pick(0, 0, 1, 3.5, 8, 40), +(29 - at).toFixed(3))},${pick<unknown>('null', 'null', 0, 700, 2500, 9000)}`;
it('random files keep their light, speeds and rests when opened and saved', () => {
  const jobs: { text: string; journeys: Journey[]; at: number[] }[] = [];
  for (let q = 0; q < 300; q++) {
    const pts = track(30), rows: string[] = [], ball: string[] = []; let at = 0;
    for (let i = 0; i < 25; i++) { at = Math.min(29, at + pick(0.25, 1, 0.5, 2, 0.125)); const f = lightRow(at, pick('all', '3', '1-2', '4-0', '0 2')); rows.push(f); }
    at = 0; for (let i = 0; i < 8; i++) { at = Math.min(28.9, at + 0.1 + rnd() * 5); ball.push(`#@   ${at.toFixed(3)},${rnd() < 0.3 ? 'null' : 1 + int(100)},${pick(0, 1.5, 4, 12)},${pick(0, 500, 8000)}`); }
    jobs.push({ text: ['#@ thrl: 1', '#@ leds: 5', '#@ points: 30', `#@ light[${rows.length}]{point,leds,color,level,fade,ms}:`, ...rows, `#@ ball[8]{point,speed,over,rest}:`, ...ball, ...lines(pts)].join('\n') + '\n', journeys: Array.from({ length: 12 }, () => journey(29)), at: Array.from({ length: 30 }, () => rnd() * 29) });
  }
  const saved = jobs.map((j) => ({ ...j, text: again(j.text) })), was = reference(jobs), now = reference(saved); let show = 0, save = 0, speed = 0, bad = '';
  jobs.forEach((j, i) => {
    expect(now[i].problems, saved[i].text.slice(0, 2500)).toEqual([]); expect(now[i].rests).toEqual(was[i].rests); j.at.forEach((_, k) => { speed = Math.max(speed, Math.abs(now[i].speed[k] - was[i].speed[k])); });
    const d = openFile('x.thrl', bytes(j.text)); j.journeys.forEach((w, k) => { const a = worst(shown(d, d.points, w), was[i].light[k]!), b = worst(now[i].light[k]!, was[i].light[k]!); if (Math.max(a, b) > 0.02) { bad ||= `file ${i} ${JSON.stringify(w)}\n${j.text.split('\n').slice(0, 40).join('\n')}`; } show = Math.max(show, a); save = Math.max(save, b); });
  });
  console.log('random 1.1 files: shown', show.toFixed(4), 'saved', save.toFixed(4), 'speed', speed.toFixed(4)); expect(bad).toBe(''); expect(show).toBeLessThan(0.02); expect(save).toBeLessThan(0.02); expect(speed).toBeLessThan(0.01);
}, 60000);

const FILE = ['#@ thrl: 1', '#@ title: Flash', '#@ leds: 5', '#@ points: 30', '#@ light[4]{point,leds,color,level,fade,ms}:', '#@   0,all,"#4080ff",30,0,null', '#@   5,0-1,"#ff0000",100,2,1500', '#@   12,2,null,10,4,null', '#@   20.5,all,null,0,0,4000', '#@ ball[3]{point,speed,over,rest}:', '#@   3,40,6,0', '#@   10.5,null,0,8000', '#@   20,100,3,500'], head = (text: string) => text.split('\n').filter((x) => x.startsWith('#@'));
const saved = (d: Doc) => { const out = finish(d); return write(out.points, d.light, places(out.to).out, d.info, d.comments, d.ball); };
const flash = (pts = track(30)) => openFile('x.thrl', bytes([...FILE, ...lines(pts)].join('\n') + '\n'));

it('a plain file comes back line for line, and says nothing is lost', () => { const d = flash(); expect(d.notes).toEqual([]); expect(head(saved(d))).toEqual(FILE); });
it('the project file keeps all of it too', () => { const d = flash(), p = openFile('x.json', bytes(saveProject(d))); expect(p.light).toEqual(d.light); expect(p.ball).toEqual(d.ball); expect(head(saved(p))).toEqual(FILE); });
it('changing the light leaves the rest of the file alone', () => {
  const d = flash(), more = { ...d, light: put(d.light, [3], 15, { color: '#00ff00', bright: 1 }, false) }, rows = head(saved(more));
  for (const x of FILE.filter((l) => /^#@ {3}|ball/.test(l))) expect(rows).toContain(x); expect(rows).toContain('#@   15,3,"#00ff00",100,0,null');
  const other = { ...d, light: put(d.light, [0, 1], 5, { color: '#00ff00' }, false) }; expect(head(saved(other))).toContain('#@   5,0-1,"#00ff00",100,2,1500'); // a new colour keeps its time
  const jump = { ...d, light: alter(d.light, picks([[0, 5], [1, 5]]), { fade: false }) }; expect(head(saved(jump))).toContain('#@   5,0-1,"#ff0000",100,0,null'); // asked to jump, it does
});
it('an eye at the centre and turned-round copies move rests and speeds with the drawing', () => {
  const pts: Point[] = Array.from({ length: 30 }, (_, i) => (i < 9 ? [0.2 * i, 0.9 - 0.1 * i] : i === 9 ? [1.8, 0] : i === 10 ? [1.8 + Math.PI, 0] : [1.8 + Math.PI + 0.1 * (i - 10), 0.045 * (i - 10)]));
  const d = { ...flash(pts), crossing: 'eye' as const }, out = finish(d), at = places(out.to).out, [g] = reference([{ text: saved(d), at: [at(9), at(25)] }]);
  expect(out.points.length).toBeGreaterThan(30); expect(g.problems).toEqual([]); expect(g.rests.length).toBe(2); expect(g.rests[0][0]).toBeCloseTo(at(10.5), 2); expect(g.speed[0]).toBeCloseTo(40, 1); expect(g.speed[1]).toBe(100);
});
it('two rests that tidying the centre brings together become one as long as both', () => {
  const pts: Point[] = [[0, 0.5], [0, 0], [0, 0], [0, 0], [0, 0.5], [1, 0.5]], text = ['#@ thrl: 1', '#@ points: 6', '#@ ball[2]{point,speed,over,rest}:', '#@   1,null,0,1000', '#@   2,50,0,2000', ...lines(pts)].join('\n') + '\n', d = openFile('x.thrl', bytes(text)), [g] = reference([{ text: saved(d), at: [5] }]);
  expect(g.problems).toEqual([]); expect(g.rests.reduce((n, r) => n + r[1], 0)).toBe(3000); expect(g.speed[0]).toBe(50);
});
it('the time shown counts the rests and the slow stretches', () => {
  const d = flash(), time = (x: Doc) => { const { out, arm } = measure(x, CUSTOM); return new Timeline(out.points, out.cues, 0.3, arm.dur); }, a = time(d), b = time({ ...d, ball: d.ball.map((r) => ({ ...r, speed: undefined })) }), c = time({ ...d, ball: [] });
  expect(b.end - c.end).toBeCloseTo(8.5, 3); expect(a.end).toBeGreaterThan(b.end + 1); expect(a.leave[11] - a.reach(11)).toBeCloseTo(8, 3);
});
