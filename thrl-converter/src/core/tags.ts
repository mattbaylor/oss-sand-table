// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { plain } from './drawing';
import { splitTags } from './thrl1';

/** A tag and how many of the shared drawings have it. */
export interface Used { tag: string; count: number }
/** As long as the tags of one drawing may be together, with a comma and a space between them. */
export const MOST_TAGS = 180;
/** What the directory's list (`index.json`) says about its tags, the most used first. Anything else in there is passed over. */
export function countTags(list: unknown): Used[] {
  const all = new Map<string, Used>();
  for (const d of Array.isArray(list) ? list : []) {
    const tags: unknown = d?.tags; if (!Array.isArray(tags)) continue;
    for (const tag of splitTags(tags.filter((t): t is string => typeof t === 'string' && t.length <= 60 && !/[\u0000-\u001f\u007f]/.test(t)).join(','))) { const u = all.get(plain(tag)); if (u) u.count++; else all.set(plain(tag), { tag, count: 1 }); }
  }
  return [...all.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)).slice(0, 500);
}
/** How many letters to add, drop, change or swap with the next one, to make one word of the other. */
function apart(a: string, b: string): number {
  let two: number[] = [], one = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) { row[j] = Math.min(row[j - 1] + 1, one[j] + 1, one[j - 1] + +(a[i - 1] !== b[j - 1])); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], two[j - 2] + 1); }
    two = one; one = row;
  }
  return one[b.length];
}
/** The tags in use that may be meant by what was typed: those that start with it, then those with it inside, then those spelled nearly so. `same`: it is one of them. */
export function suggest(typed: string, used: readonly Used[], have: readonly string[], most = 6): { list: Used[]; same: boolean } {
  const t = plain(typed.trim()), had = new Set(have.map(plain)), free = used.filter((u) => !had.has(plain(u.tag)));
  if (!t) return { list: free.slice(0, most), same: false };
  const fit = (u: Used) => { const k = plain(u.tag); return k === t ? 0 : k.startsWith(t) ? 1 : k.includes(t) ? 2 : t.length > 3 && apart(t, k) <= (t.length > 7 ? 2 : 1) ? 3 : 4; };
  const list = free.map((u) => ({ u, f: fit(u) })).filter((x) => x.f < 4).sort((a, b) => a.f - b.f).slice(0, most);
  return { list: list.map((x) => x.u), same: list[0]?.f === 0 };
}
/** One more tag, or several with commas between them. A tag in use keeps the spelling it has there. Nothing when they don't fit any more. */
export function addTags(have: readonly string[], typed: string, used: readonly Used[]): string[] | undefined {
  const known = new Map(used.map((u) => [plain(u.tag), u.tag])), out = [...have], had = new Set(have.map(plain));
  for (const t of splitTags(typed.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' '))) if (!had.has(plain(t))) { had.add(plain(t)); out.push(known.get(plain(t)) ?? t); }
  return out.join(', ').length <= MOST_TAGS ? out : undefined;
}
