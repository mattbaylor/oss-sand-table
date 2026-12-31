// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Expected } from '../src/live/compare';
import { openFile } from '../src/ui/doc';

/** A stand-in for the table that speaks oasis-lab/format/LIVE-FEED.md at the dev server's address.
 *  Sign in with any password but "wrong". `POST /fault?ball=0.05&led=3&slow=1.2&rate=60&place=1300` makes it do something wrong on purpose, run faster, skip ahead, or (`lag=1000`)
 *  answer a stop before the drawing has ended, as older firmware does. */
const files = new Map<string, Buffer>(), T = { leds: 43, zero: 102, clockwise: true, dimmer: 0.8, limit: 500, speed: 6 };
let signed = false, run = 0, playing = false, paused = false, file = '', exp: Expected | undefined, clock = 0, at = 0, last = Date.now(); const bad = { ball: 0, led: -1, slow: 1, rate: 1, lag: 0 }; let light = true, ring: number[] = [], ending = false;
const watching = new Set<ServerResponse>(), say = (r: ServerResponse, kind: string, d: unknown) => r.write(`event: ${kind}\ndata: ${JSON.stringify(d)}\n\n`);
const drawing = () => ({ run, playing, file, points: exp?.points.length ?? 0, light, note: '' });
const place = () => { let a = 0, b = exp!.points.length - 1; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (exp!.time(m) <= at) a = m; else b = m; } return a; };
setInterval(() => {
  const dt = ((Date.now() - last) / 1000) * bad.rate; last = Date.now(); clock += dt; if (!exp) return;
  if (playing && !paused) { at += dt / bad.slow; if (at >= exp.time(exp.points.length - 1)) { playing = false; for (const r of watching) say(r, 'drawing', drawing()); } }
  const p = place(); if (light) ring = exp.leds(p).flat().map((v) => Math.round(v * 25500) / 100);
  const i = Math.min(exp.points.length - 2, Math.floor(p)), a = exp.points[i], b = exp.points[i + 1], leds = [...ring]; if (bad.led >= 0) leds[bad.led * 3] = 200;
  for (const r of watching) say(r, 'frame', { t: Math.round(clock * 1000), state: playing ? (paused ? 'paused' : 'moving') : 'idle', point: p, theta: a[0] + (b[0] - a[0]) * (p - i), rho: Math.max(0, a[1] + (b[1] - a[1]) * (p - i) - bad.ball), leds });
}, 50);
export function serve(q: IncomingMessage, r: ServerResponse): boolean {
  const u = new URL(q.url!, 'http://x'), put = q.method === 'PUT', post = q.method === 'POST', name = u.pathname.slice(7), json = (d: unknown, code = 200) => { r.statusCode = code; r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify(d)); return true; };
  if (!/^\/(live|login|play|pause|resume|stop|speed|fault|files\/.*)$/.test(u.pathname)) return false;
  if (u.pathname === '/login') { let b = ''; q.on('data', (x) => { b += x; }); q.on('end', () => { signed = JSON.parse(b).password !== 'wrong'; json(signed ? { ok: true } : { error: 'wrong password' }, signed ? 200 : 401); }); return true; }
  if (!signed) return json({ error: 'sign in first' }, 401);
  if (u.pathname === '/live') { r.setHeader('Content-Type', 'text/event-stream'); say(r, 'hello', { live: 1, table: 'stand-in', leds: T.leds, first_deg: T.zero, clockwise: T.clockwise, hz: 20 }); say(r, 'drawing', drawing()); say(r, 'settings', { speed: T.speed, dim: T.dimmer, on: true, light: light ? 'pattern' : 'solid', limit_ma: T.limit }); watching.add(r); q.on('close', () => watching.delete(r)); return true; }
  if ((put || u.pathname === '/play') && ending) return json({ error: 'that file is playing' }, 409);
  if (put) { const c: Buffer[] = []; q.on('data', (x) => c.push(x)); q.on('end', () => { files.set(name, Buffer.concat(c)); json({ ok: true }); }); return true; }
  if (u.pathname.startsWith('/files/')) { const f = files.get(name); if (!f) return json({ error: 'no such file' }, 404); r.end(f); return true; }
  if (post) {
    const g = (k: string) => u.searchParams.get(k);
    if (u.pathname === '/play') { const f = files.get(g('file') ?? ''); if (!f) return json({ error: 'no such file' }, 404); file = g('file')!; const doc = openFile(file, new Uint8Array(f)); light = doc.light.some((x) => x.length); exp = new Expected(doc, T); run++; playing = true; paused = false; at = 0; }
    else if (u.pathname === '/stop') { if (bad.lag) { ending = true; setTimeout(() => { ending = playing = false; for (const w of watching) say(w, 'drawing', drawing()); }, bad.lag); return json({ ok: true }); } playing = false; } else if (u.pathname === '/pause') paused = true; else if (u.pathname === '/resume') paused = false;
    else if (u.pathname === '/fault') { for (const k of ['ball', 'led', 'slow', 'rate', 'lag'] as const) if (g(k) !== null) bad[k] = Number(g(k)); if (g('place')) at = exp!.time(Number(g('place'))); return json(bad); }
    for (const w of watching) say(w, 'drawing', drawing()); return json({ ok: true });
  }
  return false;
}
