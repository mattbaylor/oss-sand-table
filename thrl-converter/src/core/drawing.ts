// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { FIRST, MAX_LINE, splitTags } from './thrl1';

// What every list of drawings needs to know of a file: what it is called, what it says of itself, its track and how long it takes. No browser needed.

/** "comet-wipe.thrl" as a person would write it. */
export const nice = (file: string) => file.replace(/\.thrl?$/, '').replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
export type Point = [number, number];
/** The track of a .thr or .thrl file: theta and rho, a line each. */
export function points(text: string): Point[] {
  const out: Point[] = [];
  for (const line of text.split('\n')) { const [t, r] = line.trim().split(/\s+/); if (r === undefined || t[0] === '#') continue; const p: Point = [Number(t), Number(r)]; if (p.every(Number.isFinite)) out.push(p); }
  return out;
}
/** What a file asks of the ball: from a place on, a speed in percent of the one set, reached over so many points, and a rest there in ms. */
export interface Pace { point: number; speed?: number; over: number; rest: number }
const NUMBER = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;
/** The ball table of a .thrl file, read as the table itself does (format/THRL-1.1.md, sections 8 and 10). */
export function paces(text: string, count: number): Pace[] {
  const out: Pace[] = [], head = text.split(/\r?\n/); let cols: string[] | undefined, inside = false, at = 0, rested = -1;
  if (head[0] !== '#@ thrl: 1') return out;
  const cells = (s: string) => s.split(',').map((c) => c.trim().replace(/^"(.*)"$/, '$1'));
  for (const line of head) {
    if (!line.startsWith('#')) { if (line.trim()) break; continue; }
    if (!line.startsWith('#@ ')) continue;
    const row = /^#@ {3}(\S.*)$/.exec(line); if (/^#@ {2}/.test(line)) { if (!row || !inside || !cols) continue; } else inside = false;
    const said = /^#@ points: *"?(\d+)"? *$/.exec(line); if (said && Number(said[1]) !== count) return [];
    const h = /^#@ ball\[[^\]]*\]\{(.*)\}: *$/.exec(line); if (h && !cols) { cols = cells(h[1]); inside = cols.includes('point'); continue; }
    if (!row || !cols) continue;
    const c = cells(row[1]); if (c.length !== cols.length) continue;
    const get = (name: string, lo: number, hi: number): number | undefined => { const v = c[cols!.indexOf(name)]; return v === undefined || v === 'null' ? undefined : NUMBER.test(v) && Number(v) >= lo && Number(v) <= hi ? Number(v) : NaN; };
    const p = get('point', 0, count - 1), speed = get('speed', 1, 100), over = get('over', 0, 1e9) ?? 0, rest = get('rest', 0, 600000) ?? 0;
    if (p === undefined || [p, speed ?? 0, over, rest].some(Number.isNaN)) continue;
    at = Math.max(at, p); if (rest && at === rested) continue; if (rest) rested = at;
    out.push({ point: at, speed, over, rest });
  }
  return out;
}
/** Between two points the table goes evenly in angle and in distance from the middle. */
export function between(a: Point, b: Point, visit: (p: Point) => void) {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]) * 20, Math.abs(b[1] - a[1]) * 40)));
  for (let i = 1; i <= n; i++) visit([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
}
const RADIUS = 95.4, STEPS = 10240 / (2 * Math.PI), elbow = (r: number) => 2 * Math.asin(Math.min(1, r) * 0.97);
/** Seconds from a place on the track to its end: the ball's speed or the joints' limit, whichever is slower (firmware, motion.c), and the file's own rests. */
export function secondsLeft(track: readonly Point[], place: number, speed: number, pace: readonly Pace[] = []): number {
  const joint = Math.max(200, speed * 20), first = Math.floor(place); let s = 0, next = 0, run = { from: 100, to: 100, at: 0, over: 0 };
  const asked = (p: number) => { const u = run.over ? Math.max(0, Math.min(1, (p - run.at) / run.over)) : 1; return run.from + (run.to - run.from) * u; };
  for (let i = first ? 0 : -1; i < track.length - 1; i++) {
    for (; next < pace.length && pace[next].point <= i + 1; next++) { const p = pace[next]; if (p.speed) run = { from: asked(p.point), to: p.speed, at: p.point, over: p.over }; if (p.point >= place) s += p.rest / 1000; }
    if (i < first) continue;
    let o = track[i]; const share = Math.max(1, asked(i + 0.5)) / 100;
    between(o, track[i + 1], (p) => {
      const e = elbow(p[1]) - elbow(o[1]), way = Math.hypot(p[1] * Math.cos(p[0]) - o[1] * Math.cos(o[0]), p[1] * Math.sin(p[0]) - o[1] * Math.sin(o[0]));
      s += Math.max((way * RADIUS) / (speed * share), (Math.max(Math.abs(e), Math.abs(p[0] - o[0] - e / 2)) * STEPS) / joint); o = p;
    });
  }
  return s;
}
/** How long a whole drawing takes, short enough for a list. */
export function runTime(seconds: number): string {
  const m = Math.round(seconds / 60);
  return m < 1 ? 'under a minute' : m < 60 ? `about ${m} min` : `about ${Math.floor(m / 60)} h ${m % 60} min`;
}
export function timeLeft(seconds: number): string {
  const m = Math.round(seconds / 60);
  return m < 1 ? 'less than a minute left' : m < 60 ? `about ${m} min left` : `about ${Math.floor(m / 60)} h ${m % 60} min left`;
}

/** What a .thrl file says of itself, in its author's words. A .thr file says nothing. */
export interface Words { title?: string; by?: string; about?: string; license?: string; warning?: string; tags: string[] }

const KEYS = ['title', 'by', 'about', 'license', 'warning', 'tags'] as const;
/** The lines at the top of a .thrl file (format/THRL-1.1.md, section 4). They all come before the first point of the track. */
export function words(text: string): Words {
  const got: Partial<Record<(typeof KEYS)[number], string>> = {}, lines = text.split(/\r?\n/, 1)[0] === FIRST ? text.split(/\r?\n/) : [], size = new TextEncoder();
  for (const line of lines) {
    if (!line.startsWith('#')) { if (line.trim()) break; continue; }
    const m = /^#@ ([a-z]+):(.*)$/.exec(line), k = m?.[1] as (typeof KEYS)[number]; if (!m || !KEYS.includes(k) || got[k] !== undefined || size.encode(line).length > MAX_LINE) continue;
    let v = m[2].trim(); if (v.startsWith('"')) { const q = /^"((?:[^"\\]|\\.)*)"$/.exec(v); if (!q) continue; v = q[1].replace(/\\(.)/g, '$1'); }
    got[k] = v;
  }
  const { tags, ...rest } = got; return { ...rest, tags: splitTags(tags ?? '') };
}
/** What a table sends for `/files/NAME?outline`, in place of the whole file: its words, and a line with fewer points that looks the same (firmware, thrl.h).
 *  The places in `pace` are made to fit that line. */
export function outline(data: ArrayBuffer): { words: Words; track: Point[]; pace: Pace[] } {
  const all = new Uint8Array(data), v = new DataView(data), mark = 'outline 1\n'; let end = mark.length;
  if (new TextDecoder().decode(all.subarray(0, end)) !== mark) throw new Error('not an outline');
  while (end < all.length && !(all[end] === 10 && all[end - 1] === 10)) end++;
  const head = new TextDecoder().decode(all.subarray(mark.length, end)), track: Point[] = [], of: number[] = []; let i = end + 1;
  if (i + 6 <= all.length) { let t = v.getInt32(i, true), n = 0; track.push([t / 4096, v.getUint16(i + 4, true) / 65535]); of.push(0); for (i += 6; i + 5 <= all.length; i += 5) { t += v.getInt16(i, true); n += all[i + 4]; track.push([t / 4096, v.getUint16(i + 2, true) / 65535]); of.push(n); } }
  const count = (of.at(-1) ?? -1) + 1;
  const here = (p: number) => { let a = 0, b = of.length - 1; while (a < b) { const m = (a + b) >> 1; if (of[m] < p) a = m + 1; else b = m; } return a && of[a] > of[a - 1] ? a - 1 + Math.min(1, (p - of[a - 1]) / (of[a] - of[a - 1])) : a; };
  return { words: words(head), track, pace: paces(head, count).map((p) => ({ ...p, point: here(p.point), over: p.over && here(p.point + p.over) - here(p.point) })) };
}
/** For comparing words: no accents, no capitals. */
export const plain = (s: string) => s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase();
/** Every word typed is somewhere in what the drawing says of itself. */
export function matches(typed: string, name: string, w?: Words): boolean {
  const all = plain([name, name.replace(/[-_]+/g, ' '), w?.title, w?.by, w?.about, w?.license, w?.warning, w?.tags.join(' ')].filter(Boolean).join('\n'));
  return plain(typed).split(/[\s,]+/).filter(Boolean).every((t) => all.includes(t));
}
/** What to call each file on the page: its title, with the file's name behind it where two have the same one. */
export function titles(files: readonly string[], known: ReadonlyMap<string, Words>): Map<string, string> {
  const own = (f: string) => known.get(f)?.title || nice(f), n = new Map<string, number>(); for (const f of files) n.set(own(f), (n.get(own(f)) ?? 0) + 1);
  return new Map(files.map((f) => [f, n.get(own(f))! > 1 ? `${own(f)} (${f})` : own(f)]));
}
