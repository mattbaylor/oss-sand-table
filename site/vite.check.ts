// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
/** The check of shared drawings as one file that needs only Node: dist-check/check.mjs */
export default defineConfig({
  resolve: { alias: { '@thrl': at('../thrl-converter/src') }, dedupe: ['lit', 'lit-html', 'lit-element', '@lit/reactive-element'] }, ssr: { noExternal: true },
  publicDir: false, build: { ssr: at('shared/cli.ts'), outDir: 'dist-check', target: 'node20', rollupOptions: { output: { entryFileNames: 'check.mjs', codeSplitting: false, banner: `/*\n${readFileSync(at('../thrl-converter/web-notice.txt'), 'utf8')}*/` } } },
});
