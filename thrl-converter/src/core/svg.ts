// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { flatten, ID, map, mul, parsePath, parseTransform, type Curve, type Mat, type Stroke, type Vec } from './path';
import { join, type Joined, type JoinOptions } from './join';
import { toPolar } from './polar';
import type { Point } from './thrl';

export interface SvgArt { strokes: Stroke[]; page?: { x: number; y: number; w: number; h: number }; notes: string[]; title: string }
const SKIP = new Set(['defs', 'clippath', 'mask', 'marker', 'pattern', 'symbol', 'style', 'script', 'metadata', 'title', 'desc', 'lineargradient', 'radialgradient', 'filter', 'foreignobject']);

/** Read the shapes out of an SVG. Only geometry attributes are looked at: nothing in the file is shown or run. */
export function readSvg(text: string): SvgArt {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml'), root = doc.documentElement;
  if (!root || root.localName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new Error("This file isn't a readable SVG.");
  const box = (root.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  const w = parseFloat(root.getAttribute('width') ?? ''), h = parseFloat(root.getAttribute('height') ?? '');
  const page = box.length === 4 && box.every(Number.isFinite) && box[2] > 0 && box[3] > 0 ? { x: box[0], y: box[1], w: box[2], h: box[3] } : w > 0 && h > 0 ? { x: 0, y: 0, w, h } : undefined;
  const found: { curve: Curve; m: Mat }[] = [], skipped = { text: 0, image: 0, background: 0, same: 0 };

  const walk = (el: Element, m: Mat, depth: number) => {
    const tag = el.localName.toLowerCase(), style = el.getAttribute('style') ?? '';
    const prop = (k: string) => new RegExp(`(?:^|;)\\s*${k}\\s*:\\s*([^;!]+)`).exec(style)?.[1].trim() ?? el.getAttribute(k);
    if (SKIP.has(tag) || depth > 40 || prop('display') === 'none' || prop('visibility') === 'hidden') return;
    if (tag === 'text') { skipped.text++; return; }
    if (tag === 'image') { skipped.image++; return; }
    m = mul(m, parseTransform(el.getAttribute('transform')));
    if (tag === 'use') {
      const id = (el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? '').replace(/^#/, '');
      const ref = id ? [...doc.querySelectorAll('[id]')].find((e) => e.getAttribute('id') === id) : undefined;
      if (!ref) return;
      m = mul(m, [1, 0, 0, 1, parseFloat(el.getAttribute('x') ?? '0') || 0, parseFloat(el.getAttribute('y') ?? '0') || 0]);
      if (ref.localName.toLowerCase() === 'symbol') for (const c of ref.children) walk(c, m, depth + 1);
      else walk(ref, m, depth + 1);
      return;
    }
    const a = (k: string, of = 0) => { const s = el.getAttribute(k) ?? '', v = parseFloat(s); return Number.isFinite(v) ? (s.trim().endsWith('%') ? (v / 100) * of : v) : 0; };
    const W = page?.w ?? 100, H = page?.h ?? 100;
    let d = '';
    if (tag === 'path') d = el.getAttribute('d') ?? '';
    else if (tag === 'line') d = `M${a('x1', W)} ${a('y1', H)}L${a('x2', W)} ${a('y2', H)}`;
    else if (tag === 'polyline' || tag === 'polygon') d = `M${el.getAttribute('points') ?? ''}${tag === 'polygon' ? 'Z' : ''}`;
    else if (tag === 'circle' || tag === 'ellipse') {
      const x = a('cx', W), y = a('cy', H), rx = tag === 'circle' ? a('r', W) : a('rx', W), ry = tag === 'circle' ? rx : a('ry', H);
      if (rx > 0 && ry > 0) d = `M${x + rx} ${y}A${rx} ${ry} 0 0 1 ${x - rx} ${y}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`;
    } else if (tag === 'rect') {
      const x = a('x', W), y = a('y', H), w = a('width', W), h = a('height', H);
      const rx = Math.min(w / 2, a('rx', W) || a('ry', H)), ry = Math.min(h / 2, a('ry', H) || a('rx', W));
      const bare = !prop('stroke') || prop('stroke') === 'none';
      if (bare && page && w >= page.w * 0.99 && h >= page.h * 0.99) { skipped.background++; return; }
      if (w > 0 && h > 0) d = rx > 0 && ry > 0
        ? `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`
        : `M${x} ${y}h${w}v${h}h${-w}Z`;
    }
    if (d) for (const curve of parsePath(d)) found.push({ curve, m });
    for (const c of el.children) walk(c, m, depth + 1);
  };
  for (const c of root.children) walk(c, ID, 0);

  let lo: Vec = [Infinity, Infinity], hi: Vec = [-Infinity, -Infinity];
  for (const { curve, m } of found) for (const v of [curve.from, ...curve.segs.flat()]) { const p = map(m, v); lo = [Math.min(lo[0], p[0]), Math.min(lo[1], p[1])]; hi = [Math.max(hi[0], p[0]), Math.max(hi[1], p[1])]; }
  const size = Math.hypot(hi[0] - lo[0], hi[1] - lo[1]), tol = size / 6000, strokes: Stroke[] = [], seen = new Set<string>();
  for (const { curve, m } of found) {
    const s = flatten(curve, m, tol);
    if (s.pts.length < 2 || !s.pts.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))) continue;
    const key = s.pts.map((p) => `${Math.round(p[0] / tol / 4)},${Math.round(p[1] / tol / 4)}`).join(' ');
    if (seen.has(key)) { skipped.same++; continue; }
    seen.add(key); strokes.push(s);
  }
  const notes: string[] = [], many = (n: number, one: string, more: string) => (n === 1 ? one : more.replace('#', String(n)));
  if (skipped.text) notes.push(many(skipped.text, 'One text item was left out.', '# text items were left out.') + ' Convert text to paths in your drawing app to include it.');
  if (skipped.image) notes.push(many(skipped.image, 'One picture was left out.', '# pictures were left out.') + ' Only lines and shapes can be drawn.');
  if (skipped.background) notes.push('The background rectangle was left out.');
  if (skipped.same) notes.push(many(skipped.same, 'One shape was in the file twice and is drawn once.', '# repeated shapes are drawn once.'));
  if (!strokes.length) throw new Error('No lines or shapes found in this SVG.' + (notes.length ? ' ' + notes.join(' ') : ''));
  return { strokes, page, notes, title: root.querySelector('title')?.textContent?.trim() ?? '' };
}

/** Smallest circle around the points. */
export function enclosing(input: readonly Vec[]): { c: Vec; r: number } {
  const p = [...input];
  let seed = 7;
  for (let i = p.length - 1; i > 0; i--) { seed = (seed * 48271) % 2147483647; const j = seed % (i + 1); [p[i], p[j]] = [p[j], p[i]]; }
  let c: Vec = p[0], r = 0;
  const out = (v: Vec) => Math.hypot(v[0] - c[0], v[1] - c[1]) > r * (1 + 1e-9) + 1e-12;
  const two = (a: Vec, b: Vec) => { c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; r = Math.hypot(a[0] - b[0], a[1] - b[1]) / 2; };
  for (let i = 1; i < p.length; i++) if (out(p[i])) {
    c = p[i]; r = 0;
    for (let j = 0; j < i; j++) if (out(p[j])) {
      two(p[i], p[j]);
      for (let k = 0; k < j; k++) if (out(p[k])) {
        const [ax, ay] = p[i], bx = p[j][0] - ax, by = p[j][1] - ay, cx = p[k][0] - ax, cy = p[k][1] - ay, d = 2 * (bx * cy - by * cx);
        if (Math.abs(d) < 1e-14) continue;
        const b = bx * bx + by * by, e = cx * cx + cy * cy, x = (cy * b - by * e) / d, y = (bx * e - cx * b) / d;
        c = [ax + x, ay + y]; r = Math.hypot(x, y);
      }
    }
  }
  return { c, r };
}

export interface SvgOptions extends JoinOptions { size: number; turn: number }
export function layOut(art: SvgArt, o: SvgOptions): { points: Point[]; how: number[]; joined: Joined } {
  let { c, r } = enclosing(art.strokes.flatMap((s) => s.pts));
  if (art.page) { // a drawing made around the middle of its page keeps that middle, so lines through it stay exact
    const mid: Vec = [art.page.x + art.page.w / 2, art.page.y + art.page.h / 2], off = Math.hypot(mid[0] - c[0], mid[1] - c[1]);
    if (off < r * 0.02) { c = mid; r = Math.max(...art.strokes.flatMap((s) => s.pts.map((p) => Math.hypot(p[0] - mid[0], p[1] - mid[1])))); }
  }
  const k = o.size / (r || 1), f = (o.turn * Math.PI) / 180, C = Math.cos(f) * k, S = Math.sin(f) * k;
  const strokes = art.strokes.map((s) => ({ closed: s.closed, pts: s.pts.map((p): Vec => { const x = p[0] - c[0], y = c[1] - p[1]; return [x * C - y * S, x * S + y * C]; }) }));
  const joined = join(strokes, o);
  return { ...toPolar(joined.pts, joined.how), joined };
}
