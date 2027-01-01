// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { fixCentres, type Crossing } from '../core/centre';
import { layOut, readSvg, type SvgArt, type SvgOptions } from '../core/svg';
import { analyse, CUSTOM } from '../core/arm';
import { dark, fromCues, MAX_LEDS, OASIS_MINI, refit, relayout, ringOf, Ruler, type Frame, type Light, type Places, type Ring, type Run, type Runs } from '../core/light';
import { carry } from '../core/carry';
import { MAX_MS, read, toLight, type Ball } from '../core/thrl1';
import { paced, Timeline } from '../core/timeline';
import { INFO, parse, step, type Cue, type Info, type LightName, type Point, type Settings } from '../core/thrl';

export type Cues = ReadonlyMap<number, readonly Cue[]>;
export interface Doc {
  file: string; points: readonly Point[]; how: readonly number[]; cues: Cues; info: Info; comments: readonly string[]; notes: readonly string[];
  crossing: Crossing; eye: number;
  /** the light, and the LEDs it is for. `cues` holds only what the ball does: its speed, and rests. */
  light: Light; ring: Ring;
  /** the ball table of the file that was opened: speeds and rests, kept as they are and saved again */
  ball: readonly Ball[];
  svg?: { art: SvgArt; opt: Laid; joins: { hops: number; hop: number; rim: number; retraced: number } };
}
/** How an SVG is laid out, with the accepted suggestions that have to outlast a new layout: `within`, how much of the table it may use, and `flip`, mirrored. */
export interface Laid extends SvgOptions { within: number; flip: boolean }
const some = (n: number, one: string, more: string) => (n === 1 ? one : more.replace('#', String(n)));

export function openFile(name: string, data: Uint8Array): Doc {
  const file = name.replace(/\.[^.]*$/, ''), kind = name.toLowerCase().split('.').pop();
  const common = { file, cues: new Map() as Cues, comments: [], crossing: 'through' as Crossing, eye: 0.03, ring: OASIS_MINI, light: dark(OASIS_MINI.count), ball: [] };
  if (kind === 'json') return openProject(new TextDecoder().decode(data));
  const head = new TextDecoder().decode(data.subarray(0, 1000));
  if (kind === 'svg' || /<svg[\s>]/i.test(head)) {
    const art = readSvg(new TextDecoder().decode(data)), opt: Laid = { start: 'rim', end: 'stay', rim: true, size: 1, turn: 0, within: 1, flip: false };
    return { ...common, info: { title: art.title || file }, notes: art.notes, ...arrange(art, opt) };
  }
  if (/^#@ thrl: 1\r?\n/.test(head)) {
    const f = read(data); if (f.points.length < 2) throw new Error(`No drawing found in ${name}.`);
    const n = f.leds ?? OASIS_MINI.count, first = f.problems[0];
    return { ...common, points: f.points, how: [], info: { ...f.info, title: f.info.title ?? file }, comments: f.comments, ring: ringOf(n), light: f.used ? toLight(f.rows, n, f.points.length) : dark(n), ball: f.ball,
      notes: first ? [some(f.problems.length, `Something in this file isn't right: ${first}.`, `# things in this file aren't right. The first: ${first}.`)] : [] };
  }
  const later = /^\ufeff?#@ thrl:/.test(new TextDecoder('utf-8', { ignoreBOM: true }).decode(data.subarray(0, 100)));
  if (data[0] === 0xef && data[1] === 0xbb) data = data.subarray(3);
  // Older .thr files use other comment marks; they carry no light, so reading them loosely is safe.
  const p = parse(data), cues = new Map<number, Cue[]>(), points: Point[] = [];
  for (const it of p.items) if (it.kind === 'point') points.push(it.at); else { const k = points.length - 1; cues.set(k, [...(cues.get(k) ?? []), it]); }
  if (points.length < 2) throw new Error(`No drawing found in ${name}. A .thr file has two numbers on each line: an angle and a distance from the center.`);
  const real = p.problems.filter((m) => p.known || !m.includes('first line is not')), clamped = real.filter((m) => /rho .* is outside/.test(m)).length, other = real.length - clamped;
  const notes = [clamped ? some(clamped, 'One point was outside the rim and was moved onto it.', '# points were outside the rim and were moved onto it.') : '', later ? 'The first line is not "#@ thrl: 1", so the light in this file was left out.' : '',
    other ? some(other, `One line couldn't be used: ${real.find((m) => !/rho .* is outside/.test(m))}.`, `# lines couldn't be used. The first: ${real.find((m) => !/rho .* is outside/.test(m))}.`) : ''].filter(Boolean);
  const doc: Doc = { ...common, points, how: [], cues: motion(cues), info: { ...p.info, title: p.info.title ?? file }, comments: p.known ? p.comments : p.comments.filter((c) => !c.startsWith('#@')), notes };
  return { ...doc, light: lit(doc, cues) };
}
/** The picture's upper edge goes to theta 0, which is at the top of the table. */
export function arrange(art: SvgArt, opt: Laid) {
  const r = layOut(art, { ...opt, turn: (opt.flip ? -opt.turn : opt.turn) - 90 }), j = r.joined;
  return { points: opt.flip || opt.within < 1 ? r.points.map((p): Point => [opt.flip ? -p[0] : p[0], p[1] * opt.within]) : r.points, how: r.how, svg: { art, opt, joins: { hops: j.hops, hop: j.hopLength * opt.within, rim: j.rimLength * opt.within, retraced: j.retraced * opt.within } } };
}
/** Lay the SVG out again, keeping light changes at the same share of the way along the line. */
export function rearrange(d: Doc, change: Partial<Laid>): Doc {
  const next = arrange(d.svg!.art, { ...d.svg!.opt, ...change }), a = along(d.points), b = along(next.points), cues = new Map<number, readonly Cue[]>();
  for (const k of [...d.cues.keys()].sort((x, y) => x - y)) {
    let i = -1;
    if (k >= 0) { const s = (a[k] / a[a.length - 1]) * b[b.length - 1]; i = b.findIndex((v) => v >= s - 1e-9); if (i < 0) i = b.length - 1; }
    cues.set(i, [...(cues.get(i) ?? []), ...d.cues.get(k)!]);
  }
  return { ...d, ...next, cues, light: refit(d.light, new Ruler(d.points), new Ruler(next.points)) };
}
export function along(p: readonly Point[]): number[] { let s = 0; return p.map((q, i) => (i ? (s += step(p[i - 1], q)) : 0)); }

export function finish(d: Doc) {
  const fix = fixCentres(d.points, d.crossing, d.eye), cues = new Map<number, readonly Cue[]>(paced(d.ball, fix.points.length, places(fix.to).out));
  for (const k of [...d.cues.keys()].sort((x, y) => x - y)) { const i = k < 0 ? -1 : fix.to[k]; cues.set(i, [...(cues.get(i) ?? []), ...d.cues.get(k)!]); }
  const how: number[] = []; let last = d.points.length - 1; // tag each output segment like the source segment that ends at or after it
  for (let i = fix.points.length - 1; i >= 0; i--) { if (fix.from[i] >= 0) last = fix.from[i]; how[i] = d.how[last] ?? 0; }
  return { ...fix, cues, how };
}
export function places(to: readonly number[]): Places {
  const n = to.length - 1;
  return {
    out: (p: number) => { if (p > n) return to[n] + p - n; const i = Math.min(n, Math.max(0, Math.floor(p))), a = to[i], b = to[Math.min(n, i + 1)]; return a + (b - a) * (p - i); },
    own: (q: number) => { let a = 0, b = n; while (a < b) { const m = (a + b + 1) >> 1; if (to[m] <= q + 1e-9) a = m; else b = m - 1; } return a >= n ? n : a + Math.max(0, (q - to[a]) / (to[a + 1] - to[a])); },
  };
}
const motion = (cues: Cues): Cues => new Map([...cues].map(([k, v]) => [k, v.filter((c) => c.kind !== 'light')] as const).filter(([, v]) => v.length));
/** Turn light lines into keyframes for every LED. Fades in seconds are timed for the custom firmware. */
export function lit(d: Doc, cues: Cues): Light {
  const out = finish({ ...d, cues }), line = new Timeline(out.points, out.cues, 0.3, analyse(out.points, CUSTOM).dur);
  const at = places(out.to); return fromCues(line, at.own, new Ruler(out.points, at), out.cues, d.ring);
}

/** The whole project as text, so work on the light can be put away and picked up again. It is not a format for tables. */
export function saveProject(d: Doc): string {
  const { svg: _, notes: _n, ...rest } = d; return JSON.stringify({ 'sand-and-light project': 2, ...rest, cues: [...d.cues] });
}
function openProject(text: string): Doc {
  const bad = () => new Error("This isn't a project saved by this page."), num = (v: unknown, lo: number, hi: number) => { if (typeof v !== 'number' || !(v >= lo && v <= hi)) throw bad(); return v; }, str = (v: unknown) => (typeof v === 'string' ? v.slice(0, 1000) : '');
  let j: Record<string, any>; try { j = JSON.parse(text); } catch { throw bad(); }
  const version = j?.['sand-and-light project'];
  if ((version !== 1 && version !== 2) || !Array.isArray(j.points) || j.points.length < 2 || !Array.isArray(j.light)) throw bad();
  const points = j.points.map((p: unknown[]): Point => [num(p?.[0], -20000, 20000), num(p?.[1], 0, 1)]), last = points.length - 1;
  const ring: Ring = { count: num(j.ring?.count, 1, MAX_LEDS), zero: num(j.ring?.zero, -360, 360), clockwise: !!j.ring?.clockwise };
  if (j.light.length !== ring.count) throw bad();
  const run = <V>(x: any, start: (v: unknown) => V): Run<V> => ({ ...(x.ms === undefined ? {} : { ms: num(x.ms, 0, MAX_MS) }), pts: num(x.pts, 0, 1e9), ...(x.start === undefined ? {} : { start: start(x.start) }) });
  const hex = (v: unknown) => { if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/.test(v)) throw bad(); return v; };
  const runs = (x: any): { run?: Runs } => { const c = x.color !== undefined && x.run?.color, b = x.bright !== undefined && x.run?.bright; return c || b ? { run: { ...(c ? { color: run(c, hex) } : {}), ...(b ? { bright: run(b, (v) => num(v, 0, 1)) } : {}) } } : {}; };
  const light = j.light.map((f: any[]) => f.map((x): Frame => {
    if (x.color !== undefined && !/^#[0-9a-f]{6}$/.test(x.color)) throw bad();
    return { at: num(x.at, 0, last), fade: !!x.fade, ...(x.color === undefined ? {} : { color: x.color }), ...(x.bright === undefined ? {} : { bright: num(x.bright, 0, 1) }), ...runs(x) };
  }).sort((a, b) => a.at - b.at));
  const cues = new Map<number, readonly Cue[]>((Array.isArray(j.cues) ? j.cues : []).map(([k, v]: [number, any[]]) => [num(k, -1, last), v.map((c): Cue => (c.kind === 'wait' ? { kind: 'wait', n: num(c.n, 0, 60) } : { kind: 'speed', n: num(c.n, 0.1, 1) }))]));
  const ball = (Array.isArray(j.ball) ? j.ball : []).map((b: any): Ball => ({ at: num(b?.at, 0, last), ...(b.speed === undefined ? {} : { speed: num(b.speed, 1, 100) }), over: num(b.over, 0, 1e9), rest: num(b.rest, 0, MAX_MS) })).sort((a, b) => a.at - b.at);
  const info: Info = {}; for (const k of [...INFO, 'table'] as const) if (j.info?.[k]) info[k] = str(j.info[k]);
  const d: Doc = { file: str(j.file) || 'drawing', points, how: [], cues, info, comments: (Array.isArray(j.comments) ? j.comments : []).map(str), notes: [], crossing: j.crossing === 'eye' ? 'eye' : 'through', eye: num(j.eye, 0.005, 0.2), ring: ringOf(ring.count), light, ball };
  if (version === 2) return d;
  const out = finish(d); return { ...d, light: relayout(carry(light, new Ruler(out.points, places(out.to))), ring, d.ring) };
}

export interface Starter { name: string; about: string; make: (d: Doc) => Cues }
const L = (light: LightName, set: Settings): Cue => ({ kind: 'light', light, set }), fixed = (deg: number) => ({ ball: false, deg }), ball = (deg: number) => ({ ball: true, deg });
export const STARTERS: Starter[] = [
  { name: 'Low sun', about: 'Warm light from one side, faint blue everywhere', make: () => new Map([[-1, [L('ring', { color: '#1c3a78', bright: 0.12, fade: { n: 2, unit: 's' } }), L('arc1', { dir: fixed(35), width: 110, color: '#ff9440', bright: 0.9, fade: { n: 2, unit: 's' } })]]]) },
  { name: 'Two sides', about: 'Warm and cool light facing each other', make: () => new Map([[-1, [L('arc1', { dir: fixed(45), width: 120, color: '#ff7a1a', bright: 0.8, fade: { n: 2, unit: 's' } }), L('arc2', { dir: fixed(225), width: 120, color: '#2a62ff', bright: 0.8, fade: { n: 2, unit: 's' } })]]]) },
  { name: 'With the ball', about: 'A bright patch that goes round with the ball', make: () => new Map([[-1, [L('ring', { color: '#1a0a4a', bright: 0.25 }), L('arc1', { dir: ball(0), width: 50, color: '#cfe6ff', bright: 0.9 })]]]) },
  { name: 'Dawn to dusk', about: 'The sun crosses once while the line is drawn', make: (d) => {
    const s = along(d.points), half = s[s.length - 1] / 2, mid = Math.max(1, s.findIndex((v) => v >= half)), n = Math.min(10000, Math.round(half * 10) / 10);
    return new Map<number, Cue[]>([[-1, [L('ring', { color: '#24407c', bright: 0.12 }), L('arc1', { dir: fixed(0), width: 90, color: '#ff5a22', bright: 0.7 })]],
      [0, [L('arc1', { dir: fixed(90), color: '#fff0d2', bright: 1, fade: { n, unit: 'r' } })]], [mid, [L('arc1', { dir: fixed(180), color: '#ff3d1c', bright: 0.7, fade: { n, unit: 'r' } })]]]);
  } },
];

export const EXAMPLES: { name: string; label: string; text: () => string }[] = [
  { name: 'Crossing petals.thr', label: 'Petals (.thr)', text: () => { // each petal runs through the center, written the way most generators do
    const out: string[] = [], n = 24; let th = 0;
    for (let k = 0; k < n; k++) {
      for (let i = k ? 0 : 20; i <= 40; i++) { const u = i / 20 - 1, r = 1 - Math.abs(Math.abs(u) * 2 - 1) ** 2; if (i === 20 && k) out.push(`${(th + 0.5 * u).toFixed(5)} 0`); if (i === 20) th += Math.PI; out.push(`${(th + 0.5 * u).toFixed(5)} ${Math.max(0, r).toFixed(5)}`); }
      th += Math.PI / n + 1; out.push(`${(th - 0.5).toFixed(5)} 0`); }
    return out.join('\n'); } },
  { name: 'Mountain moon.svg', label: 'Mountains (.svg)', text: () => {
    const hatch = Array.from({ length: 9 }, (_, i) => `<path d="M${30 + i * 5} ${128 + i * 5}H${170 - i * 5}"/>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" fill="none" stroke="#000"><title>Mountain moon</title><circle cx="100" cy="100" r="96"/><circle cx="132" cy="54" r="17"/><circle cx="132" cy="54" r="12"/><circle cx="132" cy="54" r="7"/><path d="M8 122L52 66L74 94L100 58L146 112L160 98L190 126"/><path d="M52 66L58 84L50 92L57 104"/><path d="M100 58L104 78L96 88L106 104L101 114"/>${hatch}</svg>`; } },
];
