// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { createHash } from 'node:crypto';
import { read } from '@thrl/core/thrl1';
import { paces, secondsLeft, words } from '@thrl/core/drawing';
import { SPEED, type Shared } from './entry';
import { licenseOf, LICENSES } from '@thrl/core/licenses';

export const MOST = 1_000_000;
/** what a table takes (firmware, api.c): 27 characters with the ending */
const NAME = /^[A-Za-z0-9_-]{1,22}\.thrl$/;
// Nothing a person can't see: control characters, and those that turn or hide the text around them
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/u;

export interface Looked { name: string; /** any of these keeps the drawing out */ problems: string[]; /** for the person who decides */ notes: string[]; shared: Shared; /** the same for two files with the same line */ track: string; whole: string }
const hash = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');

export function look(name: string, bytes: Uint8Array): Looked {
  const problems: string[] = [], notes: string[] = [], file = read(bytes), text = new TextDecoder().decode(bytes), said = words(text), whole = hash(bytes);
  if (!NAME.test(name)) problems.push('the name must be letters, digits, _ or -, and end in .thrl, 27 characters at most with the ending');
  if (bytes.length > MOST) problems.push(`it is ${(bytes.length / 1e6).toFixed(1)} MB, and ${MOST / 1e6} MB is the most`);
  if (HIDDEN.test(text)) problems.push('it has characters in it that can’t be seen; save it as plain text');
  if (!said.title?.trim()) problems.push('it has no title: add a line such as "#@ title: Two suns"');
  if (!said.by?.trim()) problems.push('it doesn’t say who made it: add a line such as "#@ by: Your name"');
  if (!said.tags.length) problems.push('it has no tags: add a line such as "#@ tags: spiral, calm"');
  if (!licenseOf(said.license)) problems.push(`${said.license ? `the license "${said.license}" isn’t one of the three` : 'it has no license'}: add one of ${LICENSES.map((l) => `"#@ license: ${l.id}"`).join(', ')}`);
  problems.push(...file.problems.slice(0, 20)); if (file.problems.length > 20) problems.push(`and ${file.problems.length - 20} more like these`);
  const seconds = file.points.length > 1 ? Math.round(secondsLeft(file.points.map(([t, r]) => [t, r]), 0, SPEED, paces(text, file.points.length))) : 0;
  notes.push(`"${said.title ?? ''}" by ${said.by ?? 'nobody'}, ${said.license ?? 'no license'}, tags: ${said.tags.join(', ') || 'none'}`, `${file.points.length} points, ${file.used ? `${file.rows.length} rows of light` : 'no light'}, about ${Math.round(seconds / 60)} minutes at ${SPEED} mm/s`);
  if (said.about) notes.push(`about: ${said.about}`); if (said.warning) notes.push(`warning: ${said.warning}`);
  if (file.comments.length) notes.push(`${file.comments.length} comment${file.comments.length > 1 ? 's' : ''}, the first: ${file.comments[0]}`);
  return { name, problems, notes, shared: { name, size: bytes.length, changed: parseInt(whole.slice(0, 12), 16), seconds, ...said }, track: hash(JSON.stringify(file.points)), whole };
}
/** What only shows when a drawing is put beside the others. */
export function compare(all: readonly Looked[]) {
  for (const a of all) for (const b of all) {
    if (a === b) continue;
    if (a.name.toLowerCase() === b.name.toLowerCase()) a.problems.push(`${b.name} has the same name but for capitals`);
    if (a.whole === b.whole) a.problems.push(`it is the same file as ${b.name}`); else if (a.track === b.track) a.notes.push(`it has the same line as ${b.name}, with other light or words`);
  }
}
