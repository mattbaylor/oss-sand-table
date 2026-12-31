// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
/** SVG path data and shapes to flattened lines. No DOM needed. */
export type Vec = [x: number, y: number];
export type Mat = [number, number, number, number, number, number];
export interface Stroke { pts: Vec[]; closed: boolean }
export const ID: Mat = [1, 0, 0, 1, 0, 0];
export const mul = (m: Mat, n: Mat): Mat => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
export const map = (m: Mat, p: Vec): Vec => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];

export function parseTransform(s: string | null): Mat {
  let m = ID;
  for (const [, name, args] of (s ?? '').matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const a = (args.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) ?? []).map(Number), r = ((a[0] ?? 0) * Math.PI) / 180;
    const c = Math.cos(r), d = Math.sin(r);
    if (name === 'matrix' && a.length === 6) m = mul(m, a as Mat);
    else if (name === 'translate') m = mul(m, [1, 0, 0, 1, a[0] ?? 0, a[1] ?? 0]);
    else if (name === 'scale') m = mul(m, [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0]);
    else if (name === 'rotate') m = mul(mul(mul(m, [1, 0, 0, 1, a[1] ?? 0, a[2] ?? 0]), [c, d, -d, c, 0, 0]), [1, 0, 0, 1, -(a[1] ?? 0), -(a[2] ?? 0)]);
    else if (name === 'skewX') m = mul(m, [1, 0, Math.tan(r), 1, 0, 0]);
    else if (name === 'skewY') m = mul(m, [1, Math.tan(r), 0, 1, 0, 0]);
  }
  return m;
}

/** A line is [p]; a cubic is [c1, c2, p]. */
export interface Curve { from: Vec; segs: Vec[][]; closed: boolean }

export function parsePath(d: string): Curve[] {
  const out: Curve[] = [];
  let i = 0, cur: Curve | null = null, p: Vec = [0, 0], start: Vec = [0, 0], cmd = '', ctrl: Vec | null = null, prev = '';
  const ws = () => { while (i < d.length && /[\s,]/.test(d[i])) i++; };
  const N = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
  const n = (): number => { ws(); N.lastIndex = i; const m = N.exec(d); if (!m) throw new Error('bad path data'); i = N.lastIndex; return Number(m[0]); };
  const flag = (): number => { ws(); const c = d[i++]; if (c !== '0' && c !== '1') throw new Error('bad path data'); return Number(c); };
  const open = () => { if (!cur) { cur = { from: p, segs: [], closed: false }; out.push(cur); start = p; } return cur; };
  const cubic = (a: Vec, b: Vec, q: Vec) => { open().segs.push([a, b, q]); p = q; };
  const line = (q: Vec) => { open().segs.push([q]); p = q; };
  const quad = (c: Vec, q: Vec) => cubic([p[0] + (2 / 3) * (c[0] - p[0]), p[1] + (2 / 3) * (c[1] - p[1])], [q[0] + (2 / 3) * (c[0] - q[0]), q[1] + (2 / 3) * (c[1] - q[1])], q);
  try {
    for (;;) {
      ws();
      if (i >= d.length) break;
      if (/[a-zA-Z]/.test(d[i])) cmd = d[i++];
      else if (!cmd || /z/i.test(cmd)) throw new Error('bad path data');
      const rel = cmd === cmd.toLowerCase(), o: Vec = rel ? p : [0, 0], C = cmd.toUpperCase();
      const v = (): Vec => { const x = n(); return [x + o[0], n() + o[1]]; };
      const refl = (kinds: string): Vec => (ctrl && kinds.includes(prev) ? [2 * p[0] - ctrl[0], 2 * p[1] - ctrl[1]] : p);
      let c: Vec | null = null;
      if (C === 'M') { p = v(); cur = null; start = p; cmd = rel ? 'l' : 'L'; }
      else if (C === 'L') line(v());
      else if (C === 'H') line([n() + o[0], p[1]]);
      else if (C === 'V') line([p[0], n() + o[1]]);
      else if (C === 'C') { const a = v(), b = v(); c = b; cubic(a, b, v()); }
      else if (C === 'S') { const a = refl('CS'), b = v(); c = b; cubic(a, b, v()); }
      else if (C === 'Q') { const a = v(); c = a; quad(a, v()); }
      else if (C === 'T') { const a = refl('QT'); c = a; quad(a, v()); }
      else if (C === 'A') { const rx = n(), ry = n(), rot = n(), l = flag(), s = flag(), q = v(); for (const [a, b, e] of arc(p, rx, ry, rot, l, s, q)) cubic(a, b, e); if (!rx || !ry) line(q); }
      else if (C === 'Z') { if (cur) { (cur as Curve).closed = true; cur = null; } p = start; }
      else throw new Error('bad path data');
      ctrl = c; prev = C;
    }
  } catch { /* SVG says: draw everything up to the mistake */ }
  return out.filter((c) => c.segs.length);
}

function arc(p: Vec, rx: number, ry: number, rot: number, large: number, sweep: number, q: Vec): Vec[][] {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry || (p[0] === q[0] && p[1] === q[1])) return [];
  const f = (rot * Math.PI) / 180, c = Math.cos(f), s = Math.sin(f), dx = (p[0] - q[0]) / 2, dy = (p[1] - q[1]) / 2;
  const x = c * dx + s * dy, y = -s * dx + c * dy, k = Math.sqrt((x / rx) ** 2 + (y / ry) ** 2);
  if (k > 1) { rx *= k; ry *= k; }
  const den = (rx * y) ** 2 + (ry * x) ** 2, co = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, ((rx * ry) ** 2 - den) / den));
  const cx = (co * rx * y) / ry, cy = (-co * ry * x) / rx, mx = c * cx - s * cy + (p[0] + q[0]) / 2, my = s * cx + c * cy + (p[1] + q[1]) / 2;
  const a0 = Math.atan2((y - cy) / ry, (x - cx) / rx);
  let da = Math.atan2((-y - cy) / ry, (-x - cx) / rx) - a0;
  if (sweep && da < 0) da += 2 * Math.PI; else if (!sweep && da > 0) da -= 2 * Math.PI;
  const m = Math.max(1, Math.ceil(Math.abs(da) / (Math.PI / 4))), t = (4 / 3) * Math.tan(da / m / 4), out: Vec[][] = [];
  const at = (u: number, v: number): Vec => [c * rx * u - s * ry * v + mx, s * rx * u + c * ry * v + my];
  for (let i = 0; i < m; i++) {
    const a = a0 + (da * i) / m, b = a0 + (da * (i + 1)) / m;
    out.push([at(Math.cos(a) - t * Math.sin(a), Math.sin(a) + t * Math.cos(a)), at(Math.cos(b) + t * Math.sin(b), Math.sin(b) - t * Math.cos(b)), i === m - 1 ? q : at(Math.cos(b), Math.sin(b))]);
  }
  return out;
}

export function flatten(curve: Curve, m: Mat, tol: number): Stroke {
  let p = map(m, curve.from);
  const pts: Vec[] = [p];
  for (const seg of curve.segs) {
    const g = seg.map((v) => map(m, v)), q = g[g.length - 1];
    if (g.length === 3) {
      const dev = Math.max(Math.hypot(p[0] - 2 * g[0][0] + g[1][0], p[1] - 2 * g[0][1] + g[1][1]), Math.hypot(g[0][0] - 2 * g[1][0] + q[0], g[0][1] - 2 * g[1][1] + q[1]));
      const n = Math.min(400, Math.max(1, Math.ceil(Math.sqrt((0.75 * dev) / tol))));
      for (let i = 1; i < n; i++) {
        const t = i / n, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
        pts.push([a * p[0] + b * g[0][0] + c * g[1][0] + d * q[0], a * p[1] + b * g[0][1] + c * g[1][1] + d * q[1]]);
      }
    }
    pts.push(q); p = q;
  }
  const a = pts[0], z = pts[pts.length - 1], gap = Math.hypot(a[0] - z[0], a[1] - z[1]);
  const closed = curve.closed || (pts.length > 3 && gap < tol);
  if (closed && gap > 0) pts.push(a);
  return { pts: pts.filter((v, i) => !i || v[0] !== pts[i - 1][0] || v[1] !== pts[i - 1][1]), closed };
}
