// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

const data = (type: string, path: string) => `data:${type};base64,${readFileSync(new URL(path, import.meta.url)).toString('base64')}`;
/** The icon of thrl.ing inside the page itself, for pages a table serves: nothing more to ask the table for. With `home`, also the one a phone
 *  puts on its home screen. That one is a square picture of the same icon, because iPhones don't take SVG there and round the corners themselves. */
export const icon = (home = false): Plugin => ({
  name: 'icon', transformIndexHtml: () => [
    { tag: 'link', attrs: { rel: 'icon', type: 'image/svg+xml', href: data('image/svg+xml', '../site/public/icon.svg') }, injectTo: 'head' as const },
    ...(home ? [{ tag: 'link', attrs: { rel: 'apple-touch-icon', href: data('image/png', './icon-180.png') }, injectTo: 'head' as const }] : []),
  ],
});
