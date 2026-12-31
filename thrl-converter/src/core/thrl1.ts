// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { toHex, type Frame, type Light, type Run } from './light';
import { INFO, toLinear, type Info, type Point, type RGB } from './thrl';

/**
 * THRL 1.1, the locked format: reader, checker and writer. The definition is oasis-lab/format/THRL-1.1.md, with the reference
 * reader and test files beside it. A file that uses nothing from 1.1 is written as THRL 1 always was.
 *
 * Places are counted here in thousandths of a point, which is as fine as the format goes.
 */
export const FIRST = '#@ thrl: 1';
export const MAX_LINE = 255, MAX_FILE_LEDS = 1024;
export interface Row { t: number; leds: readonly number[]; color?: string; level?: number; fade: number; /** milliseconds on the play clock, instead of `fade` */ ms?: number }
/** A row of the ball table, in points: a change of speed (percent of the table's own setting) over some points, a rest in ms, or both. */
export interface Ball { at: number; speed?: number; over: number; rest: number }
export const MAX_MS = 600000;
export interface Drawing1 {
  points: Point[]; rows: Row[]; ball: Ball[]; info: Info; comments: string[];
  leds?: number; known: boolean;
  /** false: a reader shows no light from this file */
  used: boolean;
  problems: string[];
}
class Bad extends Error {}
const POINT = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/, CELL = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;

function cells(s: string): string[] {
  const out: string[] = []; let cur = '', quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted && ch === '\\' && i + 1 < s.length) { cur += ch + s[++i]; continue; }
    if (ch === '"') quoted = !quoted;
    if (ch === ',' && !quoted) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (quoted) throw new Bad('a quote is never closed');
  out.push(cur); return out.map((c) => c.replace(/^ +| +$/g, ''));
}
function unquote(c: string): string {
  if (c.length >= 2 && c.startsWith('"') && c.endsWith('"')) return c.slice(1, -1).replace(/\\(.)/g, '$1');
  if (c.startsWith('"')) throw new Bad(`${c} has text after its closing quote`);
  return c;
}
function amount(c: string, hi: number, what: string, lo = 0): number {
  const v = Number(c); if (!CELL.test(c) || v < lo || v > hi) throw new Bad(`${what} "${c}" is not a number from ${lo} to ${hi}`); return v;
}
function which(c: string, n: number): number[] {
  const out: number[] = [], words = c.split(' ').filter(Boolean);
  if (!words.length) throw new Bad('it names no LEDs');
  for (const w of words) {
    if (w === 'all') { for (let k = 0; k < n; k++) out.push(k); continue; }
    const m = /^(0|[1-9]\d{0,4})(?:-(0|[1-9]\d{0,4}))?$/.exec(w); if (!m) throw new Bad(`leds "${w}" is not all, a number or a range`);
    const a = Number(m[1]), b = m[2] === undefined ? a : Number(m[2]); if (Math.max(a, b) >= n) throw new Bad(`LED ${w} is outside 0 to ${n - 1}`);
    if (a <= b) for (let k = a; k <= b; k++) out.push(k); else { for (let k = a; k < n; k++) out.push(k); for (let k = 0; k <= b; k++) out.push(k); }
  }
  return out;
}

export function read(data: Uint8Array): Drawing1 {
  const points: Point[] = [], rows: Row[] = [], info: Info = {}, comments: string[] = [], problems: string[] = [];
  const utf = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }), seen = new Set<string>(), tables: Partial<Record<'light' | 'ball', Table>> = {};
  let known = false, table: Table | 'skip' | undefined, count: number | undefined, leds: number | undefined, shape = 'ring';
  for (let from = 0, n = 1; from < data.length || n === 1; n++) {
    let to = data.indexOf(10, from); if (to < 0) to = data.length;
    let bytes = data.subarray(from, to); from = to + 1;
    const note = (m: string) => { problems.push(`line ${n}: ${m}`); };
    if (bytes[bytes.length - 1] === 13) bytes = bytes.subarray(0, -1);
    if (bytes.length > MAX_LINE) { note(`it is over ${MAX_LINE} bytes, so it is left out`); continue; }
    let line: string; try { line = utf.decode(bytes); } catch { note('it is not UTF-8 text, so it is left out'); continue; }
    if (n === 1) { known = line === FIRST; if (!known) note(`the first line is not "${FIRST}", so all light is left out`); if (line.startsWith('#@')) continue; }
    if (line.startsWith('#@')) {
      if (!known) continue;
      if (points.length) { note('light after the first point is left out'); continue; }
      if (line !== '#@' && line[2] !== ' ') { note('there is no space after #@, so it is left out'); continue; }
      const s = line.slice(3).replace(/ +$/, ''); if (!s) continue;
      if (s.startsWith(' ')) {
        if (table && table !== 'skip') { if (/^ {2}(?! )/.test(s)) table.rows.push([n, s.slice(2)]); else note('the row is not indented by two spaces, so it is left out'); } else if (!table) note('it is indented but belongs to no table, so it is left out');
        continue;
      }
      table = undefined;
      const h = /^([A-Za-z_][A-Za-z0-9_.]*)\[([^\]]*)\](?:\{(.*)\})?:(.*)$/.exec(s);
      if (h) {
        table = 'skip'; const kind = h[1]; if (kind !== 'light' && kind !== 'ball') continue;
        if (tables[kind]) { note(`there is a second ${kind} table; only the first is used`); continue; }
        const t: Table = tables[kind] = { rows: [] };
        try {
          if (h[3] === undefined || h[4].trim()) throw new Bad(`its heading is not of the form ${kind}[N]{point,...}:`);
          const names = cells(h[3]).map(unquote);
          if (new Set(names).size !== names.length || names.includes('')) throw new Bad('a column is named twice or left empty');
          if (!names.includes('point') || (kind === 'light' && !names.includes('leds'))) throw new Bad(`its heading lacks ${kind === 'light' ? 'point or leds' : 'point'}`);
          t.cols = names; table = t; if (/^(0|[1-9]\d*)$/.test(h[2])) t.declared = Number(h[2]); else note(`the number of rows, "${h[2]}", is not a whole number`);
        } catch (e) { note(`the ${kind} table is left out: ${(e as Error).message}`); }
        continue;
      }
      const colon = s.indexOf(':'); if (colon < 0) { note('it is neither "key: value" nor a table, so it is left out'); continue; }
      const k = s.slice(0, colon); let v = s.slice(colon + 1).replace(/^ +| +$/g, '');
      if (!v) { table = 'skip'; continue; }
      if (seen.has(k)) { note(`${k} is given twice; the first is used`); continue; } seen.add(k);
      try { v = unquote(v); } catch (e) { note(`${k} is left out: ${(e as Error).message}`); continue; }
      if (k === 'leds') { if (/^[1-9]\d{0,3}$/.test(v) && Number(v) <= MAX_FILE_LEDS) leds = Number(v); else note(`leds "${v}" is not a whole number from 1 to ${MAX_FILE_LEDS}`); }
      else if (k === 'points') { if (/^(0|[1-9]\d{0,8})$/.test(v)) count = Number(v); else note(`points "${v}" is not a whole number`); }
      else if (k === 'shape') shape = v;
      else if (k === 'thrl') note('thrl belongs on the first line only');
      else if (k === 'table' || (INFO as readonly string[]).includes(k)) info[k as keyof Info] = v;
      continue;
    }
    const w = line.split(/[ \t]+/).filter(Boolean); if (!w.length) continue;
    if (w[0][0] === '#') { comments.push(line.trim()); continue; }
    if (w.length !== 2 || !w.every((x) => POINT.test(x) && Number.isFinite(Number(x)))) { note('it is not a point (two numbers), so it is left out'); continue; }
    const rho = Number(w[1]); if (rho < 0 || rho > 1) note(`rho ${w[1]} is outside 0 to 1`);
    points.push([Number(w[0]), Math.min(1, Math.max(0, rho))]);
  }
  if (points.length < 2) problems.push('a drawing needs at least two points');
  const ball: Ball[] = [], d: Drawing1 = { points, rows, ball, info, comments, leds, known, used: false, problems }, { light: lt, ball: bt } = tables;
  if (!known || !(lt?.cols || bt?.cols)) return d;
  const last = points.length - 1, whole = count === undefined || count === points.length;
  if (count === undefined) problems.push('there is no "points:" line, so a changed track would go unnoticed');
  else if (!whole) problems.push(`${bt?.cols ? 'all light and ball speeds are' : 'all light is'} left out: it was made for a track of ${count} points, and this one has ${points.length}`);
  /** Each row's cells by column name. A row that can't be used is reported and left out. */
  const each = (t: Table, name: string, fine: readonly string[], use: (cell: (c: string) => string | undefined, place: () => number, note: (m: string) => void) => void) => {
    if (t.declared !== undefined && t.declared !== t.rows.length) problems.push(`the ${name} table says ${t.declared} rows and has ${t.rows.length}; all of them are used`);
    let at = 0;
    for (const [n, body] of whole ? t.rows : []) {
      const note = (m: string) => { problems.push(`line ${n}: ${m}`); };
      try {
        const c = cells(body).map(unquote), cols = t.cols!; if (c.length !== cols.length) throw new Bad(`it has ${c.length} cells instead of ${cols.length}`);
        const cell = (k: string) => { const i = cols.indexOf(k); return i < 0 || c[i] === 'null' ? undefined : c[i]; }, point = amount(c[cols.indexOf('point')], last, 'point');
        use(cell, () => {
          for (const k of fine) { const v = cell(k); if ((v?.split('.')[1]?.length ?? 0) > 3) note(`${v} has more than 3 decimal places`); }
          let p = Math.round(point * 1000); if (p < at) { note('the row is out of order; it acts where the one before it does'); p = at; } return (at = p);
        }, note);
      } catch (e) { note(`the row is left out: ${(e as Error).message}`); }
    }
  };
  const opt = (v: string | undefined, hi: number, what: string, lo = 0) => (v === undefined ? undefined : amount(v, hi, what, lo));
  if (bt?.cols && last >= 1) each(bt, 'ball', ['point', 'speed', 'over', 'rest'], (cell, place, note) => {
    const speed = opt(cell('speed'), 100, 'speed', 1), over = opt(cell('over'), 1e9, 'over') ?? 0, rest = opt(cell('rest'), MAX_MS, 'rest') ?? 0, at = place() / 1000;
    if (speed === undefined && !rest) { note('the row changes nothing'); return; }
    if (rest && ball.some((b) => b.rest && b.at === at)) { note('the row is left out: the ball already rests there'); return; }
    ball.push({ at, ...(speed === undefined ? {} : { speed }), over, rest });
  });
  if (!lt?.cols) return d;
  let ok = whole; const all = (m: string) => { problems.push(`all light is left out: ${m}`); ok = false; };
  if (leds === undefined) all('there is no usable "leds:" line');
  if (shape !== 'ring') all(`it is made for the shape "${shape}", not a ring`);
  if (!ok) return d;
  each(lt, 'light', ['point', 'fade', 'ms'], (cell, place, note) => {
    const list = which(cell('leds') ?? 'null', leds!), color = cell('color'), level = opt(cell('level'), 100, 'level'), fade = opt(cell('fade'), 1e9, 'fade') ?? 0, ms = opt(cell('ms'), MAX_MS, 'ms');
    if (color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(color)) throw new Bad(`color "${color}" is not of the form #ff8000`);
    const t = place(), f = Math.round(fade * 1000);
    if (color === undefined && level === undefined) note('the row changes nothing');
    if (ms === undefined && f && t + f > last * 1000) note('the fade runs past the end of the track');
    rows.push({ t, leds: list, ...(color === undefined ? {} : { color: color.toLowerCase() }), ...(level === undefined ? {} : { level }), fade: f, ...(ms === undefined ? {} : { ms }) });
  });
  d.used = true; return d;
}
interface Table { rows: [number, string][]; cols?: string[]; declared?: number }

// ---- rows to keyframes ------------------------------------------------------------------------------------------

interface Key<V> { t: number; v: V; fade: boolean; run?: Run<V>; /** the LED is dark as `run` starts */ dark?: boolean }
/** One LED's colour or level: the rows say where a change starts, the keys say where it arrives. A change the clock has a say in keeps its start (see Frame.run). */
class Lane<V> {
  keys: Key<V>[] = []; private run?: { a: V; b: V; t0: number; t1: number };
  constructor(private readonly mix: (a: V, b: V, u: number) => V) {}
  /** what it is at a place, or undefined when that depends on the clock */
  now(t: number): V | undefined {
    const r = this.run, k = this.keys[this.keys.length - 1]; if (r && t < r.t1) return this.mix(r.a, r.b, (t - r.t0) / (r.t1 - r.t0));
    return !k.run || k.run.ms === 0 || (k.run.ms === undefined && t >= k.t + k.run.pts * 1000) ? k.v : undefined;
  }
  /** `loose`: whether the LED is dark as this starts depends on the clock, so keep the start */
  set(t: number, v: V, fade: number, ms?: number, loose = false, dark = false) {
    if (!this.keys.length) { this.keys.push({ t, v, fade: false }); return; }
    if (ms === 0 && !fade) ms = undefined;
    const from = this.now(t); if (from !== undefined) this.stop(t, from);
    if (ms === undefined && !fade) { this.keys.push({ t, v, fade: false }); return; }
    const k = this.keys[this.keys.length - 1];
    if (ms !== undefined || from === undefined || loose) {
      const start = k.t === t ? from ?? k.run?.start : undefined; if (k.t === t && !k.fade) this.keys.pop();
      this.keys.push({ t, v, fade: false, run: { ...(ms === undefined ? {} : { ms }), pts: fade / 1000, ...(start === undefined ? {} : { start }) }, ...(dark ? { dark } : {}) }); return;
    }
    if (k.t !== t) this.keys.push({ t, v: from, fade: false });
    this.keys.push({ t: t + fade, v, fade: true }); this.run = { a: from, b: v, t0: t, t1: t + fade };
  }
  /** Cut off a fade that is still under way. */
  private stop(t: number, v: V) { const r = this.run; this.run = undefined; if (r && t < r.t1) { this.keys.pop(); if (t > r.t0) this.keys.push({ t, v, fade: true }); } }
  end(last: number): Key<V>[] {
    const r = this.run; if (r && r.t1 > last) { this.stop(last, this.now(last)!); this.keys.push({ t: last, v: r.b, fade: false }); }
    // Two keys on one spot: the light arrives at one value and jumps to the other, so it arrives a thousandth earlier.
    const out: Key<V>[] = [];
    for (const [i, k] of this.keys.entries()) {
      if (this.keys[i + 1]?.t !== k.t) out.push(k);
      else if (k.fade && (out[out.length - 1]?.t ?? -1) < k.t - 1) out.push({ ...k, t: k.t - 1 });
    }
    return out;
  }
}
const mixHex = (a: string, b: string, u: number) => { const x = toLinear(a), y = toLinear(b); return toHex(x.map((v, i) => v + (y[i] - v) * u)); };
const mixNum = (a: number, b: number, u: number) => a + (b - a) * u;

/** The editor's keyframes for a file's rows. */
export function toLight(rows: readonly Row[], n: number, points: number): Light {
  const last = (points - 1) * 1000, lanes = Array.from({ length: n }, () => ({ color: new Lane(mixHex), level: new Lane(mixNum) }));
  for (const r of rows) for (const k of r.leds) {
    const { color, level } = lanes[k];
    if (!color.keys.length) { color.set(r.t, '#000000', 0); level.set(r.t, 100, 0); }
    const was = level.now(r.t), dark = was !== undefined && was <= 0, both = r.level !== undefined;
    if (r.color !== undefined) color.set(r.t, r.color, dark && !(both && r.ms) ? 0 : r.fade, dark && !both ? undefined : r.ms, was === undefined, dark);
    if (r.level !== undefined) level.set(r.t, r.level, r.fade, r.ms);
  }
  return lanes.map(({ color, level }) => {
    if (!color.keys.length) return [];
    const at = new Map<number, Frame>(), l = level.end(last), other = new Map(l.map((k) => [k.t, k]));
    // In the dark a colour applies at once. If the level then jumps at the same place, that has to be said outright.
    const c = color.end(last).map((k): Key<string> => { const y = other.get(k.t); return k.dark && y && !y.run ? { t: k.t, v: k.v, fade: false } : k; });
    const steady = <V>(list: Key<V>[], i: number) => i > 0 && list[i - 1].v === list[i].v && !list[i - 1].run && !list[i].run;
    const put = (t: number, fade: boolean, v: Partial<Frame>) => { const x = at.get(t), run = { ...x?.run, ...v.run }; at.set(t, { ...x, at: t / 1000, fade, ...v, ...(Object.keys(run).length ? { run } : {}) }); };
    const hit = new Map(c.map((k, i) => [k.t, i]));
    l.forEach((k, i) => {
      const j = hit.get(k.t), x = j === undefined ? undefined : c[j], v: Partial<Frame> = { bright: k.v / 100, ...(k.run ? { run: { bright: { ...k.run, ...(k.run.start === undefined ? {} : { start: k.run.start / 100 }) } } } : {}) };
      // A keyframe arrives one way for both values. Where they differ, one that stays the same goes along; failing that the fade ends a thousandth earlier.
      if (!x || x.fade === k.fade) put(k.t, k.fade, v); else if (steady(l, i) || steady(c, j!)) put(k.t, steady(l, i) ? x.fade : k.fade, v); else put(k.fade ? k.t - 1 : k.t, k.fade, v);
    });
    c.forEach((k, i) => { const y = other.get(k.t), v: Partial<Frame> = { color: k.v, ...(k.run ? { run: { color: k.run } } : {}) }; if (!y || y.fade === k.fade || steady(c, i) || steady(l, l.indexOf(y))) put(k.t, y ? at.get(k.t)!.fade : k.fade, v); else put(k.fade ? k.t - 1 : k.t, k.fade, v); });
    return [...at.values()].sort((a, b) => a.at - b.at);
  });
}

// ---- keyframes to rows ------------------------------------------------------------------------------------------

interface Step { t: number; fade: number; ms?: number; color?: string; level?: number }
/** `span` is how many thousandths of a point a number of points from a keyframe on takes up in the track being written. */
function steps(f: readonly Frame[], place: (at: number) => number, span: (at: number, pts: number) => number): Step[] {
  const t = f.map((x) => place(x.at)); f.forEach((x, i) => { const y = f[i + 1]; if (x.fade && y && !y.fade && y.at - x.at < 0.0015) t[i] = t[i + 1]; });
  const tenth = (v: number) => Math.round(v * 1000) / 10, last = place(Infinity);
  const run = <V, W>(x: Frame, r: Run<V> | undefined, as: (v: V) => W) => (r ? { run: { ms: r.ms, pts: r.ms === undefined ? Math.min(span(x.at, r.pts), Math.max(0, last - place(x.at))) : span(x.at, r.pts), ...(r.start === undefined ? {} : { start: as(r.start) }) } } : {});
  const color = f.flatMap((x, i): Key<string>[] => (x.color === undefined ? [] : [{ t: t[i], v: x.color, fade: x.fade, ...run(x, x.run?.color, (v) => v) }])), level = f.flatMap((x, i): Key<number>[] => (x.bright === undefined ? [] : [{ t: t[i], v: tenth(x.bright), fade: x.fade, ...run(x, x.run?.bright, tenth) }]));
  const list: Step[] = [], base: Step = { t: 0, fade: 0, color: color[0]?.run?.start ?? color[0]?.v ?? '#ffffff', level: 0 };
  const add = (at: number, fade: number, v: Partial<Step>, ms?: number) => { const s = list.find((x) => x.t === at && x.fade === fade && x.ms === ms); if (s) Object.assign(s, v); else list.push({ t: at, fade, ...(ms === undefined ? {} : { ms }), ...v }); };
  const walk = <V>(keys: Key<V>[], v0: V, set: (v: V) => Partial<Step>, start?: (t: number) => void) => {
    let p: Key<V> = { t: 0, v: v0, fade: false };
    for (const k of keys) {
      const r = k.run; // while the change before it may still be under way, a key counts even if it asks for the same value
      if (r) {
        if (r.start !== undefined && (r.start !== p.v || p.run)) add(k.t, 0, set(r.start));
        if (k.v !== (r.start ?? p.v) || (p.run && r.start === undefined)) { start?.(k.t); add(k.t, r.pts, set(k.v), r.ms); }
      } else if (k.v !== p.v || p.run) { if (k.fade && k.t > p.t) { start?.(p.t); add(p.t, k.t - p.t, set(k.v)); } else add(k.t, 0, set(k.v)); }
      p = k;
    }
  };
  walk(level, 0, (v) => ({ level: v }));
  // A colour that starts to change just as the light has faded out: say outright that it is dark, so rounding can't matter.
  walk(color, base.color!, (v) => ({ color: v }), (at) => { const k = level.filter((x) => x.t <= at).pop(); if (k?.v === 0 && k.fade && k.t === at) add(at, 0, { level: 0 }); });
  const order = (s: Step) => (s.ms !== undefined ? 1 : s.fade > 0 ? 2 : 0);
  list.sort((a, b) => a.t - b.t || order(a) - order(b));
  if (!list.length || !level.some((k) => k.v > 0 || (k.run?.start ?? 0) > 0)) return [];
  if (order(list[0])) return [base, ...list];
  list[0] = { ...base, ...list[0] }; return list;
}
const trim = (v: number, d: number) => { const s = v.toFixed(d); return s.includes('.') ? s.replace(/\.?0+$/, '') : s; };
const size = (s: string) => new TextEncoder().encode(s).length;
/** LED numbers as the format writes them, in as many cells as it takes to keep lines short. */
function names(leds: readonly number[], n: number, max: number): string[] {
  if (leds.length === n) return ['all'];
  const out: string[] = []; let cur = '';
  for (let i = 0; i < leds.length; i++) { let j = i; while (leds[j + 1] === leds[j] + 1) j++; const w = j === i ? `${leds[i]}` : `${leds[i]}-${leds[j]}`; i = j; if (cur && cur.length + 1 + w.length > max) { out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w; }
  return [...out, cur];
}
/** `place` turns a keyframe's place into a point number of the track being written, and carries on past its end. */
export function lightRows(light: Light, points: number, place: (at: number) => number): { rows: string[]; timed: boolean } {
  const n = light.length, last = (points - 1) * 1000, all = new Map<string, { s: Step; q: number; leds: number[] }>(), t = (at: number) => (at === Infinity ? last : Math.min(last, Math.max(0, Math.round(place(at) * 1000))));
  const span = (at: number, pts: number) => Math.round((place(at + pts) - place(at)) * 1000);
  light.forEach((f, k) => { let q = 0, was = -1; for (const s of steps(f, t, span)) { q = s.t === was ? q + 1 : 0; was = s.t; const id = [s.t, q, s.fade, s.ms, s.color, s.level].join(), g = all.get(id); if (g) g.leds.push(k); else all.set(id, { s, q, leds: [k] }); } });
  const list = [...all.values()].sort((a, b) => a.s.t - b.s.t || a.q - b.q || a.leds[0] - b.leds[0]), timed = list.some(({ s }) => s.ms !== undefined);
  return { timed, rows: list.flatMap(({ s, leds }) => names(leds, n, 190).map((w) => `${trim(s.t / 1000, 3)},${w},${s.color ? `"${s.color}"` : 'null'},${s.level === undefined ? 'null' : trim(s.level, 1)},${trim(s.fade / 1000, 3)}${timed ? `,${s.ms === undefined ? 'null' : trim(s.ms, 3)}` : ''}`)) };
}
/** The ball table's rows, on the track being written. Tidying the centre can bring two rests to one place, which takes one: they become a single rest as long as both. */
export function ballRows(ball: readonly Ball[], points: number, place: (at: number) => number): string[] {
  const rows: { at: number; speed?: number; over: number; rest: number }[] = [];
  for (const b of ball) {
    const p = place(b.at), at = Math.round(Math.min(points - 1, Math.max(0, p)) * 1000) / 1000, was = b.rest ? rows.find((x) => x.rest && x.at === at) : undefined;
    if (was) was.rest = Math.min(MAX_MS, was.rest + b.rest);
    if (!was || b.speed !== undefined) rows.push({ at, speed: b.speed, over: place(b.at + b.over) - p, rest: was ? 0 : b.rest });
  }
  return rows.map((b) => `${trim(b.at, 3)},${b.speed === undefined ? 'null' : trim(b.speed, 3)},${trim(b.over, 3)},${trim(b.rest, 3)}`);
}
/** The tags in the text of a `tags` line: no spaces round them, no empty ones, none twice (A to Z and a to z are the same). */
export function splitTags(text: string): string[] {
  const out = new Map<string, string>();
  for (const x of text.split(',')) { const t = x.replace(/^[ \t]+|[ \t]+$/g, ''), k = t.replace(/[A-Z]/g, (c) => c.toLowerCase()); if (t && !out.has(k)) out.set(k, t); }
  return [...out.values()];
}
/** One tidy line. If it is too long, the spaces after the commas go first, then whole tags from the end. */
function tagLine(text: string): string[] {
  const list = splitTags(text.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' '));
  for (; list.length; list.pop()) for (const gap of [', ', ',']) {
    const v = list.join(gap), line = `#@ tags: ${/^\p{L}[\p{L}\p{N} _.'()/&+,-]*$/u.test(v) ? v : `"${v.replace(/[\\"]/g, '\\$&')}"`}`;
    if (size(line) <= MAX_LINE) return [line];
  }
  return [];
}
export function header(key: string, text: string): string[] {
  if (key === 'tags') return tagLine(text);
  let v = text.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim(); if (!v) return [];
  const plain = /^\p{L}[\p{L}\p{N} _.'()/&+-]*$/u.test(v) && !/^(true|false|null)$/i.test(v);
  for (;;) { const line = `#@ ${key}: ${plain ? v : `"${v.replace(/[\\"]/g, '\\$&')}"`}`; if (size(line) <= MAX_LINE) return [line]; v = [...v].slice(0, -1).join('').trimEnd(); }
}
export function write(points: readonly Point[], light: Light, place: (at: number) => number, info: Info, comments: readonly string[] = [], ball: readonly Ball[] = []): string {
  const { rows, timed } = lightRows(light, points.length, place), out = [FIRST, ...([...INFO, 'table'] as const).flatMap((k) => header(k, info[k] ?? ''))];
  if (rows.length) out.push(`#@ leds: ${light.length}`);
  out.push(`#@ points: ${points.length}`);
  for (const c of comments.slice(0, 40)) { let v = c.replace(/^#@?\s*/, '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim(); while (size(v) > 250) v = [...v].slice(0, -1).join(''); if (v) out.push(`# ${v}`); }
  if (rows.length) { out.push(`#@ light[${rows.length}]{point,leds,color,level,fade${timed ? ',ms' : ''}}:`); for (const r of rows) out.push(`#@   ${r}`); }
  if (ball.length) { out.push(`#@ ball[${ball.length}]{point,speed,over,rest}:`); for (const r of ballRows(ball, points.length, place)) out.push(`#@   ${r}`); }
  const five = (v: number) => trim(v, 5).replace(/^-0$/, '0'); for (const p of points) out.push(`${five(p[0])} ${five(p[1])}`);
  return `${out.join('\n')}\n`;
}

/** What a table with its own ring shows: section 9 of the definition. */
export function onTable(light: readonly RGB[], count: number, zero = 0, clockwise = false): RGB[] {
  const n = light.length, sign = clockwise ? -1 : 1, wrap = (k: number) => light[((k % n) + n) % n];
  if (count === n) { const turn = Math.round((zero * n) / 360); return light.map((_, j) => wrap(turn + sign * j)); }
  return Array.from({ length: count }, (_, j) => {
    const mid = ((zero + (sign * j * 360) / count) * n) / 360, lo = mid - n / count / 2 + 0.5, hi = mid + n / count / 2 + 0.5, sum: RGB = [0, 0, 0];
    for (let k = Math.floor(lo); k < hi; k++) { const w = Math.min(hi, k + 1) - Math.max(lo, k); if (w > 0) wrap(k).forEach((v, i) => { sum[i] += (v * w) / (hi - lo); }); }
    return sum;
  });
}
