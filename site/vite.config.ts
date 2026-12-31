// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const site = JSON.parse(readFileSync(at('site.json'), 'utf8')) as { name: string; address: string; repository: string; branch: string; tips: string; stats: string; extension: string };
const words: Record<string, string> = { ...site, files: `${site.repository}/blob/${site.branch}` };
/** The name, the address and the links come from site.json, so that moving the site is a change in one place. */
const fill: Plugin = {
  name: 'fill-in', transformIndexHtml: {
    order: 'pre', handler: (page) => ({
      html: page.replace('<meta charset="utf-8">', (m) => `${m}\n<!--\n${readFileSync(at('../thrl-converter/web-notice.txt'), 'utf8')}-->`)
        .replace(/\{\{(\w+)\}\}/g, (_, k: string) => { if (!(k in words)) throw new Error(`site.json has no "${k}"`); return words[k]; }),
      tags: [
        ...(site.address ? [{ tag: 'link', attrs: { rel: 'canonical', href: site.address }, injectTo: 'head' as const }] : []),
        // counts visits, without cookies; the server's security policy has to allow it too (deploy/nginx.conf)
        ...(site.stats ? [{ tag: 'script', attrs: { defer: true, 'data-domain': new URL(site.address).host, src: `${site.stats}/js/script.js` }, injectTo: 'head' as const }] : []),
      ],
    }),
  },
};
export default defineConfig({
  base: './', plugins: [fill], server: { host: '127.0.0.1', port: 5210, fs: { allow: [at('..')] } },
  resolve: { alias: { '@thrl': at('../thrl-converter/src') }, dedupe: ['lit', 'lit-html', 'lit-element', '@lit/reactive-element'] },
  define: { __EXT__: JSON.stringify(site.extension) },
  build: { target: 'es2022', modulePreload: false },
});
