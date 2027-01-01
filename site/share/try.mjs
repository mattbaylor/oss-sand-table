// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
// The service with a stand-in for GitHub, to try the page against: npm run share && node share/try.mjs [port]. Nothing leaves this computer. /pulls shows what was sent in; /approve types the code.
import { spawn } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeGitHub } from './fake-github.mjs';

const port = Number(process.argv[2] ?? 8090); let typed = false;
const gh = fakeGitHub({ approve: () => typed }), api = await gh.listen(), dir = mkdtempSync(join(tmpdir(), 'share-'));
writeFileSync(join(dir, 'app-key'), generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } }).privateKey); writeFileSync(join(dir, 'pass-secret'), 'x'.repeat(40));
const p = spawn(process.execPath, [new URL('../dist-share/share.mjs', import.meta.url).pathname], { stdio: 'inherit', env: { PATH: process.env.PATH, CREDENTIALS_DIRECTORY: dir, APP_ID: '1', CLIENT_ID: 'x', REPOSITORY: 'o/d', GITHUB_API: api, PORT: String(port) } });
createServer((q, r) => { if (q.url === '/approve') typed = true; if (q.url === '/forget') typed = false; r.end(JSON.stringify({ pulls: gh.s.pulls.map(({ title, body }) => ({ title, body })), commits: gh.s.commits.map(({ path, text, author }) => ({ path, text, author })) })); }).listen(port + 1, '127.0.0.1');
const end = () => { p.kill(); rmSync(dir, { recursive: true, force: true }); process.exit(); }; process.on('SIGINT', end); process.on('SIGTERM', end);
