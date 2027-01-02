// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { icon } from '../../thrl-converter/icon';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const notice = `<head>\n<!--\n${readFileSync(at('../../thrl-converter/web-notice.txt'), 'utf8')}\n${readFileSync(at('web-notice.txt'), 'utf8')}-->`;
/** The table keeps one file, so the script goes inside the page. The table itself says what the page may do (its CSP header). */
const oneFile: Plugin = {
  name: 'one-file', enforce: 'post', apply: 'build',
  generateBundle(_, bundle) {
    const page = Object.values(bundle).find((f) => f.type === 'asset' && f.fileName.endsWith('.html'));
    if (page?.type !== 'asset') return;
    let code = '';
    for (const [name, f] of Object.entries(bundle)) if (f.type === 'chunk') { code += f.code; delete bundle[name]; }
    page.source = String(page.source).replace('<head>', () => notice).replace(/<script type="module"[^>]*><\/script>\s*/, '').replace('</body>', () => `<script type="module">${code.replace(/<\/(script)/gi, '<\\/$1')}</script></body>`);
  },
};
const { TABLE } = process.env;
/** `--mode window` builds the window of the emulated table instead (../emulated-table). It never goes into the firmware. */
export default defineConfig(({ mode }) => ({
  plugins: [icon(true), oneFile], build: { modulePreload: false, target: 'es2022', rollupOptions: mode === 'window' ? { input: at('window.html') } : {} },
  resolve: { alias: { '@thrl': at('../../thrl-converter/src') }, preserveSymlinks: true, dedupe: ['lit'] },
  server: { host: '127.0.0.1', port: 5201, fs: { strict: false }, proxy: TABLE ? { '^/(session|login|logout|password|live|files|play|pause|resume|stop|home|speed|dim|led|status|wifi|bench|keys|hooks|matter|update|editor)': { target: TABLE, secure: false, changeOrigin: true, headers: { origin: TABLE } } } : undefined },
}));
