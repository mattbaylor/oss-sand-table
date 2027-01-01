// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
// The built service, as it runs on the server, against a stand-in for GitHub: npm test
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fakeGitHub } from './fake-github.mjs';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const file = (n = 1, more = '') => `#@ thrl: 1\n#@ title: Night tide\n#@ by: Ann\n#@ license: CC-BY-4.0\n#@ tags: spiral\n${more}0 0\n${n} 1\n`;
let port = 18100 + process.pid % 800;
async function start(t, opts = {}, rules) {
  const gh = fakeGitHub({ publicKey, ...opts }), api = await gh.listen(), dir = mkdtempSync(join(tmpdir(), 'share-')), at = ++port; writeFileSync(join(dir, 'app-key'), privateKey); writeFileSync(join(dir, 'pass-secret'), 'x'.repeat(40)); if (rules) writeFileSync(join(dir, 'rules.json'), rules);
  const p = spawn(process.execPath, [new URL('../dist-share/share.mjs', import.meta.url).pathname], { env: { PATH: process.env.PATH, CREDENTIALS_DIRECTORY: dir, APP_ID: '1', CLIENT_ID: 'Iv1', REPOSITORY: 'o/d', GITHUB_API: api, PORT: String(at), RULES: join(dir, 'rules.json') } }); let log = ''; p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; });
  t.after(() => { p.kill(); gh.server.close(); gh.server.closeAllConnections(); rmSync(dir, { recursive: true }); });
  for (let i = 0; !log.includes('listening'); i++) { assert(i < 100, log); await new Promise((r) => setTimeout(r, 50)); }
  const ask = async (path, body, h = {}) => { const r = await fetch(`http://127.0.0.1:${at}/share${path}`, { method: 'POST', body, headers: h }); return { status: r.status, cors: r.headers.get('access-control-allow-origin'), ...(await r.json()) }; };
  const send = (text = file(), { name = 'night-tide.thrl', pass, ip = '198.51.100.7', mine = 'yes' } = {}) => ask(`/drawing?name=${encodeURIComponent(name)}&mine=${mine}`, text, { 'x-real-ip': ip, ...(pass && { authorization: `Bearer ${pass}` }) });
  return { gh: gh.s, ask, send, dir, log: () => log, at };
}

test('without an account: one pull request that says so', async (t) => {
  const { gh, send, log } = await start(t), r = await send(); assert.equal(r.status, 200, JSON.stringify(r) + log()); assert.equal(r.cors, '*'); assert.equal(r.url, 'https://github.com/o/d/pull/1');
  assert.equal(gh.pulls[0].title, 'Night tide, by Ann (no account)'); assert.match(gh.pulls[0].body, /^\*\*No account\.\*\*/); assert.equal(gh.commits[0].path, 'drawings/night-tide.thrl'); assert.equal(gh.commits[0].text, file()); assert.equal(gh.commits[0].author, undefined);
  const again = await send(); assert.equal(again.status, 200); assert.equal(again.url, r.url); assert.equal(gh.pulls.length, 1, 'the same one twice is one');
  assert(!log().includes('198.51')); assert(!log().includes('Ann'));
});
test('with GitHub: a code, a name, and the change in that name', async (t) => {
  const { gh, ask, send } = await start(t, { approve: (n) => n > 2 || (n === 2 ? 'slow_down' : '') }), c = await ask('/code'); assert.equal(c.code, 'WDJB-MJHT'); assert(!gh.scopes, 'it asks for no permission');
  assert.deepEqual([await ask('/sign-in', c.device), await ask('/sign-in', c.device)].map((x) => [x.status, x.wait]), [[202, 'wait'], [202, 'slower']]);
  const p = await ask('/sign-in', c.device); assert.equal(p.login, 'ann-draws'); assert(!JSON.stringify(p).includes('gho_'), 'GitHub’s token stays here');
  const r = await send(file(), { pass: p.pass }); assert.equal(r.status, 200); assert.equal(gh.pulls[0].title, 'Night tide, by Ann'); assert.match(gh.pulls[0].body, /^Shared by @ann-draws, signed in/); assert.deepEqual(gh.commits[0].author, { name: 'ann-draws', email: '42+ann-draws@users.noreply.github.com' });
  const [s, mac] = p.pass.split('.'), forged = `${Buffer.from(JSON.stringify({ i: 1, l: 'matt', e: 9e15 })).toString('base64url')}.${mac}`;
  for (const bad of [forged, s, `${p.pass}x`, 'x.y', `${p.pass}.z`]) assert.equal((await send(file(2), { pass: bad })).status, 401, bad); assert.equal(gh.pulls.length, 1);
});
test('a no on GitHub, and a code that is nonsense', async (t) => {
  const { ask } = await start(t, { approve: () => 'access_denied' }); assert.equal((await ask('/sign-in', 'device-code-0123456789')).status, 410); assert.equal((await ask('/sign-in', 'a b')).status, 400); assert.equal((await ask('/sign-in', 'x'.repeat(9999))).status, 413);
});
test('what the directory would refuse never reaches GitHub', async (t) => {
  const { gh, send } = await start(t); const r = await send('0 0\n1 1\n'); assert.equal(r.status, 422); assert(r.problems.length > 3);
  for (const name of ['../x.thrl', 'x.html', 'a b.thrl', '', `${'x'.repeat(23)}.thrl`]) assert.equal((await send(file(), { name })).status, 422, name);
  assert.equal((await send('x'.repeat(1_100_000)).catch(() => ({ status: 413 }))).status, 413); assert.equal((await send(file(), { mine: '' })).status, 400); assert.equal(gh.asked.length, 0);
});
test('names and drawings that are there already', async (t) => {
  const { gh, send } = await start(t, { files: { 'night-tide.thrl': file(1), 'Name-of-22-letters-abc.thrl': file(9) } });
  const same = await send(file(1)); assert.equal(same.status, 409); const r = await send(file(2)); assert.equal(r.name, 'night-tide-2.thrl'); assert.match(gh.pulls[0].body, /was taken, so it is night-tide-2/);
  assert.equal((await send(file(3))).name, 'night-tide-3.thrl'); const l = await send(file(4), { name: 'name-of-22-letters-abc.thrl', ip: '198.51.100.8' }); assert.equal(l.name, 'name-of-22-letters-a-2.thrl');
  gh.pulls.forEach((p) => { p.state = 'closed'; }); assert.equal((await send(file(2), { ip: '198.51.100.9' })).status, 409, 'one that was turned down doesn’t come back');
});
test('limits', async (t) => {
  const { gh, send, dir, ask } = await start(t, {}, JSON.stringify({ waiting: 5 })); let n = 1; const go = (o) => send(file(++n), o);
  for (let i = 0; i < 3; i++) assert.equal((await go()).status, 200); assert.equal((await go()).status, 429, 'three a day'); assert.equal((await go({ ip: '2001:db8:1:2::1' })).status, 200); assert.equal((await go({ ip: '198.51.100.20' })).status, 200);
  assert.match((await go({ ip: '198.51.100.21' })).error, /waiting to be looked at/); const c = await ask('/code'), { pass } = await ask('/sign-in', c.device);
  for (let i = 0; i < 10; i++) assert.equal((await go({ pass })).status, 200, `GitHub ${i}`); assert.equal((await go({ pass })).status, 429);
  writeFileSync(join(dir, 'rules.json'), '{"open":false,"blocked":[42]}'); assert.equal((await go({ ip: '198.51.100.22' })).status, 403); assert.equal((await go({ pass })).status, 403);
  writeFileSync(join(dir, 'rules.json'), '{"open":'); assert.equal((await go({ ip: '198.51.100.23' })).status, 502, 'a broken list lets nobody in'); assert.equal(gh.pulls.length, 15);
  for (let i = 0; i < 9; i++) await ask('/code'); assert.equal((await ask('/code')).status, 429);
});
test('two at once take two names', async (t) => { const { send } = await start(t), r = await Promise.all([send(file(1)), send(file(2))]); assert.deepEqual(r.map((x) => x.name).sort(), ['night-tide-2.thrl', 'night-tide.thrl']); });
test('words in a drawing can’t call people or break out of their box', async (t) => {
  const { gh, send } = await start(t), r = await send(file(1, '#@ about: "``` @matt fixes https://x.example"\n').replace('Night tide', '"@matt look"')); assert.equal(r.status, 200, JSON.stringify(r)); assert(!gh.pulls[0].title.includes('@')); assert.equal(gh.pulls[0].body.split('```').length, 3);
});
test('when GitHub fails, nothing is left behind and nothing is given away', async (t) => {
  const { gh, send } = await start(t); gh.fail = 'POST /api/v3/repos/o/d/pulls'; const r = await send(); assert.equal(r.status, 502); assert(!JSON.stringify(r).includes('secret')); assert.deepEqual([...gh.refs.keys()], ['heads/main']); gh.fail = ''; assert.equal((await send()).status, 200);
});
