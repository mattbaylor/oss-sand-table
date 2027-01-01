// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
/** The service behind the table's Share button, as one file that needs only Node: dist-share/share.mjs */
export default defineConfig({
  resolve: { alias: { '@thrl': at('../thrl-converter/src') }, dedupe: ['lit', 'lit-html', 'lit-element', '@lit/reactive-element'] }, ssr: { noExternal: true },
  publicDir: false, build: { ssr: at('share/main.ts'), outDir: 'dist-share', target: 'node20', rollupOptions: { output: { entryFileNames: 'share.mjs', codeSplitting: false, banner: `/*\n${readFileSync(at('../thrl-converter/web-notice.txt'), 'utf8')}*/` } } },
});
