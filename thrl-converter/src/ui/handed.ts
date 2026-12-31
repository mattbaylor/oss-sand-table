// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import type { ThrlApp } from './app';

/** The directory of drawings on the same site opens the editor in a tab of its own and hands it a file, because the editor may not
 *  fetch anything. Only a page from the same address is listened to, only the one that opened this tab, and only once. */
export function takeHanded(app: ThrlApp) {
  const from = window.opener as Window | null; if (!from || !/^https?:$/.test(location.protocol)) return;
  const take = (e: MessageEvent) => {
    const d = e.data as { name?: unknown; bytes?: unknown } | null; if (e.source !== from || e.origin !== location.origin || typeof d?.name !== 'string' || !(d.bytes instanceof ArrayBuffer)) return;
    window.removeEventListener('message', take); app.load(d.name, new Uint8Array(d.bytes));
  };
  window.addEventListener('message', take); from.postMessage('editor-ready', location.origin);
}
