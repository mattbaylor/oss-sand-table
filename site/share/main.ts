// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GitHub } from './github';
import { RULES, serve, Share, type Rules } from './service';

const need = (k: string) => { const v = process.env[k]; if (!v) { console.error(`${k} isn't set`); process.exit(2); } return v; };
const secret = (name: string) => readFileSync(join(need('CREDENTIALS_DIRECTORY'), name), 'utf8').trim();       // systemd puts them there, for this service only
/** Read anew for each drawing, so a change needs no restart. A file with a mistake in it stops sharing rather than opening it to everybody. */
const rules = (): Rules => { const f = process.env.RULES; if (!f) return RULES; try { return { ...RULES, ...JSON.parse(readFileSync(f, 'utf8')) }; } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return RULES; throw e; } };
const [owner, repo] = (process.env.REPOSITORY ?? 'mattbaylor/thrl-drawings').split('/');
const hub = new GitHub({ appId: need('APP_ID'), clientId: need('CLIENT_ID'), key: secret('app-key'), owner, repo, api: process.env.GITHUB_API });
const port = Number(process.env.PORT ?? 8090);
serve(new Share(hub, secret('pass-secret'), rules)).listen(port, '127.0.0.1', () => console.log(`listening on ${port}, for ${owner}/${repo}`));
