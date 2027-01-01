// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { createAppAuth } from '@octokit/auth-app';
import { Octokit } from '@octokit/core';
import { createDeviceCode, exchangeDeviceCode } from '@octokit/oauth-methods';

export interface Person { id: number; login: string }
export interface Waiting { url: string; number: number; branch: string }
export interface Settings { /** the bot, a GitHub App that may write contents and pull requests in one repository */ appId: string; key: string; /** the sign-in, an OAuth app that asks for nothing */ clientId: string; owner: string; repo: string; /** for tests */ api?: string }
const said = (e: unknown) => (e as { response?: { data?: { error?: string } } }).response?.data?.error;
const code = (e: unknown) => (e as { status?: number }).status;

/** All that this service does on GitHub. */
export class GitHub {
  private bot?: Octokit;
  private readonly plain: Octokit;
  private readonly repo: { owner: string; repo: string };
  constructor(private readonly s: Settings) { this.plain = new Octokit({ baseUrl: s.api, userAgent: 'thrl-share', request: { timeout: 15000 } }); this.repo = { owner: s.owner, repo: s.repo }; }

  /** A code for the person to type on GitHub. No scopes: whoever holds what comes of it can read only what is public anyway. */
  async askCode() {
    const { data } = await createDeviceCode({ clientType: 'oauth-app', clientId: this.s.clientId, scopes: [], request: this.plain.request });
    return { device: data.device_code, code: data.user_code, url: data.verification_uri, wait: data.interval, seconds: data.expires_in };
  }
  /** Who typed it. GitHub's token is used once, for the name, and dropped here. */
  async who(device: string): Promise<Person | 'wait' | 'slower' | 'no'> {
    let token: string;
    try { token = (await exchangeDeviceCode({ clientType: 'oauth-app', clientId: this.s.clientId, code: device, request: this.plain.request })).authentication.token; } catch (e) {
      const why = said(e); if (why === 'authorization_pending') return 'wait'; if (why === 'slow_down') return 'slower'; if (why) return 'no'; throw e;
    }
    const { data } = await this.plain.request('GET /user', { headers: { authorization: `token ${token}` } });
    return { id: Number(data.id), login: data.login };
  }

  private async us(): Promise<Octokit> {
    if (this.bot) return this.bot;
    const auth = { appId: this.s.appId, privateKey: this.s.key }, make = (more: object) => new Octokit({ baseUrl: this.s.api, userAgent: 'thrl-share', request: { timeout: 15000 }, authStrategy: createAppAuth, auth: { ...auth, ...more } });
    const { data } = await make({}).request('GET /repos/{owner}/{repo}/installation', this.repo);
    return (this.bot = make({ installationId: data.id }));
  }
  /** What is published: each file's name and git's hash of it. */
  async published(): Promise<Map<string, string>> {
    const { data } = await (await this.us()).request('GET /repos/{owner}/{repo}/git/trees/{tree_sha}', { ...this.repo, tree_sha: 'main:drawings' });
    return new Map(data.tree.filter((f) => f.type === 'blob').map((f) => [f.path, f.sha]));
  }
  /** What this service sent in that nobody has decided about yet. */
  async waiting(): Promise<Waiting[]> {
    const all: Waiting[] = [], us = await this.us();
    for (let page = 1; page < 6; page++) {
      const { data } = await us.request('GET /repos/{owner}/{repo}/pulls', { ...this.repo, state: 'open', per_page: 100, page });
      all.push(...data.filter((p) => p.head.ref.startsWith('share/') && p.head.repo?.full_name === p.base.repo.full_name).map((p) => ({ url: p.html_url, number: p.number, branch: p.head.ref }))); if (data.length < 100) break;
    }
    return all;
  }
  /** One drawing on a branch of its own, and the pull request for it. If a step fails, the branch goes again. */
  async propose(o: { branch: string; path: string; bytes: Uint8Array; message: string; title: string; body: string; from?: Person }): Promise<Waiting> {
    const us = await this.us(), { data: main } = await us.request('GET /repos/{owner}/{repo}/git/ref/{ref}', { ...this.repo, ref: 'heads/main' }), ref = `heads/${o.branch}`;
    try { await us.request('POST /repos/{owner}/{repo}/git/refs', { ...this.repo, ref: `refs/${ref}`, sha: main.object.sha }); } catch (e) { if (code(e) === 422) throw new Already(); throw e; }
    try {
      // GitHub's own no-reply address ties the change to the account, and gives nobody's real address away
      await us.request('PUT /repos/{owner}/{repo}/contents/{path}', { ...this.repo, path: o.path, branch: o.branch, message: o.message, content: Buffer.from(o.bytes).toString('base64'), ...(o.from && { author: { name: o.from.login, email: `${o.from.id}+${o.from.login}@users.noreply.github.com` } }) });
      const { data } = await us.request('POST /repos/{owner}/{repo}/pulls', { ...this.repo, head: o.branch, base: 'main', title: o.title, body: o.body });
      return { url: data.html_url, number: data.number, branch: o.branch };
    } catch (e) { await us.request('DELETE /repos/{owner}/{repo}/git/refs/{ref}', { ...this.repo, ref }).catch(() => undefined); throw e; }
  }
}
/** The same drawing was sent in before, and its branch is still there. */
export class Already extends Error {}
