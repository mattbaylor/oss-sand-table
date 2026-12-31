// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { FIRST, MAX_LINE, splitTags } from '@thrl/core/thrl1';
import { nice, paces, points, type Pace, type Point } from './table';

/** A file on the table, as its list has it. `changed` is new with this page, so an older table doesn't send it. */
export interface Item { name: string; size: number; changed?: number }
/** What a .thrl file says of itself, in its author's words. A .thr file says nothing. */
export interface Words { title?: string; by?: string; about?: string; license?: string; warning?: string; tags: string[] }
/** What this browser remembers of a drawing, so that the table has to send each file only once. */
export interface Known { name: string; key: string; words: Words; track: Point[]; pace: Pace[]; picture?: Blob }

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
/** Goes up when the pictures should be made again. */
const LOOK = 1;
export const keyOf = (i: Item) => `${LOOK}/${i.size}/${i.changed ?? ''}`;
export function know(i: Item, text: string): Known { const track = points(text); return { name: i.name, key: keyOf(i), words: words(text), track, pace: paces(text, track.length) }; }

const db = new Promise<IDBDatabase | undefined>((done) => {
  try { const r = indexedDB.open('drawings', 1); r.onupgradeneeded = () => r.result.createObjectStore('known', { keyPath: 'name' }); r.onsuccess = () => done(r.result); r.onerror = r.onblocked = () => done(undefined); } catch { done(undefined); }
});
async function on<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  const d = await db; if (!d) return undefined;     // a private window may refuse: then it is read again at the next visit
  return new Promise((done) => { try { const r = f(d.transaction('known', mode).objectStore('known')); r.onsuccess = () => done(r.result); r.onerror = (e) => { e.preventDefault(); done(undefined); }; } catch { done(undefined); } });
}
export const recall = async (): Promise<Known[]> => (await on<Known[]>('readonly', (s) => s.getAll())) ?? [];
export const keep = (k: Known) => on('readwrite', (s) => s.put(k));
export const forget = (name: string) => on('readwrite', (s) => s.delete(name));

const plain = (s: string) => s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase();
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
