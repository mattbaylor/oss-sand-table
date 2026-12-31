// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { TAU, remainder, type Point } from './thrl';
import type { Vec } from './path';

const HOLE = 0.003, TOL = 0.0005;

/**
 * Straight pieces to theta and rho. Between two points a table turns theta and rho evenly, which bends a straight
 * line, so pieces are split until the bend is under half a thousandth of the table's radius.
 */
export function toPolar(pts: readonly Vec[], how: readonly number[]): { points: Point[]; how: number[] } {
  const raw: { p: Vec | null; how: number }[] = [];
  const near = (p: Vec) => Math.hypot(p[0], p[1]) < HOLE;
  const push = (p: Vec | null, h: number) => { if (p || !raw.length || raw[raw.length - 1].p) raw.push({ p, how: h }); };
  pts.forEach((b, i) => {
    if (i) {
      const a = pts[i - 1], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, u = L ? -(a[0] * dx + a[1] * dy) / L : 0;
      if (u > 0 && u < 1 && !near(a) && !near(b) && near([a[0] + dx * u, a[1] + dy * u])) push(null, how[i]);
    }
    push(near(b) ? null : b, how[i]);
  });
  const points: [number, number][] = [], tags: number[] = [];
  const angle = (p: Vec, by: number) => by + remainder(Math.atan2(p[1], p[0]) - by, TAU);
  const add = (t: number, r: number, h: number) => { points.push([t, Math.min(1, r)]); tags.push(h); };
  const chord = (a: Vec, b: Vec, h: number, depth: number) => {
    const t0 = points[points.length - 1][0], t1 = angle(b, t0), r0 = Math.hypot(...a), r1 = Math.hypot(...b);
    const m: Vec = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], t = (t0 + t1) / 2, r = (r0 + r1) / 2;
    if (depth < 14 && (Math.abs(t1 - t0) > 1 || Math.hypot(r * Math.cos(t) - m[0], r * Math.sin(t) - m[1]) > TOL)) { chord(a, m, h, depth + 1); chord(m, b, h, depth + 1); }
    else add(t1, r1, h);
  };
  raw.forEach(({ p, how: h }, i) => {
    const last = i ? raw[i - 1].p : null, now = points.length ? points[points.length - 1][0] : 0;
    if (!p) { // the centre: arrive on the old angle, leave on the next one
      const next = raw[i + 1]?.p;
      if (i) add(now, 0, h);
      if (next) { const t = angle(next, now); if (!i || Math.abs(t - now) > 1e-9) add(t, 0, h); }
      else if (!i) add(now, 0, h);
    } else if (!i) add(angle(p, 0), Math.hypot(...p), h);
    else if (!last) add(angle(p, now), Math.hypot(...p), h);
    else chord(last, p, h, 0);
  });
  return thin(points, tags);
}

/** Drop points the table would pass through anyway. */
function thin(points: Point[], how: number[]): { points: Point[]; how: number[] } {
  const xy = points.map(([t, r]): Vec => [r * Math.cos(t), r * Math.sin(t)]), keep = [0];
  const fits = (a: number, b: number) => {
    const [t0, r0] = points[a], [t1, r1] = points[b];
    if (Math.abs(t1 - t0) > 0.5 || Math.hypot(xy[a][0] - xy[b][0], xy[a][1] - xy[b][1]) > 0.06) return false;
    let len = 0; const cum = [0];
    for (let k = a + 1; k <= b; k++) cum.push((len += Math.hypot(xy[k][0] - xy[k - 1][0], xy[k][1] - xy[k - 1][1])));
    for (let k = a + 1; k < b; k++) {
      const u = len ? cum[k - a] / len : 0, t = t0 + (t1 - t0) * u, r = r0 + (r1 - r0) * u;
      if (points[k][1] === 0 || how[k] !== how[b] || Math.hypot(r * Math.cos(t) - xy[k][0], r * Math.sin(t) - xy[k][1]) > TOL) return false;
    }
    return true;
  };
  for (let a = 0; a < points.length - 1;) {
    let b = a + 1;
    while (b + 1 < points.length && b - a < 60 && points[a][1] > 0 && points[b][1] > 0 && fits(a, b + 1)) b++;
    keep.push(b); a = b;
  }
  return { points: keep.map((k) => points[k]), how: keep.map((k) => how[k]) };
}
