// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { points } from './drawing';
import { FIRST, header, read, splitTags, write } from './thrl1';

/** Where shared drawings are sent in: GitHub's own page for it, so nobody signs in anywhere else. */
export const SEND_IN = 'https://github.com/mattbaylor/thrl-drawings/upload/main/drawings';
export const DIRECTORY = 'https://thrl.ing/drawings/';
/** What is in the directory, with its tags. Any page may read it. */
export const LISTED = 'https://thrl.ing/files/index.json';
/** The most a shared file may have (site/shared/check.ts). */
const MOST = 1_000_000;
const SAID = ['title', 'by', 'about', 'license', 'tags'] as const;
export type Said = Record<(typeof SAID)[number], string>;

/** The name it is shared under: a .thrl file, short enough for a table. */
export const sharedName = (file: string) => `${file.replace(/\.thrl?$/i, '').slice(0, 22).replace(/-+$/, '')}.thrl`;
/** The same drawing, with these words at its top in place of the ones it had. Its track, light and everything else stay as they are. A .thr file becomes a .thrl file. */
export function labelled(text: string, said: Said): string {
  const lines = text.split(/\r?\n/);
  if (lines[0] !== FIRST) return write(points(text), [], (p) => p, said, lines.filter((l) => l.startsWith('#')));
  let top = true;
  const rest = lines.slice(1).filter((l) => { if (l.trim() && !l.startsWith('#')) top = false; return !top || !SAID.some((k) => l.startsWith(`#@ ${k}:`)); });
  return [FIRST, ...SAID.flatMap((k) => header(k, said[k])), ...rest].join('\n');
}
/** What the directory's check would refuse, said to the person who shares it. */
export function wrong(said: Said, text: string): string[] {
  const out: string[] = [];
  if (!said.title.trim()) out.push('Give it a title.');
  if (!said.by.trim()) out.push('Say who made it.');
  if (!splitTags(said.tags).length) out.push('Add a tag or two, so people can find it.');
  if (!said.license) out.push('Pick a license.');
  if (out.length) return out;
  const data = new TextEncoder().encode(text); if (data.length > MOST) out.push(`The file is ${(data.length / 1e6).toFixed(1)} MB, and 1 MB is the most the directory takes.`);
  const found = read(data).problems; if (found.length) out.push(`The file has a mistake in it, so the directory won't take it: ${found[0]}.`);
  return out;
}
