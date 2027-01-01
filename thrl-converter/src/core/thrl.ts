// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
/**
 * The retired THRL draft (first line "#@ thrl 1", no colon): reader and light model, a port of oasis-lab/format/v1/thrl.py. It
 * is kept to open old files and to make the ready-made looks. The locked format is in thrl1.ts.
 */
export const TAU = Math.PI * 2;
export const LIGHTS = ['ring', 'arc1', 'arc2', 'arc3', 'arc4'] as const;
export type LightName = (typeof LIGHTS)[number];
export type Point = readonly [theta: number, rho: number];
export type RGB = [number, number, number];
export interface Dir { ball: boolean; deg: number }
export interface Fade { n: number; unit: 's' | 'r' }
export interface Settings { color?: string; bright?: number; dir?: Dir; width?: number; soft?: number; fade?: Fade }
export type Key = 'color' | 'bright' | 'dir' | 'width' | 'soft';
export type Cue =
  | { kind: 'light'; light: LightName; set: Settings }
  | { kind: 'speed'; n: number }
  | { kind: 'wait'; n: number };
export type Item = Cue | { kind: 'point'; at: Point };
export const INFO = ['title', 'by', 'about', 'license', 'warning', 'tags'] as const;
export type Info = Partial<Record<(typeof INFO)[number] | 'table', string>>;
export const DEFAULTS: Required<Omit<Settings, 'fade'>> = { color: '#ffffff', bright: 1, dir: { ball: false, deg: 0 }, width: 90, soft: 1 };
export const KEYS: Key[] = ['color', 'bright', 'dir', 'width', 'soft'];

class Bad extends Error {}
const NUM = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
export function num(s: string, lo = -Infinity, hi = Infinity): number {
  if (!NUM.test(s)) throw new Bad(`"${s}" is not a number`);
  const v = Number(s);
  if (!Number.isFinite(v) || v < lo || v > hi) throw new Bad(`${s} is outside ${lo} to ${hi}`);
  return v;
}

function readSetting(k: Key | 'fade', v: string): Settings {
  switch (k) {
    case 'color':
      if (!/^#[0-9a-fA-F]{6}$/.test(v)) throw new Bad(`color "${v}" is not #rrggbb`);
      return { color: v.toLowerCase() };
    case 'bright': return { bright: num(v, 0, 1) };
    case 'soft': return { soft: num(v, 0, 1) };
    case 'width': return { width: num(v, 1, 360) };
    case 'fade': {
      const unit = v.slice(-1);
      if (unit !== 's' && unit !== 'r') throw new Bad(`fade "${v}" needs s or r`);
      return { fade: { n: num(v.slice(0, -1), 0, 10000), unit } };
    }
    case 'dir': {
      if (!v.startsWith('ball')) return { dir: { ball: false, deg: num(v, -36000, 36000) } };
      if (v === 'ball') return { dir: { ball: true, deg: 0 } };
      if (v[4] !== '+' && v[4] !== '-') throw new Bad(`dir "${v}"`);
      return { dir: { ball: true, deg: num(v.slice(4), -36000, 36000) } };
    }
  }
}

export interface Parsed { items: Item[]; info: Info; problems: string[]; comments: string[]; known: boolean }

export function parse(data: Uint8Array): Parsed {
  const items: Item[] = [], info: Info = {}, problems: string[] = [], comments: string[] = [];
  let known = false, n = 0, from = 0;
  const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }), loose = new TextDecoder('latin1');
  while (from <= data.length) {
    let to = data.indexOf(10, from);
    if (to < 0) to = data.length;
    let raw = data.subarray(from, to);
    from = to + 1; n++;
    const note = (m: string) => problems.push(`line ${n}: ${m}`);
    if (raw[raw.length - 1] === 13) raw = raw.subarray(0, -1);
    if (raw.length > 200) { note('longer than 200 bytes, ignored'); continue; }
    let line: string;
    try { line = strict.decode(raw); } catch { note('not UTF-8'); line = loose.decode(raw); }
    const w = line.split(/[ \t]+/).filter(Boolean);
    if (n === 1) {
      known = w.length === 3 && w[0] === '#@' && w[1] === 'thrl' && w[2] === '1';
      if (!known) note("first line is not '#@ thrl 1': only the points are used");
      if (w[0] === '#@' && w[1] === 'thrl') continue;
    }
    if (!w.length) continue;
    if (w[0][0] !== '#') {
      try {
        if (w.length !== 2) throw new Bad('a point is two numbers');
        const th = num(w[0], -20000, 20000);
        let rho = num(w[1]);
        if (rho < 0 || rho > 1) { note(`rho ${rho} is outside 0 to 1`); rho = Math.min(1, Math.max(0, rho)); }
        items.push({ kind: 'point', at: [th, rho] });
      } catch (e) { note(`${(e as Error).message}, ignored`); }
      continue;
    }
    if (w[0] !== '#@') { comments.push(line.trim()); continue; }
    if (!known) continue;
    try {
      const d = w[1];
      if (!d) throw new Bad('empty directive');
      if ((LIGHTS as readonly string[]).includes(d)) {
        const light = d as LightName, seen = new Set<string>();
        let set: Settings = {};
        for (const x of w.slice(2)) {
          const eq = x.indexOf('=');
          if (eq < 0) throw new Bad(`"${x}" has no '='`);
          const k = x.slice(0, eq);
          const ok = ['color', 'bright', 'fade'].includes(k) || (light !== 'ring' && ['dir', 'width', 'soft'].includes(k));
          if (!ok) { note(`unknown setting "${k}", ignored`); continue; }
          if (seen.has(k)) throw new Bad(`${k} given twice`);
          seen.add(k);
          set = { ...set, ...readSetting(k as Key, x.slice(eq + 1)) };
        }
        if (!KEYS.some((k) => k in set)) throw new Bad('changes nothing');
        items.push({ kind: 'light', light, set });
      } else if (d === 'speed' && w.length === 3) items.push({ kind: 'speed', n: num(w[2], 0.1, 1) });
      else if (d === 'wait' && w.length === 3 && w[2].endsWith('s')) items.push({ kind: 'wait', n: num(w[2].slice(0, -1), 0, 60) });
      else if ((INFO as readonly string[]).includes(d)) {
        const rest = line.replace(/^[ \t]*#@[ \t]*/, '').slice(d.length);
        info[d as keyof Info] = rest.replace(/^[ \t]+|[ \t]+$/g, '');
      } else if (d === 'speed' || d === 'wait') throw new Bad(`bad ${d}`);
      else throw new Bad(`directive "${d}" not known here`);
    } catch (e) { note(`${(e as Error).message}, ignored`); }
  }
  let pts = 0, recent: number[] = [];
  for (const it of items) {
    if (it.kind === 'point') pts++;
    if (it.kind === 'light') {
      recent = recent.filter((p) => p > pts - 64);
      recent.push(pts);
      if (recent.length === 65) problems.push(`near point ${pts}: over 64 light lines within 64 points`);
    }
  }
  if (pts < 2) problems.push('a drawing needs at least two points');
  return { items, info, problems, comments, known };
}

// ---- writing ----------------------------------------------------------------------------------------------------

const trim = (v: number, d: number) => {
  const s = v.toFixed(d).replace(/\.?0+$/, '');
  return s === '-0' || s === '' ? '0' : s;
};
function clip(text: string, max: number): string {
  let out = '', used = 0;
  for (const ch of text.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()) {
    const n = new TextEncoder().encode(ch).length;
    if (used + n > max) break;
    out += ch; used += n;
  }
  return out;
}
export function writeThr(points: readonly Point[], info: Info): string {
  const t = clip(info.title ?? '', 180);
  return (t ? `# ${t}\n` : '') + points.map((p) => `${trim(p[0], 5)} ${trim(p[1], 5)}`).join('\n') + '\n';
}

// ---- light ------------------------------------------------------------------------------------------------------

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const toLinear = (hex: string): RGB => [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255)) as RGB;
/** IEEE remainder: nearest multiple, ties to even, as Python's math.remainder. */
export function remainder(x: number, y: number): number {
  const q = x / y;
  let n = Math.round(q);
  if (Math.abs(q % 1) === 0.5) n = 2 * Math.round(q / 2);
  return x - n * y;
}
export const step = (a: Point, b: Point) => Math.hypot(((a[1] + b[1]) / 2) * (b[0] - a[0]), b[1] - a[1]);

type Num = number | RGB;
interface Track { a: Num; b: Num; ball: boolean; start: number; length: number; unit: 's' | 'r' }
type Look = { color: RGB; bright: number; dir: number; width: number; soft: number };

export class Scene {
  private l = new Map<LightName, Record<Key, Track>>();

  private value(name: LightName, k: Key, now: number, s: number, ball: number): Num {
    const t = this.l.get(name)![k];
    const u = t.length <= 0 ? 1 : Math.min(1, Math.max(0, ((t.unit === 's' ? now : s) - t.start) / t.length));
    if (k === 'color') return (t.a as RGB).map((x, i) => x + ((t.b as RGB)[i] - x) * u) as RGB;
    const b = (t.b as number) + (t.ball ? ball : 0);
    return u >= 1 ? b : (t.a as number) + (b - (t.a as number)) * u;
  }
  look(name: LightName, now: number, s: number, ball: number): Look | undefined {
    if (!this.l.has(name)) return undefined;
    return Object.fromEntries(KEYS.map((k) => [k, this.value(name, k, now, s, ball)])) as unknown as Look;
  }
  apply(name: LightName, set: Settings, now: number, s: number, ball: number): void {
    const { n: length, unit } = set.fade ?? { n: 0, unit: 's' as const }, t = unit === 's' ? now : s;
    const target = (k: Key, v: Settings): { b: Num; ball: boolean } =>
      k === 'color' ? { b: toLinear(v.color!), ball: false } : k === 'dir' ? { b: v.dir!.deg, ball: v.dir!.ball } : { b: v[k]!, ball: false };
    let next: Settings = set;
    if (!this.l.has(name)) {
      const rec = {} as Record<Key, Track>;
      for (const k of KEYS) { const { b, ball: f } = target(k, DEFAULTS); rec[k] = { a: b, b, ball: f, start: t, length: 0, unit: 's' }; }
      rec.bright.a = 0; rec.bright.b = 0;
      this.l.set(name, rec);
      next = { ...DEFAULTS, ...set };
    }
    const rec = this.l.get(name)!, cur = this.look(name, now, s, ball)!;
    const dark = cur.bright <= 0 && (rec.bright.b as number) <= 0;
    for (const k of KEYS) {
      if (next[k] === undefined) continue;
      const { b, ball: f } = target(k, next);
      let a: Num = cur[k];
      if (k === 'dir' && (f || rec.dir.ball)) {
        const to = (b as number) + (f ? ball : 0);
        a = to - remainder(to - (a as number), 360);
      }
      rec[k] = { a, b, ball: f, start: t, length: dark && k !== 'bright' ? 0 : length, unit };
    }
  }
  at(x: number, now: number, s: number, ball: number): RGB { return this.ring([x], now, s, ball)[0]; }
  ring(angles: readonly number[], now: number, s: number, ball: number): RGB[] {
    const out = angles.map((): RGB => [0, 0, 0]);
    for (const name of this.l.keys()) {
      const v = this.look(name, now, s, ball)!, h = v.width / 2, e = h * v.soft;
      if (v.bright <= 0) continue;
      angles.forEach((x, i) => {
        let w = 1;
        if (name !== 'ring') { const d = Math.abs(remainder(x - v.dir, 360)); w = d <= h - e ? 1 : d >= h ? 0 : (h - d) / e; }
        for (let c = 0; c < 3; c++) out[i][c] += v.color[c] * v.bright * w;
      });
    }
    return out.map((c) => c.map((v) => Math.min(1, v)) as RGB);
  }
}
