// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { TAU, type Point } from './thrl';

export type Crossing = 'through' | 'eye';
export interface CentreResult {
  points: Point[];
  /** source point -> output point */
  to: number[];
  /** output point -> source point, or -1 for a point that was added */
  from: number[];
  crossings: number;
  /** full extra turns taken out, and centre angles that were only noise */
  unwound: number; repaired: number;
}
const NEAR = 0.004;

/**
 * Tidy every place where the line touches the centre.
 *  - `through` writes the crossing the way THRL 1 defines it: in to rho 0, one turn of at most half a circle there, out.
 *  - `eye` slides the line sideways as it nears the centre so it passes at `eye` radii instead of stopping and turning.
 */
export function fixCentres(src: readonly Point[], mode: Crossing = 'through', eye = 0.03): CentreResult {
  const points: [number, number][] = [], to: number[] = [], from: number[] = [];
  const runs: { i: number; j: number; turn: number }[] = [];
  let shift = 0, unwound = 0, repaired = 0;
  const add = (th: number, r: number, k: number) => { from.push(k); points.push([th + shift, r]); return points.length - 1; };

  for (let i = 0; i < src.length; i++) {
    if (src[i][1] > NEAR) { to[i] = add(src[i][0], src[i][1], i); continue; }
    let j = i;
    while (j + 1 < src.length && src[j + 1][1] <= NEAR) j++;
    let a = src[i][0], b = src[j][0];
    // Some exporters write theta 0 at the centre because the angle means nothing there. That bends the line near it.
    const noisy = (c: Point, n?: Point, nn?: Point) =>
      n && n[1] < 0.06 && Math.abs(c[0] - n[0]) > 0.3 + 4 * (nn ? Math.min(1, Math.abs(n[0] - nn[0])) : 0);
    if (noisy(src[i], src[i - 1], src[i - 2])) { a = src[i - 1][0]; repaired++; }
    if (noisy(src[j], src[j + 1], src[j + 2])) { b = src[j + 1][0]; repaired++; }
    if (i === 0) a = b;
    if (j === src.length - 1) b = a;
    const full = Math.abs(b - a) <= Math.PI + 1e-3 ? 0 : Math.round((b - a) / TAU);
    const first = add(a, 0, i);
    for (let k = i; k <= j; k++) to[k] = first;
    shift -= full * TAU;
    if (full) unwound++;
    const turn = b + (full ? -full * TAU : 0) - a;
    if (Math.abs(turn) > 1e-6) {
      const last = add(b, 0, j > i ? j : -1);
      if (j > i) to[j] = last;
      runs.push({ i: first, j: last, turn });
    }
    i = j;
  }
  // Keep theta inside the format's range by taking whole turns off the lot.
  let lo = Infinity, hi = -Infinity;
  for (const [t] of points) { lo = Math.min(lo, t); hi = Math.max(hi, t); }
  if (lo < -19000 || hi > 19000) { const k = Math.round((lo + hi) / 2 / TAU) * TAU; for (const p of points) p[0] -= k; }

  const crossings = runs.filter((r) => Math.abs(r.turn) > Math.PI / 2).length;
  if (mode === 'through' || !runs.length) return { points, to, from, crossings, unwound, repaired };
  return { ...openEye(points, from, src.length, to, runs, eye), crossings, unwound, repaired };
}

function openEye(pts: [number, number][], from: number[], n: number, oldTo: number[], runs: { i: number; j: number; turn: number }[], eye: number) {
  const W = eye * 6, out: Point[] = [], of: number[] = [], moved = new Map<number, number>();
  // distance (in rho) from each point back / forward to a run, while rho keeps falling / rising
  const leg = (start: number, dir: 1 | -1) => {
    let k = start, top = 0;
    while (k + dir >= 0 && k + dir < pts.length && pts[k + dir][1] > pts[k][1] && top < W) { k += dir; top = pts[k][1]; }
    return { end: k, w: Math.min(W, top) };
  };
  type Zone = { a: number; b: number; w: number; th: number; sign: number; scale: number; out: boolean };
  const zones: Zone[] = [];
  for (const r of runs) {
    const sign = Math.sign(r.turn), scale = Math.min(1, Math.abs(r.turn) / Math.PI);
    const x = leg(r.i, -1), y = leg(r.j, 1);
    zones.push({ a: x.end, b: r.i, w: x.w, th: pts[r.i][0], sign, scale, out: false });
    zones.push({ a: r.j, b: y.end, w: y.w, th: pts[r.j][0], sign, scale, out: true });
  }
  const zoneOf = new Map<number, Zone>();
  for (const z of zones) for (let k = z.a; k < z.b; k++) zoneOf.set(k, z);
  const bend = (th: number, r: number, z?: Zone): Point => {
    if (!z || r >= z.w || z.w === 0) return [th, r];
    const f = eye * (1 - (r / z.w) ** 2) ** 2, phi = Math.atan2(f, r) * z.scale * z.sign;
    return [th + (z.out ? -phi : phi), Math.min(1, Math.hypot(r, f * z.scale))];
  };
  const inner = new Set(runs.map((r) => r.j));
  for (let k = 0; k < pts.length; k++) {
    const before = zoneOf.get(k - 1), after = zoneOf.get(k);
    // Both ends of a turn land on the same spot, so one point is enough unless the turn was not a half circle.
    const p = bend(pts[k][0], pts[k][1], inner.has(k) ? after : (before ?? after));
    const last = out[out.length - 1];
    if (last && inner.has(k) && Math.abs(last[0] - p[0]) < 1e-6 && Math.abs(last[1] - p[1]) < 1e-9) { moved.set(k, out.length - 1); continue; }
    moved.set(k, out.length); of.push(from[k]); out.push(p);
    if (after && k + 1 < pts.length) {
      const [a, b] = [pts[k], pts[k + 1]], m = Math.ceil(Math.abs(Math.min(b[1], after.w) - Math.min(a[1], after.w)) / (eye / 5));
      const [r0, r1] = [Math.min(a[1], after.w), Math.min(b[1], after.w)];
      for (let q = 1; q < m; q++) {
        const r = r0 + ((r1 - r0) * q) / m, u = (r - a[1]) / (b[1] - a[1]);
        of.push(-1); out.push(bend(a[0] + (b[0] - a[0]) * u, r, after));
      }
    }
  }
  const to = Array.from({ length: n }, (_, k) => moved.get(oldTo[k])!);
  return { points: out, to, from: of };
}
