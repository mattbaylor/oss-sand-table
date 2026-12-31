// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { Timeline } from './timeline';
import { toLinear, type Cue, type Point, type RGB } from './thrl';

/**
 * The light, as every LED's own keyframes. This is the editor's model. thrl1.ts turns it into rows of a .thrl file and
 * back: a keyframe that fades in becomes a row at the one before it. Levels, fades and dark LEDs follow THRL 1 exactly, so
 * what is shown here is what the file says.
 *
 * A place on the line is a number: 12.25 is a quarter of the way from point 12 to point 13 of the drawing. That
 * keeps a keyframe on its spot when the line around it is tidied or an eye is opened.
 * An LED is dark until its first keyframe. A keyframe names a colour, a brightness or both, and the other carries on.
 * Brightness is how bright it looks, from 0 to 1.
 *
 * THRL 1.1 can also time a change by the clock. Where that ends on the line depends on the table, so such a keyframe sits
 * where the change starts, and `run` says how long it takes. `fade` is false on it.
 */
export interface Frame { at: number; fade: boolean; color?: string; bright?: number; run?: Runs }
/**
 * A change that starts at its keyframe. It takes `ms` on the play clock; without `ms` it takes `pts` points, for a fade that
 * starts from a light only the clock can tell. With `ms`, `pts` is what a THRL 1 player uses instead. `start` is a value the
 * light jumps to first.
 */
export interface Run<V> { ms?: number; pts: number; start?: V }
export interface Runs { color?: Run<string>; bright?: Run<number> }
export type Light = readonly (readonly Frame[])[];
export type Value = Pick<Frame, 'color' | 'bright'>;
export type Channel = 'color' | 'bright';

/** The LEDs round the table. `zero` is where LED 0 sits, in degrees the way theta counts. */
export interface Ring { count: number; zero: number; clockwise: boolean }
/** The numbering THRL 1 fixes: LED 0 at theta 0, up the way theta goes. The table knows its wiring and translates. */
export const ringOf = (count: number): Ring => ({ count, zero: 0, clockwise: false });
export const OASIS_MINI: Ring = { count: 43, zero: 0, clockwise: false };
export const MAX_LEDS = 1024;
export const angles = (g: Ring) => Array.from({ length: g.count }, (_, k) => g.zero + ((g.clockwise ? -1 : 1) * k * 360) / g.count);
export const nearest = (g: Ring, deg: number) => { const k = Math.round((((g.clockwise ? -1 : 1) * (deg - g.zero)) * g.count) / 360) % g.count; return k < 0 ? k + g.count : k + 0; };
export const dark = (n: number): Light => Array.from({ length: n }, () => []);
export const frames = (l: Light) => l.reduce((n, f) => n + f.length, 0);
export const SAME = 1e-6;

const encode = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
export const toHex = (c: readonly number[]) => `#${c.map((v) => Math.round(255 * Math.min(1, Math.max(0, encode(v)))).toString(16).padStart(2, '0')).join('')}`;
const memo = new Map<string, RGB>();
const rgb = (hex: string): RGB => { let c = memo.get(hex); if (!c) { if (memo.size > 20000) memo.clear(); memo.set(hex, (c = toLinear(hex))); } return c; };

/** Between places on the drawing as it was opened and places on the line as the table gets it. */
export interface Places { out: (own: number) => number; own: (out: number) => number }
const same: Places = { out: (p) => p, own: (p) => p };
/**
 * How far along the track a place is, for laying out the timeline: like table radii of travel, except that a turn at the
 * centre counts as if it were made a tenth of the way out, so the light can change during it.
 */
export class Ruler {
  private readonly s: number[];
  /** `reach` gives the play clock, in ms, when the ball gets to a place on the finished track. Left out, the ball takes a second for each point, as in the reference reader. */
  constructor(points: readonly Point[], private readonly to: Places = same, private readonly reach: (out: number) => number = (q) => q * 1000) {
    let s = 0; this.s = points.map((p, i) => { if (i) { const a = points[i - 1]; s += Math.hypot(Math.max((a[1] + p[1]) / 2, 0.1) * (p[0] - a[0]), p[1] - a[1]); } return s; });
  }
  get length() { return this.s[this.s.length - 1]; }
  at(place: number): number { const n = this.s.length - 1, q = this.to.out(place), i = Math.min(n, Math.max(0, Math.floor(q))), j = Math.min(n, i + 1); return this.s[i] + (this.s[j] - this.s[i]) * Math.min(1, Math.max(0, q - i)); }
  /** the place this far along */
  place(s: number): number {
    const n = this.s.length - 1; let a = 0, b = n;
    while (a < b) { const m = (a + b + 1) >> 1; if (this.s[m] <= s + 1e-9) a = m; else b = m - 1; }
    return this.to.own(a >= n ? n : a + Math.min(1, Math.max(0, (s - this.s[a]) / (this.s[a + 1] - this.s[a]))));
  }
  /** share of the way through a fade from place a to place b: even by point number of the finished track, as THRL 1 has it */
  share(a: number, b: number, at: number): number { const x = this.to.out(a), y = this.to.out(b); return y - x > 1e-9 ? (this.to.out(at) - x) / (y - x) : b > a ? (at - a) / (b - a) : 1; }
  /** the play clock, in ms, when the ball gets to a place */
  clock(place: number): number { return this.reach(Math.min(this.s.length - 1, Math.max(0, this.to.out(place)))); }
  /** how far a change that starts at a keyframe has come, at a place and a moment */
  ran(run: Run<unknown>, from: number, at: number, now: number): number {
    if (run.ms !== undefined) return run.ms > 0 ? Math.min(1, Math.max(0, (now - this.clock(from)) / run.ms)) : 1;
    const x = this.to.out(from), y = this.to.out(from + run.pts), q = this.to.out(at);
    return y - x < 1e-9 || q >= this.s.length - 1 - 1e-9 ? 1 : Math.min(1, Math.max(0, (q - x) / (y - x)));
  }
  /** share of the way from place a to place b along the line */
  travel(a: number, b: number, at: number): number { const x = this.at(a), y = this.at(b); return y - x > 1e-9 ? (this.at(at) - x) / (y - x) : b > a ? (at - a) / (b - a) : 1; }
}

/** The last keyframe at or before `at` that names this value, and the next one after it. */
function around(f: readonly Frame[], ch: Channel, at: number): [Frame | undefined, Frame | undefined] {
  let a = 0, b = f.length;
  while (a < b) { const m = (a + b) >> 1; if (f[m].at <= at + SAME) a = m + 1; else b = m; }
  let i = a - 1, j = a;
  while (i >= 0 && f[i][ch] === undefined) i--;
  while (j < f.length && f[j][ch] === undefined) j++;
  return [f[i], f[j]];
}
/** below this a file says 0 */
const DARK = 0.0005;
/** the light a level gives, as a share of full */
export const shine = (level: number) => level ** 2.2;
/** More changes than this under way on one LED at once: the oldest counts as done. */
const DEEP = 200;
/** What a change has come to, `now` on the play clock. `i` is its keyframe. */
function under<V>(f: readonly Frame[], i: number, run: Run<V> | undefined, end: V, at: number, now: number, r: Ruler, deep: number, before: (i: number, at: number, now: number, deep: number) => V, mix: (a: V, b: V, u: number) => V): V {
  if (!run) return end;
  const x = f[i], u = r.ran(run, x.at, at, now);
  return u >= 1 || deep > DEEP ? end : mix(run.start ?? before(i, x.at, r.clock(x.at), deep + 1), end, u);
}
const last = (f: readonly Frame[], ch: Channel, i: number) => { while (--i >= 0 && f[i][ch] === undefined); return i; };
const blend = (a: number, b: number, u: number) => a + (b - a) * u;
/** the brightness keyframe i has come to, and the one just before keyframe i */
const brightOf = (f: readonly Frame[], i: number, at: number, now: number, r: Ruler, deep = 0): number => (i < 0 ? 0 : under(f, i, f[i].run?.bright, f[i].bright!, at, now, r, deep, (j, a, t, d) => brightOf(f, last(f, 'bright', j), a, t, r, d), blend));
const brightAt = (f: readonly Frame[], at: number, r: Ruler, now = r.clock(at)) => {
  const [p, n] = around(f, 'bright', at), i = p ? f.indexOf(p) : -1;
  if (!n?.fade) return brightOf(f, i, at, now, r);
  const v = p ? brightOf(f, i, p.at, r.clock(p.at), r) : 0; return v + (n.bright! - v) * r.share(p?.at ?? 0, n.at, at);
};
const mix3 = (a: RGB, b: RGB, u: number) => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * u) as RGB;
/** Is the LED dark as the colour change of keyframe i starts? A brightness it jumps to there counts, one it moves to doesn't yet. */
const darkAt = (f: readonly Frame[], i: number, r: Ruler) => {
  const x = f[i], run = x.run?.bright;
  return (x.bright !== undefined && !run ? x.bright : run?.start ?? brightAt(x.bright === undefined ? f : f.slice(0, i), x.at, r)) < 1e-6; // a timed change passes through levels too low to write, and those aren't dark
};
const colorOf = (f: readonly Frame[], i: number, at: number, now: number, r: Ruler, deep = 0): RGB => {
  const x = f[i], run = x.run?.color, end = rgb(x.color!); if (!run || r.ran(run, x.at, at, now) >= 1 || darkAt(f, i, r)) return end;
  const start: Run<RGB> = { ...run, start: run.start === undefined ? undefined : rgb(run.start) };
  return under(f, i, start, end, at, now, r, deep, (j, a, t, d) => { const k = last(f, 'color', j); return k < 0 ? end : colorOf(f, k, a, t, r, d); }, mix3);
};
const colorAt = (f: readonly Frame[], at: number, r: Ruler, now = r.clock(at)): RGB => {
  const [p, n] = around(f, 'color', at);
  if (!p) return n ? rgb(n.run?.color?.start ?? n.color!) : [1, 1, 1];
  const i = f.indexOf(p); if (!n?.fade) return colorOf(f, i, at, now, r);
  if (brightAt(f, p.at, r) < DARK) return rgb(n.color!); // out of the dark it comes up in the new colour
  return mix3(colorOf(f, i, p.at, r.clock(p.at), r), rgb(n.color!), r.share(p.at, n.at, at));
};
/** What an LED is set to at a place. */
export function valueAt(f: readonly Frame[], at: number, r: Ruler, now?: number): Required<Value> { return { color: toHex(colorAt(f, at, r, now)), bright: brightAt(f, at, r, now) }; }
/** The light an LED gives at a place, in linear red, green and blue. `now` is the play clock in ms, which goes on while the ball rests; left out, it is when the ball gets there. */
export function lightAt(f: readonly Frame[], at: number, r: Ruler, now?: number): RGB { const b = f.length ? brightAt(f, at, r, now) : 0; return b <= 0 ? [0, 0, 0] : (colorAt(f, at, r, now).map((v) => v * shine(b)) as RGB); }

// ---- changing it: every function gives a new Light and leaves the old one alone, so undo only has to keep it ----

const each = (l: Light, leds: Iterable<number>, f: (x: readonly Frame[], k: number) => readonly Frame[]): Light => { const out = [...l]; for (const k of leds) out[k] = f(out[k], k); return out; };
const insert = (f: readonly Frame[], x: Frame): Frame[] => {
  const i = f.findIndex((y) => y.at >= x.at - SAME);
  if (i < 0) return [...f, x];
  return Math.abs(f[i].at - x.at) <= SAME ? f.with(i, { ...f[i], ...x, at: f[i].at }) : [...f.slice(0, i), x, ...f.slice(i)];
};
const has = (f: readonly Frame[], at: number) => f.find((x) => Math.abs(x.at - at) <= SAME);
/** Set values at a place. A keyframe already there keeps the way it arrives. */
export const put = (l: Light, leds: Iterable<number>, at: number, v: Value, fade: boolean): Light => each(l, leds, (f) => insert(f, { at, fade: has(f, at)?.fade ?? fade, ...v }));
const without = (x: Frame, ch: Channel): Frame => { const y: Frame = { ...x }; if (y.run) { const { [ch]: _, ...run } = y.run; if (Object.keys(run).length) y.run = run; else delete y.run; } return y; };
const drop = (x: Frame, ch: Channel): Frame[] => { const y = without(x, ch); delete y[ch]; return y.color === undefined && y.bright === undefined ? [] : [y]; };
/** Take one value out of every keyframe strictly between two places. */
export const clear = (l: Light, leds: Iterable<number>, ch: Channel, from: number, to: number): Light => each(l, leds, (f) => {
  const hit = (x: Frame) => x.at > from + SAME && x.at < to - SAME && x[ch] !== undefined;
  return f.some(hit) ? f.flatMap((x) => (hit(x) ? drop(x, ch) : [x])) : f;
});
/** Take out keyframes of a recording that the ones around them already say, from one place to another. */
export const thin = (l: Light, leds: Iterable<number>, ch: Channel, from: number, to: number, r: Ruler, tol = 0.025): Light => each(l, leds, (f) => {
  const own = f.filter((x) => x[ch] !== undefined && x.at >= from - SAME && x.at <= to + SAME), val = own.map((x) => (ch === 'bright' ? [x.bright!] : rgb(x.color!))), gone = new Set<Frame>();
  const run = (a: number, b: number) => {
    let worst = tol, at = -1;
    for (let q = a + 1; q < b; q++) { const u = r.share(own[a].at, own[b].at, own[q].at); val[q].forEach((v, c) => { const e = Math.abs(val[a][c] + (val[b][c] - val[a][c]) * u - v); if (e > worst) { worst = e; at = q; } }); }
    if (at > 0) { run(a, at); run(at, b); } else for (let q = a + 1; q < b; q++) gone.add(own[q]);
  };
  let a = 0; for (let i = 1; i <= own.length; i++) if (i === own.length || !own[i].fade) { if (i - 1 > a) run(a, i - 1); a = i; }
  return gone.size ? f.flatMap((x) => (gone.has(x) ? drop(x, ch) : [x])) : f;
});

/** Picked keyframes, by LED and place. */
export type Picked = ReadonlyMap<number, ReadonlySet<number>>;
export const picks = (list: Iterable<readonly [led: number, at: number]>): Picked => { const m = new Map<number, Set<number>>(); for (const [k, at] of list) (m.get(k) ?? m.set(k, new Set()).get(k)!).add(at); return m; };
export const count = (p: Picked) => [...p.values()].reduce((n, s) => n + s.size, 0);
/** Change picked keyframes. Saying whether they fade or jump ends a change timed by the clock. */
export const alter = (l: Light, p: Picked, v: Partial<Frame>): Light => each(l, p.keys(), (f, k) => f.map((x) => { if (!p.get(k)!.has(x.at)) return x; const y = { ...x, ...v }; if (v.fade !== undefined) delete y.run; return y; }));
export const remove = (l: Light, p: Picked): Light => each(l, p.keys(), (f, k) => f.filter((x) => !p.get(k)!.has(x.at)));
/** Slide keyframes along the line by a distance. They land on top of any that are in the way. */
export function slide(l: Light, p: Picked, by: number, r: Ruler): { light: Light; picked: Picked } {
  const now: [number, number][] = [];
  const light = each(l, p.keys(), (f, k) => {
    let out: readonly Frame[] = f.filter((x) => !p.get(k)!.has(x.at));
    for (const x of f) if (p.get(k)!.has(x.at)) { const at = Math.abs(by) < 1e-9 ? x.at : r.place(Math.min(r.length, Math.max(0, r.at(x.at) + by))); out = insert(out, { ...x, at }); now.push([k, has(out, at)!.at]); }
    return out;
  });
  return { light, picked: picks(now) };
}
/** Copied keyframes, by how far each is past the first. */
export interface Clip { led: number; s: number; frame: Frame }
export function copy(l: Light, p: Picked, r: Ruler): Clip[] {
  const out = [...p].flatMap(([led, set]) => l[led].filter((x) => set.has(x.at)).map((frame) => ({ led, s: r.at(frame.at), frame }))), s0 = Math.min(...out.map((c) => c.s));
  return out.map((c) => ({ ...c, s: c.s - s0 }));
}
/**
 * Paste at a place. Keyframes copied from one LED go to every chosen LED. Several go back to the LEDs they came from, or
 * start at the chosen LED if exactly one is chosen.
 */
export function paste(l: Light, clip: readonly Clip[], at: number, leds: readonly number[], r: Ruler): { light: Light; picked: Picked } {
  const from = [...new Set(clip.map((c) => c.led))].sort((a, b) => a - b), s0 = r.at(at), now: [number, number][] = [];
  let light = l;
  for (const c of clip) {
    const s = s0 + c.s; if (s > r.length + 1e-6) continue;
    const to = from.length === 1 && leds.length ? leds : leds.length === 1 ? [(leds[0] + c.led - from[0] + l.length) % l.length] : [c.led], place = c.s < 1e-9 ? at : r.place(s);
    light = each(light, to, (f, k) => { const out = insert(f, { ...c.frame, at: place }); now.push([k, has(out, place)!.at]); return out; });
  }
  return { light, picked: picks(now) };
}
/** The light for a drawing that has been mirrored left to right along theta = 0. */
export const mirror = (l: Light, g: Ring): Light => angles(g).map((a) => l[nearest(g, -a)]);
/** The same light on another ring of LEDs: each takes over from the nearest one. */
export const relayout = (l: Light, from: Ring, to: Ring): Light => angles(to).map((a) => l[nearest(from, a)]);
/** Carry the light over to a line with other points, keeping each keyframe at the same share of the way along. */
export function refit(l: Light, from: Ruler, to: Ruler): Light {
  return l.map((f) => { let out: readonly Frame[] = []; for (const x of f) out = insert(out, { ...x, at: x.at <= 0 ? 0 : to.place((from.at(x.at) / from.length) * to.length) }); return out; });
}

// ---- turning a look into keyframes ----

export interface Sample { at: number; leds: readonly RGB[]; /** the light changes at once here */ jump?: boolean }
/**
 * The fewest keyframes that keep every LED within `tol` of the samples. Brightness is the strongest of red, green and
 * blue; the colour is what is left.
 */
export function bake(samples: readonly Sample[], r: Ruler, tol = 0.02): Light {
  return Array.from({ length: samples[0]?.leds.length ?? 0 }, (_, k) => {
    const v = samples.map((s) => s.leds[k]), n = v.length, pure: (RGB | undefined)[] = v.map((c) => { const m = Math.max(...c); return m > 0.004 ? (c.map((x) => x / m) as RGB) : undefined; });
    let last: RGB | undefined; const next: (RGB | undefined)[] = [];
    for (let i = n - 1; i >= 0; i--) next[i] = last = pure[i] ?? last;
    if (!last) return [];
    last = undefined; const color = pure.map((c, i) => (last = c ?? last ?? next[i])!);
    const bright = v.map((c, i) => (pure[i] ? Math.max(...c) ** (1 / 2.2) : 0)), keep = new Set<number>([0]);
    const thin = (a: number, b: number) => { // Douglas-Peucker, on what the eye gets
      const todo: [number, number][] = [[a, b]];
      while (todo.length) {
        const [i, j] = todo.pop()!; let worst = tol, at = -1;
        for (let q = i + 1; q < j; q++) {
          const u = r.share(samples[i].at, samples[j].at, samples[q].at), b = shine(bright[i] + (bright[j] - bright[i]) * u), from = bright[i] < DARK ? color[j] : color[i];
          for (let c = 0; c < 3; c++) { const e = Math.abs((from[c] + (color[j][c] - from[c]) * u) * b - v[q][c]); if (e > worst) { worst = e; at = q; } }
        }
        keep.add(j); if (at > 0) todo.push([i, at], [at, j]);
      }
    };
    let from = 0;
    for (let i = 1; i <= n; i++) if (i === n || samples[i].jump) { if (i - 1 > from) thin(from, i - 1); if (i < n) keep.add(i); from = i; }
    const order = [...keep].sort((a, b) => a - b), out: Frame[] = [];
    for (const [q, i] of order.entries()) {
      const x: Frame = { at: samples[i].at, fade: i > 0 && !samples[i].jump, color: toHex(color[i]), bright: Math.round(bright[i] * 1000) / 1000 }, p = out[out.length - 1];
      const same = (a: Frame, b: Frame) => a.color === b.color && Math.abs(a.bright! - b.bright!) < 0.002, y = order[q + 1];
      if (p && same(p, x) && (y === undefined || samples[y].jump)) continue; // says nothing new
      if (p && Math.abs(p.at - x.at) <= SAME) out[out.length - 1] = { ...x, fade: p.fade && x.fade }; else out.push(x);
    }
    return out.every((x) => x.bright === 0) ? [] : out;
  });
}
/** Keyframes for the five lights of the retired THRL draft and of the ready-made looks, timed as the given line plays. `toPlace` turns a place on it into ours. */
export function fromCues(line: Timeline, toPlace: (place: number) => number, r: Ruler, cues: ReadonlyMap<number, readonly Cue[]>, ring: Ring): Light {
  const has = [...cues.values()].flat().filter((c) => c.kind === 'light');
  if (!has.length) return dark(ring.count);
  const at = angles(ring);
  const turns = has.some((c) => c.kind === 'light' && c.set.dir?.ball), times = new Map<number, boolean>(), pts = line.points;
  times.set(line.start, false); times.set(line.end, false);
  for (const e of line.events) {
    if (e.t > line.start) times.set(Math.max(line.start, e.t - 1e-3), times.get(e.t - 1e-3) ?? false);
    times.set(Math.max(line.start, e.t), e.t > line.start);
    const f = e.set.fade; if (!f?.n) continue;
    const t1 = f.unit === 's' ? e.t + f.n : line.timeOf(e.s + f.n);
    for (let q = 1; q <= 24; q++) { const t = Math.min(line.end, e.t + ((t1 - e.t) * q) / 24); if (t > line.start && !times.has(t)) times.set(t, false); }
  }
  if (turns) for (let i = 1; i < pts.length; i++) {
    const n = Math.max(1, Math.ceil(Math.abs(pts[i][0] - pts[i - 1][0]) / 0.07)), a = line.leave[i - 1], b = line.arrive[i];
    if (b > a) for (let q = 1; q <= n; q++) { const t = a + ((b - a) * q) / n; if (!times.has(t)) times.set(t, false); }
  }
  const samples: Sample[] = [];
  const run = line.player();
  for (const [t, jump] of [...times].sort((a, b) => a[0] - b[0])) {
    const b = line.ball(t), sc = run(t), place = toPlace(line.placeAt(t)), leds = sc.ring(at, t, b.s, (b.theta * 180) / Math.PI), p = samples[samples.length - 1];
    const real = jump && !!p && leds.some((c, k) => c.some((v, i) => Math.abs(v - p.leds[k][i]) > 0.004));
    if (p && place <= p.at + SAME) samples[samples.length - 1] = { at: p.at, leds, jump: p.jump || real }; else samples.push({ at: place, leds, jump: real });
  }
  return bake(samples, r);
}
