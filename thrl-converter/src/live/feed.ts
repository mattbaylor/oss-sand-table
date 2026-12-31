// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import type { RGB } from '../core/thrl';

/** The table's live feed and commands, version 1: oasis-lab/format/LIVE-FEED.md. */
export interface Hello { live: number; leds: number; first_deg: number; clockwise: boolean }
export interface Drawing { run: number; playing: boolean; file: string; points: number; light: boolean; note: string }
export interface Wire { t: number; state: string; point: number; theta: number | null; rho: number | null; leds?: number[] | null }
export interface Settings { speed: number; dim: number; on: boolean; /** "pattern" when the drawing's own light shows */ light: string; limit_ma: number }
export interface Handlers { hello(h: Hello): void; drawing(d: Drawing): void; settings(s: Settings): void; frame(f: Wire): void }

export class Refused extends Error { constructor(m: string, readonly status: number) { super(m); } }

/** A name the table takes: letters, digits, _ and -, at most 27 with the ending. */
export const fileName = (title: string) => `${title.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 22).replace(/-+$/, '') || 'drawing'}.thrl`;
/** 129 drive levels as 43 colours, 1 being full. They are linear already. */
export const colours = (v: readonly number[]): RGB[] => Array.from({ length: Math.floor(v.length / 3) }, (_, k) => [v[k * 3] / 255, v[k * 3 + 1] / 255, v[k * 3 + 2] / 255]);

/** A drawing that ended before its last point: where it stopped. */
export const stoppedAt = (d: Pick<Drawing, 'run' | 'playing' | 'points'> | undefined, place: number | undefined) => (d?.run && !d.playing && place !== undefined && place < d.points - 1.5 ? Math.floor(place) : undefined);
/** Older firmware answers a stop before the drawing has ended, and refuses (409) whatever comes right after. So ask again for a while. */
export async function patiently<T>(f: () => Promise<T>, tries = 9, pause = 300): Promise<T> {
  for (;;) try { return await f(); } catch (e) { if (!(e instanceof Refused) || e.status !== 409 || --tries <= 0) throw e; await new Promise((r) => setTimeout(r, pause)); }
}

/** Splits a stream of server-sent events, wherever the pieces are cut. */
export function events(on: Handlers): (text: string) => void {
  let buf = '';
  return (text) => {
    buf += text;
    for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) {
      let kind = '', data = ''; for (const line of buf.slice(0, i).split('\n')) if (line.startsWith('event: ')) kind = line.slice(7); else if (line.startsWith('data: ')) data += line.slice(6);
      if (data && (kind === 'hello' || kind === 'drawing' || kind === 'settings' || kind === 'frame')) on[kind](JSON.parse(data));
    }
  };
}

/** The table serves this page, so its commands are at the page's own address and its sign-in cookie does for a key. */
export class TableLink {
  private async call(path: string, init: RequestInit = {}): Promise<Response> {
    let r: Response;
    try { r = await fetch(path, init); } catch (e) { if ((e as Error).name === 'AbortError') throw e; throw new Error('The table did not answer.'); }
    if (!r.ok) { let why = ''; try { why = (await r.json()).error; } catch { /* no reason given */ } throw new Refused(why || `The table answered ${r.status}.`, r.status); }
    return r;
  }
  async signIn(password: string) { await this.call('/login', { method: 'POST', body: JSON.stringify({ password }) }); }
  async file(name: string): Promise<Uint8Array> { return new Uint8Array(await (await this.call(`/files/${encodeURIComponent(name)}`)).arrayBuffer()); }
  async send(name: string, text: string) { await this.call(`/files/${encodeURIComponent(name)}`, { method: 'PUT', body: text }); }
  async say(command: 'play' | 'pause' | 'resume' | 'stop' | 'speed', args: Record<string, string> = {}) { const q = new URLSearchParams(args).toString(); await this.call(`/${command}${q ? `?${q}` : ''}`, { method: 'POST' }); }
  /** Watches until the stream ends or is cut off. */
  async watch(on: Handlers, signal: AbortSignal) {
    const r = await this.call('/live?hz=20', { signal }), rd = r.body!.pipeThrough(new TextDecoderStream()).getReader(), take = events(on);
    for (;;) { let x; try { x = await rd.read(); } catch (e) { if (signal.aborted) throw e; return; } if (x.done) return; take(x.value); }
  }
}
