// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
// Writes oasis-lab/format/examples/ from the same drawings in the retired draft (oasis-lab/format/v1/examples/), with the editor's own code.
//   node examples/from-draft.mjs      in thrl-converter
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const from = new URL('../../oasis-lab/format/v1/examples/', import.meta.url), to = new URL('../../oasis-lab/format/examples/', import.meta.url);
const vite = await createServer({ configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false } });
const { openFile, finish, places } = await vite.ssrLoadModule('/src/ui/doc.ts'), { write } = await vite.ssrLoadModule('/src/core/thrl1.ts');
for (const name of readdirSync(from).filter((n) => n.endsWith('.thrl'))) {
  const d = openFile(name, new Uint8Array(readFileSync(new URL(name, from)))), out = finish(d);
  d.info.about = d.info.about?.replace('; it slows for the last turn', '');      // the slow turn is left out, see below
  if (d.cues.size) console.log(`${name}: the draft slows or waits in ${d.cues.size} places, which THRL 1 can't say. Left out.`);
  writeFileSync(new URL(name, to), write(out.points, d.light, places(out.to).out, d.info, d.comments, d.ball)); console.log(name, d.notes.join(' '));
}
await vite.close();
