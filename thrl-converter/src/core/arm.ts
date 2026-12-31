// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { TAU, step, type Point } from './thrl';

/**
 * The Oasis Mini's arm: two equal links, shoulder in the middle, elbow belt running over the shoulder.
 * Geometry and the custom firmware's limits come from oasis-lab/firmware/main (oasis.h, kin.c, motion.c).
 * A joint turn is 10,240 full steps: another firmware's author measured about 10,237. The arm goes to the centre and comes out the same side, never past it.
 */
export const TABLE_MM = 98.4, STEPS_REV = 10240, COUPLE = 0.2;
export interface Machine {
  id: 'custom' | 'stock'; name: string;
  /** most full steps a second a joint is given */
  joint: number;
  /** the stock table's speed setting: its joints slow down towards the rim */
  setting?: number;
  /** ball pace in mm/s. Without one the joints set the pace, and the ball goes as fast as that takes it. */
  pace?: number;
}
export const CUSTOM: Machine = { id: 'custom', name: 'Custom firmware', pace: 6, joint: 200 };
/**
 * An estimate. The faster motor is taken to run at a steady share of max(100, S x (1 - 0.4 x rho^0.7)) full steps/s, S being the
 * table's speed setting. Two whole drawings were timed on a real table at setting 500 (28 December 2026): Twin Arc Infinity Eye
 * took 136 minutes and Twin Arc Infinity about 137. A share of 0.53 gives 136 and 140, so that is used while the ball moves. A
 * half turn at the centre uses 0.46, which gives the 22 s seen on the table. No other setting has been timed.
 */
export const STOCK: Machine = { id: 'stock', name: 'Stock Oasis Mini', setting: 500, joint: 265 };
const DRAW = 0.53, TURN = 0.46;
export const atSetting = (setting: number): Machine => ({ ...STOCK, setting, joint: DRAW * setting });
const rate = (m: Machine, rho: number) => (m.setting ? DRAW * Math.max(100, m.setting * (1 - 0.4 * rho ** 0.7)) : m.joint);

export interface Spot { from: number; to: number; at: number; kind: 'turn' | 'centre' | 'rim' | 'swing'; extra: number; still: number }
export interface ArmReport {
  /** seconds for the segment that ends at each point, and how much of that is waiting for a joint */
  dur: Float64Array; extra: Float64Array;
  total: number; free: number; still: number; spots: Spot[];
  shoulderReversals: number; elbowReversals: number; rimReversals: number; corners: number;
}

export function joints(theta: number, rho: number): [number, number] {
  const e = 2 * Math.acos(Math.max(-1, Math.min(1, rho))), m0 = ((theta - e / 2) / TAU) * STEPS_REV;
  return [m0, ((e - Math.PI) / TAU) * STEPS_REV + COUPLE * m0];
}

export function analyse(p: readonly Point[], m: Machine, share: readonly number[] = []): ArmReport {
  const n = p.length, dur = new Float64Array(n), extra = new Float64Array(n);
  const still = new Float64Array(n), typical = typicalPace(p, m);
  let corners = 0, last: [number, number] | null = null;
  const zig = [0, 1].map(() => ({ ext: 0, dir: 0, count: 0 }));
  let rim = 0;
  let [m0, m1] = joints(p[0][0], p[0][1]);
  zig[0].ext = m0; zig[1].ext = m1;
  const seen = (j: 0 | 1, v: number, rho: number) => { // a reversal counts once the joint has come back 20 steps
    const z = zig[j];
    if (z.dir === 0) { if (Math.abs(v - z.ext) > 20) { z.dir = Math.sign(v - z.ext); z.ext = v; } return; }
    if ((v - z.ext) * z.dir >= 0) z.ext = v;
    else if (Math.abs(v - z.ext) > 20) { z.dir = -z.dir; z.ext = v; z.count++; if (!j && rho > 0.6) rim++; }
  };
  for (let i = 1; i < n; i++) {
    const a = p[i - 1], c = p[i], from = a[0], to = c[0], r0 = a[1], r1 = c[1], len = step(a, c) * TABLE_MM, slow = share[i] ?? 1;
    const turn = !a[1] && !c[1], ease = m.pace ? 1 : slow * (turn ? TURN / DRAW : 1);
    const q = Math.max(1, Math.ceil(Math.abs(to - from) / 0.05), Math.ceil(Math.abs(r1 - r0) / 0.02));
    for (let k = 1; k <= q; k++) {
      const u = k / q, [x0, x1] = joints(from + (to - from) * u, r0 + (r1 - r0) * u);
      const fair = len / q / (m.pace ? Math.min(m.pace * slow, typical) : typical * slow), arm = Math.max(Math.abs(x0 - m0), Math.abs(x1 - m1)) / (rate(m, r0 + ((r1 - r0) * (k - 0.5)) / q) * ease);
      const t = m.pace ? Math.max(len / q / (m.pace * slow), arm) : arm, free = Math.min(fair, t);
      if (t > 1e-9) {
        const v: [number, number] = [(x0 - m0) / t, (x1 - m1) / t];
        if (last && k === 1 && Math.max(Math.abs(v[0] - last[0]), Math.abs(v[1] - last[1])) > m.joint) corners++;
        last = v;
      }
      dur[i] += t; extra[i] += t - free;
      if (t > 0.05 && free < t * 0.1) still[i] += t;
      m0 = x0; m1 = x1; seen(0, m0, r1); seen(1, m1, r1);
    }
  }
  // Join neighbouring slow stretches into spots.
  const spots: Spot[] = [];
  let cur: Spot | null = null, gap = 0;
  const close = () => { if (cur && cur.extra >= 1) spots.push(cur); cur = null; };
  for (let i = 1; i < n; i++) {
    const slow = extra[i] > dur[i] * 0.3 && extra[i] > 1e-6, turn = p[i][1] === 0 && p[i - 1][1] === 0;
    if (slow) {
      if (!cur) cur = { from: i - 1, to: i, at: i, kind: 'swing', extra: 0, still: 0 };
      if (extra[i] / (dur[i] || 1) >= extra[cur.at] / (dur[cur.at] || 1)) cur.at = i;
      cur.to = i; cur.extra += extra[i]; cur.still += still[i]; gap = 0;
      if (turn) cur.kind = 'turn'; else if (cur.kind === 'swing') cur.kind = p[i][1] < 0.35 ? 'centre' : Math.max(p[i][1], p[i - 1][1]) > 0.9 ? 'rim' : 'swing';
    } else if (cur && (gap += dur[i]) > 1) close();
  }
  close();
  const sum = (x: Float64Array) => x.reduce((s, v) => s + v, 0), total = sum(dur);
  return { dur, extra, total, free: total - sum(extra), still: sum(still), spots,
    shoulderReversals: zig[0].count, elbowReversals: zig[1].count, rimReversals: rim, corners };
}

/** The ball speed half of the line is drawn faster than when the joints set the pace: what "slow" is judged against. */
function typicalPace(p: readonly Point[], m: Machine): number {
  const v: { mm: number; len: number }[] = []; let sum = 0;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], c = p[i], q = Math.max(1, Math.ceil(Math.abs(c[0] - a[0]) / 0.1), Math.ceil(Math.abs(c[1] - a[1]) / 0.04));
    for (let k = 0; k < q; k++) {
      const at = (u: number): Point => [a[0] + (c[0] - a[0]) * u, a[1] + (c[1] - a[1]) * u], A = at(k / q), B = at((k + 1) / q), x = joints(...A), y = joints(...B), d = step(A, B) * TABLE_MM;
      const t = Math.max(Math.abs(x[0] - y[0]), Math.abs(x[1] - y[1])) / rate(m, a[1] + ((c[1] - a[1]) * (k + 0.5)) / q);
      if (d > 1e-6 && t > 0) { v.push({ mm: d / t, len: d }); sum += d; }
    }
  }
  v.sort((a, b) => a.mm - b.mm);
  let run = 0; for (const e of v) if ((run += e.len) >= sum / 2) return e.mm;
  return 1;
}
