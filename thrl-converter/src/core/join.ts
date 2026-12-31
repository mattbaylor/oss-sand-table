// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import type { Stroke, Vec } from './path';

/** How a stretch of the finished line was made. */
export const DRAWN = 0, HOP = 1, RIM = 2, RETRACE = 3;
export interface Joined { pts: Vec[]; how: number[]; hops: number; hopLength: number; rimLength: number; retraced: number }
export interface JoinOptions { start: 'rim' | 'centre' | 'drawing'; end: 'stay' | 'rim' | 'centre'; rim: boolean }

const COST = { hop: 1, rim: 0.35, groove: 0.03 };
const RIM_NODES = 180;
const dist = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * Join shapes into one line, in table units (centre 0,0 and rim 1). Going back over a groove costs almost nothing
 * because it leaves no mark, the rim costs a little, and crossing clean sand costs its full length. Always fetching
 * the cheapest shape not yet drawn is Prim's algorithm, so the new marks come close to the shortest possible set.
 */
export function join(strokes: readonly Stroke[], opt: JoinOptions): Joined {
  const X: number[] = [], Y: number[] = [], owner: number[] = [], vert: number[] = [], adj: { to: number; len: number; a: number; b: number }[][] = [];
  const lines: { pts: Vec[]; closed: boolean; nodes: number[]; done: boolean }[] = [];
  let total = 0;
  for (const s of strokes) for (let i = 1; i < s.pts.length; i++) total += dist(s.pts[i - 1], s.pts[i]);
  const gap = Math.max(0.02, total / 3000);
  const node = (p: Vec, o: number, v: number) => { X.push(p[0]); Y.push(p[1]); owner.push(o); vert.push(v); adj.push([]); return X.length - 1; };

  const addLine = (s: Stroke, done: boolean) => {
    const pts: Vec[] = [s.pts[0]];
    for (let i = 1; i < s.pts.length; i++) {
      const a = s.pts[i - 1], b = s.pts[i], n = Math.ceil(dist(a, b) / gap);
      for (let k = 1; k <= n; k++) pts.push(k === n ? b : [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }
    const id = lines.length, nodes: number[] = [];
    let run = 0, last = -1;
    pts.forEach((p, i) => {
      if (i) run += dist(pts[i - 1], p);
      const end = i === pts.length - 1;
      if (s.closed && end) { // back at the first node
        if (last !== nodes[0]) link(last, nodes[0], run, vert[last], i);
        return;
      }
      if (i === 0 || end || run + (i + 1 < pts.length ? dist(p, pts[i + 1]) : 0) > gap) {
        const n = node(p, id, i);
        if (last >= 0) link(last, n, run, vert[last], i);
        nodes.push(n); last = n; run = 0;
      }
    });
    lines.push({ pts, closed: s.closed, nodes, done });
  };
  const link = (p: number, q: number, len: number, a: number, b: number) => { adj[p].push({ to: q, len, a, b }); adj[q].push({ to: p, len, a: b, b: a }); };
  for (const s of strokes) if (s.pts.length > 1) addLine(s, false);
  const rim0 = X.length;
  for (let k = 0; k < RIM_NODES; k++) node([Math.cos((k * 2 * Math.PI) / RIM_NODES), Math.sin((k * 2 * Math.PI) / RIM_NODES)], -1, k);
  const centre = node([0, 0], -2, 0);

  const out: Joined = { pts: [], how: [], hops: 0, hopLength: 0, rimLength: 0, retraced: 0 };
  const put = (p: Vec, how: number) => {
    const last = out.pts[out.pts.length - 1];
    if (last && last[0] === p[0] && last[1] === p[1]) return;
    if (last) {
      const d = dist(last, p);
      if (how === HOP) out.hopLength += d; else if (how === RIM) out.rimLength += d; else if (how === RETRACE) out.retraced += d;
    }
    out.pts.push(p); out.how.push(last ? how : DRAWN);
  };
  const P = (i: number): Vec => [X[i], Y[i]];
  const isRim = (i: number) => owner[i] === -1;

  /** Cheapest way from any source to any target. Returns the nodes on the way. */
  const travel = (sources: number[], target: (i: number) => boolean): number[] => {
    const N = X.length, d = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), seen = new Uint8Array(N);
    const goal = new Uint8Array(N);
    let best = Infinity;
    for (let i = 0; i < N; i++) goal[i] = target(i) ? 1 : 0;
    for (const s of sources) { d[s] = 0; if (goal[s]) best = 0; }
    const relax = (u: number, v: number, c: number) => { if (c < d[v] && c <= best) { d[v] = c; prev[v] = u; if (goal[v]) best = Math.min(best, c); } };
    for (;;) {
      let u = -1, m = Infinity;
      for (let i = 0; i < N; i++) if (!seen[i] && d[i] < m) { m = d[i]; u = i; }
      if (u < 0) return [];
      if (goal[u]) { const way = [u]; while (prev[u] >= 0) way.push((u = prev[u])); return way.reverse(); }
      seen[u] = 1;
      for (const e of adj[u]) relax(u, e.to, m + e.len * COST.groove);
      if (opt.rim && isRim(u)) for (const v of [rim0 + ((u - rim0 + 1) % RIM_NODES), rim0 + ((u - rim0 + RIM_NODES - 1) % RIM_NODES)]) relax(u, v, m + ((2 * Math.PI) / RIM_NODES) * COST.rim);
      const x = X[u], y = Y[u], room = best - m;
      for (let v = 0; v < N; v++) {
        if (seen[v]) continue;
        const dx = Math.abs(X[v] - x);
        if (dx >= room || (isRim(v) && !opt.rim && !goal[v])) continue;
        const dy = Math.abs(Y[v] - y);
        if (dy < room) relax(u, v, m + Math.sqrt(dx * dx + dy * dy) * COST.hop);
      }
    }
  };
  const follow = (way: number[]) => {
    if (!way.length) return;
    if (!out.pts.length) put(P(way[0]), DRAWN);
    let marked = 0;
    for (let i = 1; i < way.length; i++) {
      const a = way[i - 1], b = way[i], e = adj[a].find((x) => x.to === b);
      if (e) {
        const { pts, closed } = lines[owner[a]], n = pts.length - 1;
        if (closed && Math.abs(e.b - e.a) > n / 2 && lines[owner[a]].nodes.length > 2) { // across the seam
          if (e.a > e.b) { for (let k = e.a + 1; k <= n; k++) put(pts[k], RETRACE); for (let k = 1; k <= e.b; k++) put(pts[k], RETRACE); }
          else { for (let k = e.a - 1; k >= 0; k--) put(pts[k], RETRACE); for (let k = n - 1; k >= e.b; k--) put(pts[k], RETRACE); }
        } else for (let k = e.a; k !== e.b;) { k += Math.sign(e.b - e.a); put(pts[k], RETRACE); }
      } else if (isRim(a) && isRim(b)) put(P(b), RIM);
      else {
        const len = dist(P(a), P(b)), small = len < 0.006;
        put(P(b), small ? RETRACE : HOP);
        if (!small) { marked += len; addLine({ pts: [P(a), P(b)], closed: false }, true); }
      }
    }
    if (marked) out.hops++;
  };

  const entry = (i: number) => {
    const l = lines[owner[i]];
    return owner[i] >= 0 && !l.done && (l.closed || i === l.nodes[0] || i === l.nodes[l.nodes.length - 1]);
  };
  const rimAll = Array.from({ length: RIM_NODES }, (_, k) => rim0 + k);
  let at: number[] = opt.start === 'centre' ? [centre] : opt.start === 'rim' ? rimAll : lines.length ? [lines[0].nodes[0]] : [];
  for (let left = lines.length; left > 0; left--) {
    const way = travel(at, entry);
    if (!way.length) break;
    follow(way);
    const end = way[way.length - 1], l = lines[owner[end]], n = l.pts.length - 1;
    if (!out.pts.length) put(P(end), DRAWN);
    l.done = true;
    if (l.closed) {
      for (let k = vert[end] + 1; k <= n; k++) put(l.pts[k], DRAWN);
      for (let k = 1; k <= vert[end]; k++) put(l.pts[k], DRAWN);
      at = [end];
    } else if (vert[end] === 0) { for (let k = 1; k <= n; k++) put(l.pts[k], DRAWN); at = [l.nodes[l.nodes.length - 1]]; }
    else { for (let k = n - 1; k >= 0; k--) put(l.pts[k], DRAWN); at = [l.nodes[0]]; }
  }
  if (opt.end !== 'stay' && out.pts.length) follow(travel(at, opt.end === 'rim' ? isRim : (i) => i === centre));
  return out;
}
