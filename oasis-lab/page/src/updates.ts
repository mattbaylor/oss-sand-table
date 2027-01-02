// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { compare, validate } from 'compare-versions';

/* Is there a newer release than what the table runs? The browser asks GitHub, once a day, and keeps the answer. The table itself asks nobody: it gets a release only when its owner presses Install (POST /update in api.c).
   The table's page may reach this one address and no other (Content-Security-Policy in api.c: change both together). */
const ASK = 'https://api.github.com/repos/mattbaylor/oss-sand-table/releases/latest';
const PAGE = 'https://github.com/mattbaylor/oss-sand-table/releases';
const DAY = 86400000, AGAIN = 3600000, KEPT = 'new-versions';

/** what the table's firmware was built for, as GET /status says it. A version before 1.1 doesn't say */
export type Build = 'table' | 'matter' | 'emulator';
export interface Release { version: string; published: string; files: string[] }
interface Kept { off?: boolean; asked?: number; answered?: number; newest?: Release; later?: string }

let kept: Kept = {}, asking: Promise<void> | undefined;
/** Read afresh each time: another tab may have asked, or switched it off. Without storage it lasts for this visit. */
function read() {
  let s: string | null; try { s = localStorage.getItem(KEPT); } catch { return kept; }
  try { kept = (JSON.parse(s ?? '{}') as Kept | null) ?? {}; } catch { kept = {}; } return kept;
}
function keep(more: Kept) { kept = { ...read(), ...more }; try { localStorage.setItem(KEPT, JSON.stringify(kept)); } catch { /* for this visit only */ } }

/** A version as numbers that can be compared. Between releases `git describe` counts on from the last one: 1.0.2-25-g66ba8e6 is 1.0.2 and more. Undefined when it has no number. */
export function plain(v: string | undefined): string | undefined {
  const s = (v ?? '').replace(/-dirty$/, '').replace(/-\d+-g[0-9a-f]{4,}$/, '').replace(/^(\d+\.\d+)(?=-|$)/, '$1.0'); return /^\d+\.\d+\.\d+(-|$)/.test(s) && validate(s) ? s : undefined;
}
/** Undefined when nobody can say, because the table's version has no number. A test build of 1.1, such as 1.1-daily.20270102, is older than 1.1. */
export function newer(release: string, runs: string | undefined): boolean | undefined { const a = plain(runs); return a === undefined ? undefined : compare(release, a, '>'); }

/** GitHub's answer, or undefined when it isn't a finished release with a number. Nothing of it is used as it came, only what looks as it should. */
export function release(j: unknown): Release | undefined {
  const { tag_name: tag, published_at: at, draft, prerelease, assets } = (j ?? {}) as { tag_name?: unknown; published_at?: unknown; draft?: boolean; prerelease?: boolean; assets?: { name?: unknown }[] };
  if (draft || prerelease || typeof tag !== 'string' || !/^v\d{1,4}(\.\d{1,4}){1,2}$/.test(tag)) return undefined;
  return { version: tag.slice(1), published: typeof at === 'string' && !Number.isNaN(Date.parse(at)) ? at : '', files: (Array.isArray(assets) ? assets : []).map((a) => a?.name).filter((n): n is string => typeof n === 'string' && /^[\w.-]{1,60}$/.test(n)) };
}
export const notes = (r: Release) => `${PAGE}/tag/v${r.version}`;
/** The update file for this table, if the release has it. A table that doesn't say what it was built for gets no guess. */
export function file(r: Release, build: Build | undefined): { name: string; url: string } | undefined {
  const name = build === 'matter' ? 'table-matter-update.bin' : build === 'table' ? 'table-update.bin' : ''; return name && r.files.includes(name) ? { name, url: `${PAGE}/download/v${r.version}/${name}` } : undefined;
}

export const state = () => { const { off, answered, newest, later } = read(); return { on: !off, answered, newest, later }; };
export const turn = (on: boolean) => keep({ off: !on });
/** "Not now": nothing more about this version on top of the page. Settings still says it. */
export const later = (version: string) => keep({ later: version });

/** Ask GitHub now. It throws, in words for the owner, when that fails. */
export function look(): Promise<void> {
  return asking ??= (async () => {
    keep({ asked: Date.now() }); let r: Response;
    try { r = await fetch(ASK, { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: AbortSignal.timeout(15000) }); } catch { throw new Error("Your browser couldn't reach GitHub. Is it on the internet?"); }
    if (r.status === 403 || r.status === 429) throw new Error('GitHub has had too many questions from your network. Try again in an hour.');
    const newest = r.ok ? release(await r.json().catch(() => undefined)) : undefined; if (!newest) throw new Error(`GitHub gave no answer that this page understands (${r.status}).`);
    keep({ newest, answered: Date.now() });
  })().finally(() => { asking = undefined; });
}
/** Once a day, and an hour after a try that failed. Without an answer it says nothing: a table may well live without the internet. */
export async function daily(now = Date.now()): Promise<void> {
  const { off, asked = 0, answered = 0 } = read(), since = (t: number) => (t > now ? Infinity : now - t);      // a clock that was wrong once must not stop it for years
  if (!off && since(answered) >= DAY && since(asked) >= AGAIN) await look().catch(() => {});
}
