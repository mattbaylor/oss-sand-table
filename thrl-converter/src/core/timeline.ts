// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import type { Ball } from './thrl1';
import { Scene, step, type Cue, type LightName, type Point, type Settings } from './thrl';

/** What an ideal table does with a drawing: where the ball is, and which light changes have happened, at any moment. */
export class Timeline {
  readonly s: number[] = [];
  /** time of arrival at, and departure from, each point */
  readonly arrive: number[] = []; readonly leave: number[] = [];
  readonly events: { t: number; s: number; ball: number; place: number; light: LightName; set: Settings }[] = [];
  readonly start: number; readonly end: number; readonly length: number;

  constructor(readonly points: readonly Point[], cues: ReadonlyMap<number, readonly Cue[]>, readonly speed = 0.3, dur?: ArrayLike<number>) {
    let t = 0, s = 0, k = 1;
    const run = (place: number) => {
      const ball = place < 0 ? 0 : (points[place][0] * 180) / Math.PI;
      for (const c of cues.get(place) ?? []) {
        if (c.kind === 'speed') k = c.n;
        else if (c.kind === 'wait') t += c.n;
        else this.events.push({ t, s, ball, place, light: c.light, set: c.set });
      }
    };
    run(-1);
    this.start = t;
    points.forEach((p, i) => {
      if (i) { const d = step(points[i - 1], p); s += d; t += dur ? dur[i] : d / (speed * k); }
      this.s.push(s); this.arrive.push(t); run(i); this.leave.push(t);
    });
    this.length = s; this.end = t;
  }
  /** last point left or reached by time t */
  indexAt(t: number): number {
    let a = 0, b = this.arrive.length - 1;
    while (a < b) { const m = (a + b + 1) >> 1; if (this.arrive[m] <= t) a = m; else b = m - 1; }
    return a;
  }
  ball(t: number) {
    const i = this.indexAt(t), p = this.points[i], q = this.points[i + 1];
    if (!q || t <= this.leave[i]) return { theta: p[0], rho: p[1], s: this.s[i], i };
    const u = Math.min(1, (t - this.leave[i]) / (this.arrive[i + 1] - this.leave[i] || 1));
    return { theta: p[0] + (q[0] - p[0]) * u, rho: p[1] + (q[1] - p[1]) * u, s: this.s[i] + (this.s[i + 1] - this.s[i]) * u, i };
  }
  /** The ball's place at time t: 12.25 is a quarter of the way in time from point 12 to point 13. */
  placeAt(t: number): number {
    const i = this.indexAt(t), next = this.arrive[i + 1];
    return next === undefined || t <= this.leave[i] ? i : i + Math.min(1, (t - this.leave[i]) / (next - this.leave[i] || 1));
  }
  /** When the ball gets to a place, or leaves it if it rests there. */
  timeAt(place: number): number { const i = Math.min(this.arrive.length - 1, Math.max(0, Math.floor(place))), u = place - i, next = this.arrive[i + 1]; return next === undefined || u <= 0 ? this.leave[i] : this.leave[i] + (next - this.leave[i]) * u; }
  /** When the ball first gets to a place, before any rest there. */
  reach(place: number): number { const i = Math.min(this.arrive.length - 1, Math.max(0, Math.floor(place))); return place > i ? this.timeAt(place) : this.arrive[i]; }
  /** when the ball has come this far */
  timeOf(s: number): number {
    if (s >= this.length) return this.end;
    let a = 0, b = this.s.length - 1; while (a < b) { const m = (a + b) >> 1; if (this.s[m] < s) a = m + 1; else b = m; }
    return a ? this.leave[a - 1] + (this.arrive[a] - this.leave[a - 1]) * ((s - this.s[a - 1]) / (this.s[a] - this.s[a - 1] || 1)) : this.arrive[0];
  }
  /** The scene at one moment after another, without starting over each time. Ask in order. */
  player(): (t: number) => Scene {
    const sc = new Scene(); let i = 0;
    return (t) => { while (i < this.events.length && this.events[i].t <= t + 1e-9) { const e = this.events[i++]; sc.apply(e.light, e.set, e.t, e.s, e.ball); } return sc; };
  }
  scene(t: number): Scene {
    const sc = new Scene();
    for (const e of this.events) { if (e.t > t) break; sc.apply(e.light, e.set, e.t, e.s, e.ball); }
    return sc;
  }
}

/** The share of the owner's speed in force on the segment that ends at each point. */
export function shares(n: number, cues: ReadonlyMap<number, readonly Cue[]>): number[] {
  const out: number[] = []; let k = 1;
  const run = (i: number) => { for (const c of cues.get(i) ?? []) if (c.kind === 'speed') k = c.n; };
  run(-1);
  for (let i = 0; i < n; i++) { out.push(k); run(i); }
  return out;
}

/**
 * A file's ball table as changes at whole points, for working out times. It is what the format asks of a player that only
 * knows completed points: a rest between two points is taken at the next one. A change of speed goes in steps, one per move.
 */
export function paced(ball: readonly Ball[], points: number, place: (at: number) => number): Map<number, Cue[]> {
  const out = new Map<number, Cue[]>(), last = points - 1, add = (i: number, c: Cue) => { out.set(i, [...(out.get(i) ?? []), c]); };
  if (!ball.length) return out;
  const rows = ball.map((b) => ({ ...b, at: place(b.at), over: place(b.at + b.over) - place(b.at) })); let a = 100, b = 100, from = 0, over = 0, q = 0, was = 100;
  const value = (p: number) => (over > 0 && p < from + over ? a + (b - a) * Math.max(0, (p - from) / over) : b);
  for (const r of rows) if (r.rest) add(Math.min(last, Math.ceil(r.at - 1e-6)), { kind: 'wait', n: r.rest / 1000 });
  for (let i = 0; i < last; i++) {
    for (; q < rows.length && rows[q].at <= i + 0.5; q++) { const r = rows[q]; if (r.speed !== undefined) { a = value(r.at); b = r.speed; from = r.at; over = r.over; } }
    const v = value(i + 0.5); if (Math.abs(v - was) > 1e-9) { add(i, { kind: 'speed', n: v / 100 }); was = v; }
  }
  return out;
}
