// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { icon } from './icon';

const notice = `<head>\n<!--\n${readFileSync(new URL('./web-notice.txt', import.meta.url), 'utf8')}-->`;
/** Build to one HTML file that is not allowed to contact anything, so "your file stays on this computer" is enforced by the browser. */
function oneFile(connect = ''): Plugin {
  return {
    name: 'one-file', enforce: 'post', apply: 'build',
    generateBundle(_, bundle) {
      const html = Object.values(bundle).find((f) => f.type === 'asset' && f.fileName.endsWith('.html'));
      if (!html || html.type !== 'asset') return;
      let page = String(html.source), code = '';
      for (const [name, f] of Object.entries(bundle)) if (f.type === 'chunk') { code += f.code; delete bundle[name]; }
      code = code.replace(/<\/(script)/gi, '<\\/$1');
      const hash = createHash('sha256').update(code).digest('base64');
      const csp = `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data:; ${connect}base-uri 'none'; form-action 'none'`;
      page = page.replace(/<script type="module"[^>]*><\/script>\s*/, '').replace('<meta charset="utf-8">', () => `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${csp}">`);
      html.source = page.replace('<head>', () => notice).replace('</body>', () => `<script type="module">${code}</script></body>`);
    },
  };
}
/** `vite --mode live`: a stand-in for the table at the page's own address, so the live page can be tried without one.
 *  With TABLE=https://address and TABLE_KEY=a program key in the environment, a real or emulated table takes its place. */
const { TABLE, TABLE_KEY } = process.env;
const standIn: Plugin = { name: 'stand-in-table', apply: 'serve', async configureServer(s) { if (!TABLE) s.middlewares.use(async (q, r, next) => ((await s.ssrLoadModule('/dev/fake-table.ts')).serve(q, r) ? undefined : next())); } };
const table = TABLE ? { '^/(live(\\?|$)|files|play|pause|resume|stop|speed|status)': { target: TABLE, secure: false, changeOrigin: true, headers: { Authorization: `Bearer ${TABLE_KEY}` }, configure: (p: any) => p.on('proxyReq', (q: any) => { q.removeHeader('origin'); q.removeHeader('referer'); }) } } : undefined;
const common = { server: { host: '127.0.0.1', port: 5199 } };
/** The live page may call two addresses: the table that serves it, and thrl.ing for the tags in use. */
export default defineConfig(({ mode }) => mode === 'live'
  ? { ...common, server: { ...common.server, proxy: table }, plugins: [icon(), oneFile("connect-src 'self' https://thrl.ing; "), standIn], build: { modulePreload: false, target: 'es2022', outDir: 'dist-live', rollupOptions: { input: 'live.html' } } }
  : { ...common, plugins: [oneFile()], build: { modulePreload: false, target: 'es2022' } });
