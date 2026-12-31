// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { step, type Point } from '../core/thrl';

/** The line as closely spaced x, y samples, for drawing and for finding what was clicked. */
export class Track {
  readonly x: Float32Array; readonly y: Float32Array; readonly s: Float32Array; readonly how: Uint8Array; readonly seg: Uint32Array;
  constructor(points: readonly Point[], how: readonly number[] = []) {
    const x: number[] = [], y: number[] = [], s: number[] = [], h: number[] = [], g: number[] = [];
    let run = 0;
    const put = (t: number, r: number, d: number, i: number) => { x.push(r * Math.cos(t)); y.push(r * Math.sin(t)); s.push(d); h.push(how[i] ?? 0); g.push(i); };
    points.forEach((p, i) => {
      if (!i) { put(p[0], p[1], 0, 0); return; }
      const a = points[i - 1], d = step(a, p), n = Math.max(1, Math.ceil(d / 0.006), d > 1e-6 ? Math.ceil(Math.abs(p[0] - a[0]) / 0.1) : 1);
      for (let k = 1; k <= n; k++) { const u = k / n; put(a[0] + (p[0] - a[0]) * u, a[1] + (p[1] - a[1]) * u, run + d * u, i); }
      run += d;
    });
    this.x = Float32Array.from(x); this.y = Float32Array.from(y); this.s = Float32Array.from(s); this.how = Uint8Array.from(h); this.seg = Uint32Array.from(g);
  }
  get size() { return this.x.length; }
  /** last sample at or before distance s */
  at(s: number): number { let a = 0, b = this.size - 1; while (a < b) { const m = (a + b + 1) >> 1; if (this.s[m] <= s + 1e-6) a = m; else b = m - 1; } return a; }
  /** samples nearest to a spot, one for each pass of the line, in drawing order */
  near(px: number, py: number, reach: number): number[] {
    let best = Infinity;
    const d = (i: number) => Math.hypot(this.x[i] - px, this.y[i] - py);
    for (let i = 0; i < this.size; i++) best = Math.min(best, d(i));
    if (best > reach) return [];
    const out: number[] = [], lim = best + 0.012;
    for (let i = 0; i < this.size; i++) if (d(i) <= lim) { let k = i; while (i + 1 < this.size && d(i + 1) <= lim) { i++; if (d(i) < d(k)) k = i; } out.push(k); }
    return out;
  }
}
