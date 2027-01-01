// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
// The few things of GitHub that the service uses, for its tests and for trying the page: no account, no app and no network needed.
import { createHash, verify } from 'node:crypto';
import { createServer } from 'node:http';

export function fakeGitHub({ publicKey, files = {}, approve = () => true } = {}) {
  const sha = (b) => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
  const s = { files: new Map(Object.entries(files).map(([n, t]) => [n, Buffer.from(t)])), refs: new Map([['heads/main', 'a'.repeat(40)]]), commits: [], pulls: [], asked: [], scopes: undefined, fail: '', polls: 0, approve };
  const server = createServer(async (q, r) => {
    let b = ''; for await (const c of q) b += c; const data = b ? (q.headers['content-type']?.includes('json') ? JSON.parse(b) : Object.fromEntries(new URLSearchParams(b))) : {}, at = decodeURIComponent(new URL(q.url, 'http://x').pathname), what = `${q.method} ${at}`, auth = q.headers.authorization ?? ''; s.asked.push(what);
    const end = (c, d) => { r.writeHead(c, { 'Content-Type': 'application/json' }); r.end(d === undefined ? '' : JSON.stringify(d)); }, repo = '/api/v3/repos/o/d';
    if (s.fail && what.includes(s.fail)) return end(500, { message: 'secret inside' });
    if (at === '/login/device/code') { s.scopes = data.scope; s.polls = 0; return end(200, { device_code: 'device-code-0123456789', user_code: 'WDJB-MJHT', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: s.interval ?? 1 }); }
    if (at === '/login/oauth/access_token') { const a = s.approve(++s.polls); return end(200, a === true ? { access_token: 'gho_person', token_type: 'bearer', scope: '' } : { error: a || 'authorization_pending', error_description: 'x', error_uri: 'x' }); }
    if (at === '/api/v3/user') return auth === 'token gho_person' ? end(200, { id: 42, login: 'ann-draws' }) : end(401, {});
    if (at === `${repo}/installation`) { const [h, p, m] = auth.replace(/^bearer /i, '').split('.'); return m && (!publicKey || verify('sha256', Buffer.from(`${h}.${p}`), publicKey, Buffer.from(m, 'base64url'))) ? end(200, { id: 7 }) : end(401, {}); }
    if (at === '/api/v3/app/installations/7/access_tokens') return end(201, { token: 'ghs_bot', expires_at: new Date(Date.now() + 36e5).toISOString(), permissions: {}, repository_selection: 'selected' });
    if (auth !== 'token ghs_bot') return end(401, {});
    if (what === `GET ${repo}/git/trees/main:drawings`) return end(200, { tree: [...s.files].map(([path, f]) => ({ path, type: 'blob', sha: sha(f) })) });
    if (what === `GET ${repo}/git/ref/heads/main`) return end(200, { object: { sha: s.refs.get('heads/main') } });
    if (what === `POST ${repo}/git/refs`) { const n = data.ref.replace('refs/', ''); if (s.refs.has(n)) return end(422, { message: 'Reference already exists' }); s.refs.set(n, data.sha); return end(201, {}); }
    if (what.startsWith(`DELETE ${repo}/git/refs/`)) { s.refs.delete(at.split('/git/refs/')[1]); return end(204); }
    if (what.startsWith(`PUT ${repo}/contents/`)) { s.commits.push({ path: at.split('/contents/')[1], ...data, text: Buffer.from(data.content, 'base64').toString() }); return end(201, {}); }
    if (what === `GET ${repo}/pulls`) return end(200, s.pulls.filter((p) => p.state === 'open'));
    if (what === `POST ${repo}/pulls`) { const number = s.pulls.length + 1, p = { ...data, number, state: 'open', html_url: `https://github.com/o/d/pull/${number}`, head: { ref: data.head, repo: { full_name: 'o/d' } }, base: { repo: { full_name: 'o/d' } } }; s.pulls.push(p); return end(201, p); }
    end(404, { message: what });
  });
  return { s, server, listen: (port = 0) => new Promise((done) => server.listen(port, '127.0.0.1', () => done(`http://127.0.0.1:${server.address().port}/api/v3`))) };
}
