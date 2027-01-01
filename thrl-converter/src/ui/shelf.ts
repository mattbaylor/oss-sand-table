// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { outline, paces, points, words, type Pace, type Point, type Words } from '../core/drawing';

/** A file, as the list of a table or a website has it. `changed` can be anything that differs after a change; an older table doesn't send it. */
export interface Item { name: string; size: number; changed?: number }
/** What this browser remembers of a drawing, so that each file has to be sent only once. */
export interface Known { name: string; key: string; words: Words; track: Point[]; pace: Pace[]; picture?: Blob }

/** Goes up when the pictures should be made again. */
const LOOK = 1;
export const keyOf = (i: Item) => `${LOOK}/${i.size}/${i.changed ?? ''}`;
export function know(i: Item, text: string): Known { const track = points(text); return { name: i.name, key: keyOf(i), words: words(text), track, pace: paces(text, track.length) }; }
/** The same from a table's outline of the file. */
export const knowOutline = (i: Item, data: ArrayBuffer): Known => ({ name: i.name, key: keyOf(i), ...outline(data) });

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
