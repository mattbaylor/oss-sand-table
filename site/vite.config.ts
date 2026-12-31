// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { existsSync, readFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const site = JSON.parse(readFileSync(at('site.json'), 'utf8')) as { name: string; address: string; repository: string; drawings: string; branch: string; tips: string; stats: string; extension: string };
const words: Record<string, string> = { ...site, files: `${site.repository}/blob/${site.branch}` };
/** The name, the address and the links come from site.json, so that moving the site is a change in one place. */
const fill: Plugin = {
  name: 'fill-in', transformIndexHtml: {
    order: 'pre', handler: (page, { path }) => ({
      html: page.replace('<meta charset="utf-8">', (m) => `${m}\n<!--\n${readFileSync(at('../thrl-converter/web-notice.txt'), 'utf8')}-->`)
        .replace(/\{\{(\w+)\}\}/g, (_, k: string) => { if (!(k in words)) throw new Error(`site.json has no "${k}"`); return words[k]; }),
      tags: [
        ...(site.address ? [{ tag: 'link', attrs: { rel: 'canonical', href: site.address + path.replace(/^\/|index\.html$/g, '') }, injectTo: 'head' as const }] : []),
        // counts visits, without cookies; the server's security policy has to allow it too (deploy/nginx.conf)
        ...(site.stats ? [{ tag: 'script', attrs: { defer: true, 'data-domain': new URL(site.address).host, src: `${site.stats}/js/script.js` }, injectTo: 'head' as const }] : []),
      ],
    }),
  },
};
/** On the server, /files/ is the folder of approved drawings. Here it is what `npm run files` made. */
const serve = (s: { middlewares: { use(path: string, f: (q: { url?: string }, r: ServerResponse, next: () => void) => void): unknown } }) => {
  s.middlewares.use('/files', (q, r, next) => {
    const name = /^\/([\w-]+\.(?:thrl|json))(?:\?|$)/.exec(q.url ?? '')?.[1], path = name && at(`files/${name}`); if (!path || !existsSync(path)) return next();
    r.setHeader('Content-Type', `${name.endsWith('json') ? 'application/json' : 'text/plain'}; charset=utf-8`); r.setHeader('Cache-Control', 'no-cache'); r.end(readFileSync(path));
  });
};
const files: Plugin = { name: 'shared-files', configureServer: (s) => serve(s), configurePreviewServer: (s) => serve(s) };
export default defineConfig({
  base: './', plugins: [fill, files], server: { host: '127.0.0.1', port: 5210, fs: { allow: [at('..')] } },
  resolve: { alias: { '@thrl': at('../thrl-converter/src') }, dedupe: ['lit', 'lit-html', 'lit-element', '@lit/reactive-element'] },
  define: { __EXT__: JSON.stringify(site.extension), __DRAWINGS__: JSON.stringify(site.drawings) },
  build: { target: 'es2022', modulePreload: false, rollupOptions: { input: [at('index.html'), at('drawings/index.html')] } },
});
