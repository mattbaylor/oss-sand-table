// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
/** Sending a drawing in to the directory, through the small service at thrl.ing (site/share). */
export const SERVICE = 'https://thrl.ing/share';
const KEPT = 'thrl-pass';

export interface Pass { pass: string; login: string }
export interface Code { device: string; code: string; url: string; /** seconds between two questions */ wait: number; /** how long the code is good */ seconds: number }
export interface Sent { url: string; name: string; login?: string }
/** What went wrong, in words for the person. `status` is 0 when thrl.ing can't be reached. */
export class Refused extends Error { constructor(readonly status: number, message: string, readonly problems: string[] = []) { super(message); } }

async function ask(path: string, body?: BodyInit, pass?: string): Promise<{ status: number; data: any }> {
  let r: Response, data: any;
  try { r = await fetch(SERVICE + path, { method: 'POST', body, credentials: 'omit', referrerPolicy: 'no-referrer', headers: pass ? { authorization: `Bearer ${pass}` } : undefined, signal: AbortSignal.timeout(60000) }); data = await r.json(); } catch { throw new Refused(0, 'thrl.ing can’t be reached right now.'); }
  if (!r.ok) throw new Refused(r.status, typeof data?.error === 'string' ? data.error : 'Something went wrong at thrl.ing.', Array.isArray(data?.problems) ? data.problems.map(String) : []);
  return { status: r.status, data };
}
/** Who signed in on this browser. */
export const signedIn = (): Pass | undefined => { try { const p = JSON.parse(localStorage.getItem(KEPT) ?? 'null'); return typeof p?.pass === 'string' && typeof p.login === 'string' ? p : undefined; } catch { return undefined; } };
export const signOut = () => { try { localStorage.removeItem(KEPT); } catch { /* nothing was kept */ } };
export const askCode = async (): Promise<Code> => { const { data } = await ask('/code'); if (!/^https:\/\/github\.com\//.test(data.url)) throw new Refused(502, 'Something went wrong at thrl.ing.'); return data; };
/** Waits until the person has typed the code on GitHub. Nothing when it was called off. A question that gets lost is asked again. */
export async function signIn(c: Code, stop: AbortSignal): Promise<Pass | undefined> {
  const end = Date.now() + c.seconds * 1000; let wait = Math.max(1, c.wait);
  while (Date.now() < end) {
    await new Promise<void>((done) => { const t = setTimeout(done, wait * 1000); stop.addEventListener('abort', () => { clearTimeout(t); done(); }, { once: true }); }); if (stop.aborted) return;
    try {
      const { status, data } = await ask('/sign-in', c.device); if (stop.aborted) return;
      if (status === 200) { const p = { pass: data.pass, login: data.login }; try { localStorage.setItem(KEPT, JSON.stringify(p)); } catch { /* then it is for this once */ } return p; }
      if (data.wait === 'slower') wait += 5;
    } catch (e) { if (!(e instanceof Refused) || (e.status && e.status !== 502)) throw e; }
  }
  throw new Refused(410, 'The code ran out. Ask for a new one.');
}
export const sendIn = async (name: string, text: string, pass?: string): Promise<Sent> => (await ask(`/drawing?mine=yes&name=${encodeURIComponent(name)}`, text, pass)).data;
