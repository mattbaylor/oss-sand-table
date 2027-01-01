// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { look, MOST } from '../shared/check';
import { Already, type GitHub, type Person } from './github';

/** What can be changed while it runs. */
export interface Rules { /** people without an account may share */ open: boolean; /** GitHub accounts, by number, that may not */ blocked: number[]; /** drawings a day from one address, without an account */ perAddress: number; /** those without an account that may wait for an answer at a time */ waiting: number; /** drawings a day for one GitHub account */ perPerson: number }
export const RULES: Rules = { open: true, blocked: [], perAddress: 3, waiting: 20, perPerson: 10 };
const DAY = 86_400_000, PASS = 180 * DAY;

class No extends Error { constructor(readonly status: number, message: string, readonly more: object = {}) { super(message); } }

/** So many of something in so long a time, by who did it. Only in memory. */
class Count {
  private all = new Map<string, number[]>();
  constructor(private readonly span: number, private readonly now: () => number) {}
  of(who: string) { const t = this.now() - this.span, l = (this.all.get(who) ?? []).filter((x) => x > t); if (l.length) this.all.set(who, l); else this.all.delete(who); return l.length; }
  add(who: string) { if (this.all.size > 20_000) for (const k of [...this.all.keys()]) this.of(k); this.all.set(who, [...(this.all.get(who) ?? []), this.now()]); }
}
/** One address, or one home where it is IPv6. */
export const home = (ip: string) => { const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip); if (v4 || !ip.includes(':')) return v4?.[1] ?? ip; const [a, b] = ip.toLowerCase().split('::'), l = a.split(':').filter(Boolean), r = b === undefined ? [] : b.split(':').filter(Boolean); return [...l, ...Array(Math.max(0, 8 - l.length - r.length)).fill('0'), ...r].slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':'); };

export class Share {
  private readonly tries: Count; private readonly codes: Count; private readonly shared: Count; private last: Promise<unknown> = Promise.resolve();
  constructor(private readonly hub: Pick<GitHub, 'askCode' | 'who' | 'published' | 'waiting' | 'propose'>, private readonly secret: string, private readonly rules: () => Rules = () => RULES, private readonly now: () => number = Date.now) {
    if (secret.length < 32) throw new Error('the secret for the passes is too short');
    this.tries = new Count(600_000, now); this.codes = new Count(3_600_000, now); this.shared = new Count(DAY, now);
  }
  private sign(s: string) { return createHmac('sha256', this.secret).update(s).digest('base64url'); }
  /** Ours, not GitHub's: it says who somebody is, and opens nothing anywhere else. */
  pass(p: Person) { const s = Buffer.from(JSON.stringify({ i: p.id, l: p.login, e: this.now() + PASS })).toString('base64url'); return `${s}.${this.sign(s)}`; }
  whose(pass: string): Person | undefined {
    const [s, mac, ...rest] = pass.split('.'); if (!s || !mac || rest.length) return;
    const a = Buffer.from(mac), b = Buffer.from(this.sign(s)); if (a.length !== b.length || !timingSafeEqual(a, b)) return;
    const { i, l, e } = JSON.parse(Buffer.from(s, 'base64url').toString()); return e > this.now() ? { id: i, login: l } : undefined;
  }

  async code(ip: string) {
    if (this.codes.of(ip) >= 10) throw new No(429, 'That was a lot of codes. Try again in an hour.'); this.codes.add(ip);
    return this.hub.askCode();
  }
  async signIn(device: string) {
    if (!/^[\w-]{10,100}$/.test(device)) throw new No(400, 'That code isn’t right. Start again.');
    const p = await this.hub.who(device); if (p === 'wait' || p === 'slower') return { wait: p };
    if (p === 'no') throw new No(410, 'GitHub didn’t sign you in: the code ran out, or the answer there was no.');
    return { pass: this.pass(p), login: p.login };
  }
  /** One at a time, so that two at once can't get past a limit or take the same name. */
  drawing(ip: string, name: string, bytes: Uint8Array, pass?: string) { const run = this.last.then(() => this.send(ip, name, bytes, pass)); this.last = run.catch(() => undefined); return run; }
  private async send(ip: string, name: string, bytes: Uint8Array, pass?: string) {
    const r = this.rules(), from = pass === undefined ? undefined : this.whose(pass), who = from ? `github ${from.id}` : `address ${ip}`;
    if (pass !== undefined && !from) throw new No(401, 'Your sign-in has run out. Sign in again.');
    if (from && r.blocked.includes(from.id)) throw new No(403, 'This account can’t share drawings here.');
    if (!from && !r.open) throw new No(403, 'Sharing without an account is off at the moment. Share with GitHub instead.');
    if (this.tries.of(ip) >= 30) throw new No(429, 'That was a lot at once. Try again in ten minutes.'); this.tries.add(ip);
    if (this.shared.of(who) >= (from ? r.perPerson : r.perAddress)) throw new No(429, from ? `That’s ${r.perPerson} drawings in a day, the most there can be. Try again tomorrow.` : `That’s ${r.perAddress} drawings in a day, the most there can be without an account. Share with GitHub, or try again tomorrow.`);
    const l = look(name, bytes); if (l.problems.length) throw new No(422, 'The directory can’t take this drawing yet.', { problems: l.problems });

    const sha = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex'), [there, waiting] = await Promise.all([this.hub.published(), this.hub.waiting()]);
    if ([...there.values()].includes(sha)) throw new No(409, 'This drawing is in the directory already.');
    const mark = sha.slice(0, 16), same = waiting.find((w) => w.branch.split('/')[2] === mark); if (same) return { url: same.url, name: `${same.branch.split('/')[3]}.thrl`, login: from?.login };      // pressed twice, or the answer got lost
    if (!from && waiting.filter((w) => w.branch.startsWith('share/open/')).length >= r.waiting) throw new No(429, 'Many drawings without an account are waiting to be looked at. Share with GitHub, or try again in a few days.');
    // The name is only the file's, so a taken one gets a number and nobody is asked
    const taken = new Set([...there.keys(), ...waiting.map((w) => `${w.branch.split('/')[3]}.thrl`)].map((n) => n.toLowerCase())), stem = name.replace(/\.thrl$/, ''); let free = stem;
    for (let i = 2; taken.has(`${free.toLowerCase()}.thrl`); i++) free = `${stem.slice(0, 22 - `-${i}`.length)}-${i}`;
    const s = l.shared, one = (t = '') => t.replace(/\s+/g, ' ').trim().slice(0, 100), facts = [...l.notes, ...[...there].filter(([n]) => n.toLowerCase() === `${stem.toLowerCase()}.thrl`).map(() => `the name ${stem}.thrl was taken, so it is ${free}.thrl`)].join('\n').replace(/`/g, '´');
    const body = `${from ? `Shared by @${from.login}, signed in with GitHub.` : '**No account.** Nobody checked the name in this drawing.'}\n\nWhat the file says, in the words of whoever sent it:\n\n\`\`\`\n${facts}\n\`\`\`\n\nThey ticked "I made this drawing, or its license lets me share it". Sent in from a sand table’s Share button, through thrl.ing.`;
    try {
      const { url } = await this.hub.propose({ branch: `share/${from ? 'github' : 'open'}/${mark}/${free}`, path: `drawings/${free}.thrl`, bytes, message: `Add ${free}.thrl`, title: `${one(s.title)}, by ${one(s.by)}${from ? '' : ' (no account)'}`.replace(/@/g, '＠'), body, from });
      this.shared.add(who); return { url, name: `${free}.thrl`, login: from?.login };
    } catch (e) { if (e instanceof Already) throw new No(409, 'This drawing was sent in before.'); throw e; }
  }
}

async function read(q: IncomingMessage, most: number): Promise<Buffer> {
  const all: Buffer[] = []; let n = 0;
  for await (const b of q) { n += b.length; if (n > most) throw new No(413, `The file is too big. ${MOST / 1e6} MB is the most.`); all.push(b); }
  return Buffer.concat(all);
}
/** Any page may call this, because every table has an address of its own. It uses no cookies, so a page can't borrow somebody's sign-in. */
export function serve(share: Share, log: (s: string) => void = console.log) {
  const answer = async (q: IncomingMessage): Promise<[number, object]> => {
    const at = new URL(q.url ?? '/', 'http://x'), ip = home(String(q.headers['x-real-ip'] ?? q.socket.remoteAddress ?? '').split(',').pop()!.trim()), path = at.pathname.replace(/^\/share/, '');
    if (q.method === 'GET' && (path === '/' || path === '')) return [200, { ok: true }];
    if (q.method !== 'POST') throw new No(404, 'There’s nothing here.');
    if (path === '/code') return [200, await share.code(ip)];
    if (path === '/sign-in') { const r = await share.signIn((await read(q, 200)).toString()); return ['wait' in r ? 202 : 200, r]; }
    if (path === '/drawing') {
      if (at.searchParams.get('mine') !== 'yes') throw new No(400, 'Share only what you made, or what its license lets you share.');
      const pass = /^Bearer (.+)$/.exec(q.headers.authorization ?? '')?.[1], r = await share.drawing(ip, at.searchParams.get('name') ?? '', await read(q, MOST + 1), pass);
      log(`sent in ${r.name}, ${r.login ? 'GitHub' : 'no account'}: ${r.url}`); return [200, r];
    }
    throw new No(404, 'There’s nothing here.');
  };
  const server = createServer((q: IncomingMessage, r: ServerResponse) => {
    const end = (status: number, data?: object) => { r.writeHead(status, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Max-Age': '600', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...(data && { 'Content-Type': 'application/json' }), ...(status === 413 && { Connection: 'close' }) }); r.end(data && JSON.stringify(data)); };
    if (q.method === 'OPTIONS') { end(204); return; }
    answer(q).then(([s, d]) => end(s, d), (e: unknown) => {
      if (e instanceof No) { end(e.status, { error: e.message, ...e.more }); return; }
      log(`failed: ${e instanceof Error ? e.message : e}`); end(502, { error: 'GitHub didn’t answer as it should. Nothing was sent. Try again in a minute.' });       // never what GitHub said, nor anything of ours
    });
  });
  server.requestTimeout = 60_000; server.headersTimeout = 15_000; server.maxConnections = 100; return server;
}
