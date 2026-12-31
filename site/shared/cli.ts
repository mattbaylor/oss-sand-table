#!/usr/bin/env node
// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { appendFileSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compare, look, MOST, type Looked } from './check';

const USAGE = `check.mjs check DRAWINGS [CHANGES]    look at every drawing in a folder. CHANGES is a file with what "git diff --name-status --no-renames" said:
                                      then only drawings may have changed, and only those are described
check.mjs publish DRAWINGS OUT        copy the good ones to the new folder OUT, with an index.json`;
const say = (s: string) => { console.log(s); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${s.replace(/[<>&[\]`*_|\\]/g, '\\$&')}\n\n`); };

/** Everything in the folder. A link, a folder or anything huge isn't opened. */
function open(dir: string) {
  const looked: Looked[] = [], bytes = new Map<string, Uint8Array>(), other: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name), is = lstatSync(path);
    if (!is.isFile() || is.size > 5 * MOST) { other.push(`${name}: it isn’t an ordinary file of a sensible size`); continue; }
    const b = readFileSync(path); bytes.set(name, b); looked.push(look(name, b));
  }
  compare(looked); return { looked, bytes, other };
}

const [what, dir, third] = process.argv.slice(2);
if (what === 'check' && dir) {
  const { looked, other } = open(dir); let bad = other.length; other.forEach((o) => say(`- ${o}`)); let mine = looked;
  if (third) {
    const changed = readFileSync(third, 'utf8').split('\n').filter(Boolean).map((l) => l.split('\t')), at = (p: string) => /^drawings\/([^/]+)$/.exec(p)?.[1];
    for (const [, path] of changed) if (!at(path)) { bad++; say(`- ${path} is not a drawing. A pull request with a drawing changes only files in the drawings folder.`); }
    for (const [how, path] of changed) if (how === 'D' && at(path)) say(`- ${path} is taken away.`);
    const names = new Set(changed.filter(([how]) => how !== 'D').map(([, path]) => at(path))); mine = looked.filter((l) => names.has(l.name));
    // a drawing that was fine before can be hurt by a new one, but only the new one is told
  }
  for (const l of mine) { say(`- ${l.name}: ${l.problems.length ? 'not yet' : 'good'}`); l.problems.forEach((p) => say(`  - fix: ${p}`)); l.notes.forEach((n) => say(`  - ${n}`)); if (l.problems.length) bad++; }
  say(bad ? 'Something needs a change. The editor at https://thrl.ing/editor/ can fill in the title, the author, the license and the tags on its Save tab.' : `All good: ${mine.length} looked at.`); process.exit(bad ? 1 : 0);
} else if (what === 'publish' && dir && third) {
  const { looked, bytes, other } = open(dir), good = looked.filter((l) => !l.problems.length); other.forEach((o) => console.error(`left out ${o}`));
  for (const l of looked) if (l.problems.length) console.error(`left out ${l.name}: ${l.problems.join('; ')}`);
  if (!good.length) { console.error('Not one good drawing, so nothing is published.'); process.exit(1); }
  mkdirSync(third); for (const l of good) writeFileSync(join(third, l.name), bytes.get(l.name)!);
  writeFileSync(join(third, 'index.json'), JSON.stringify(good.map((l) => l.shared))); console.log(`${good.length} drawings`);
} else { console.error(USAGE); process.exit(2); }
