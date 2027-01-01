// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css } from 'lit';

/** One call to the table that serves this page. Its answers are JSON, and a refusal says why. */
export class Refused extends Error { constructor(m: string, readonly status: number) { super(m); } }
export async function call(method: string, path: string, body?: object | Blob, signal?: AbortSignal): Promise<Response> {
  let r: Response;
  try { r = await fetch(path, { method, signal, body: body instanceof Blob ? body : body && JSON.stringify(body) }); } catch { throw new Error('Lost touch with the table.'); }
  if (!r.ok) {
    const why = await r.json().then((j) => j.error as string, () => '');
    if (r.status === 401 && path !== '/login') window.dispatchEvent(new Event('signed-out'));
    throw new Refused(why ? `${why[0].toUpperCase()}${why.slice(1)}.`.replace(/\.\.$/, '.') : `The table answered ${r.status}.`, r.status);
  }
  return r;
}
export const ask = async <T>(path: string, signal?: AbortSignal): Promise<T> => (await call('GET', path, undefined, signal)).json();
export const tell = async <T = unknown>(path: string, body?: object): Promise<T> => (await call('POST', path, body)).json();

/** A name the table takes: letters, digits, _ and -, at most 27 with the ending. Undefined when it isn't a drawing. */
export function tableName(file: string): string | undefined {
  const end = /\.thrl?$/i.exec(file); if (!end) return undefined;
  const tidy = (s: string) => s.replace(/^-+|-+$/g, '');
  return (tidy(tidy(file.slice(0, end.index).replace(/[^A-Za-z0-9_-]+/g, '-')).slice(0, 27 - end[0].length)) || 'drawing') + end[0].toLowerCase();
}
export const form = css`
  * { box-sizing: border-box; }
  button, .button { min-height: 42px; } label { display: block; margin: 12px 0 4px; } input:not([type=checkbox], [type=range], [type=color]) { width: 100%; min-height: 42px; background: var(--field); border: 1px solid var(--edge); border-radius: 6px; padding: 5px 10px; }
  form button { margin-top: 12px; } p { margin: 6px 0; } .dim { color: var(--dim); } .wait { display: flex; align-items: center; gap: 10px; } .bad { color: var(--bad); } a { color: var(--sand); } code { overflow-wrap: anywhere; } h2 { font-size: 17px; margin: 0; }
  .buttons { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; } .row { display: flex; align-items: center; gap: 10px; margin: 8px 0; } .row > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }`;
