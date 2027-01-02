// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import '@thrl/ui/stop-bar';
import '@thrl/ui/table-bar';
import type { Tab } from '@thrl/ui/table-bar';
import { base } from '@thrl/ui/style';
import { ask, call, form, tell } from './table';
import './drawings';
import type { Firmware } from './install';
import './install';
import './now';
import type { Bench } from './setup';
import './settings';
import { type Build, daily, later, newer, state as known } from './updates';

interface Session { access: 'none' | 'must_set' | 'full' | string; code?: boolean }
type View = 'wait' | 'sign-in' | 'password' | 'table' | 'drawings' | 'settings';

/** Who may see what: sign in, choose a password, then the table and its settings. */
@customElement('sand-table')
export class SandTable extends LitElement {
  @state() private view: View = 'wait';
  @state() private code = false;
  /** the first password, which needs no old one */
  @state() private first = false;
  @state() private error = '';
  /** the arm may not move. Undefined until the table has said */
  @state() private locked?: boolean;
  @state() private why = '';
  /** the arm's setup is running */
  @state() private setup = false;
  /** new firmware that is going on the table */
  @state() private file?: Firmware;
  /** a release that is newer than what the table runs, until its owner says "Not now" */
  @state() private news?: { version: string; runs: string };
  private timer = 0;

  static override styles = [base, form, css`
    #locked { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; padding: 14px 18px; background: var(--panel); border-bottom: 4px solid var(--bad); } #locked svg { width: 34px; flex: none; color: var(--bad); } #locked div { flex: 1; min-width: 220px; } #locked strong { font-size: 20px; } #locked p { margin: 2px 0 0; }
    #news { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; padding: 12px 18px; background: var(--panel); border-bottom: 4px solid var(--sand); } #news svg { width: 34px; flex: none; color: var(--sand); } #news div { flex: 1; min-width: 220px; } #news strong { font-size: 18px; } #news p { margin: 2px 0 0; } #news span { display: flex; gap: 8px; }
    main.card { max-width: 380px; margin: 8vh auto 0; padding: 0 18px; } h1 { font-size: 25px; margin: 0 0 8px; } .card button.main { width: 100%; }`];

  override connectedCallback() { super.connectedCallback(); window.addEventListener('signed-out', this.start); void this.start(); void this.look(); }
  override disconnectedCallback() { super.disconnectedCallback(); window.removeEventListener('signed-out', this.start); clearTimeout(this.timer); }
  private get inside() { return this.view === 'table' || this.view === 'drawings' || this.view === 'settings'; }
  /** While the arm is locked, every page says so first. */
  private look = async () => {
    clearTimeout(this.timer);
    if (this.inside && !this.file && !document.hidden) try {
      const s = await ask<{ locked: boolean; fault: string; state: string; version?: string; build?: Build }>('/status', AbortSignal.timeout(6000)), b = s.locked || s.state === 'homing' ? await ask<Bench>('/bench', AbortSignal.timeout(6000)) : undefined;
      if (this.view !== 'settings') this.runs(!!b && b.busy && b.step > 0);      /* there the setup itself says so, and sooner */
      this.why = !b || !s.locked ? '' : s.fault ? `${s.fault[0]!.toUpperCase()}${s.fault.slice(1)}.` : b.ready ? 'If you locked it yourself, unlock it under Settings, Arm. Otherwise do its setup again.' : 'It unlocks when its setup is done. That shows the table where its middle is.';
      this.locked = s.locked; this.compare(s.version, s.build);
    } catch { /* the page itself says when the table is out of reach */ }
    if (this.isConnected) this.timer = window.setTimeout(this.look, this.locked === undefined ? 500 : 3000);
  };
  /** Is there a newer release? An emulated table gets its versions another way. */
  private compare(runs?: string, build?: Build) {
    if (build === 'emulator') return;
    void daily(); const { on, newest, later: no } = known();      // a fresh answer shows with the next look, three seconds on
    this.news = on && newest && newest.version !== no && newer(newest.version, runs) ? { version: newest.version, runs: runs! } : undefined;
  }
  private async toVersion() { this.to('settings'); await this.updateComplete; await this.renderRoot.querySelector('table-settings')?.version(); }
  private notNow() { later(this.news!.version); this.news = undefined; void this.updateComplete.then(() => this.renderRoot.querySelector('table-bar')?.focus()); }
  private runs(on: boolean) { this.setup = on; }
  private async toSetup() { this.to('settings'); await this.updateComplete; await this.renderRoot.querySelector('table-settings')?.setup(); }

  private start = async () => {
    try {
      const s = await ask<Session>('/session'); this.error = ''; this.code = !!s.code; this.first = s.access === 'must_set';
      const next: View = s.access === 'none' ? 'sign-in' : this.first ? 'password' : location.hash === '#drawings' ? 'drawings' : location.hash === '#settings' ? 'settings' : 'table'; if (next === 'sign-in' || next === 'password' || !this.inside) this.view = next;
    } catch (e) { this.error = (e as Error).message; setTimeout(this.start, 3000); }
  };
  private async submit(e: Event, f: (d: Record<string, string>) => Promise<void>) {
    e.preventDefault(); const el = e.target as HTMLFormElement, b = el.querySelector('button')!; this.error = ''; b.disabled = true;
    try { await f(Object.fromEntries([...new FormData(el)].map(([k, v]) => [k, String(v)]))); el.reset(); } catch (x) { this.error = (x as Error).message; } b.disabled = false;
  }
  private signIn = (e: Event) => this.submit(e, async (d) => { await call('POST', '/login', { password: d.password }); await this.start(); });
  private choose = (e: Event) => this.submit(e, async (d) => { if (d.next !== d.again) throw new Error('The two passwords differ.'); await tell('/password', { password: d.next, old: d.old ?? '' }); this.view = 'wait'; await this.start(); });

  /** The address says which tab it is, so that the editor can send people to one, and a reload stays on it. */
  private to(v: View) { this.view = v; history.replaceState(null, '', v === 'table' ? '/' : `/#${v}`); }
  private tab = (e: CustomEvent<Tab>) => { const v = e.detail; if (v === 'editor') return; e.preventDefault(); this.to(v); if (v === 'settings' && this.setup) void this.toSetup(); };
  /** To another tab from a button that goes away with this one. */
  private go(v: View) { this.to(v); void this.updateComplete.then(() => this.renderRoot.querySelector('table-bar')?.updateComplete).then(() => this.renderRoot.querySelector('table-bar')?.focus()); }

  override render() {
    const inside = this.inside && !this.file, news = inside && this.view !== 'settings' && !this.locked && !this.setup ? this.news : undefined, said = this.error ? html`<p class="bad" role="alert">${this.error}</p>` : nothing;
    return html`<stop-bar .on=${inside && this.setup}></stop-bar><table-bar here=${inside ? this.view as Tab : ''} @go=${this.tab}></table-bar>
      ${this.file ? html`<new-version .file=${this.file} .locked=${this.view === 'sign-in'} @sign-in=${this.start} @closed=${() => { this.file = undefined; void this.look(); }}></new-version>` : nothing}
      ${inside && this.locked && !this.setup ? html`<section id="locked" aria-label="The arm is locked"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 11V8a5 5 0 0 1 10 0v3" fill="none" stroke="currentColor" stroke-width="2.4"/><rect x="4" y="11" width="16" height="11" rx="2" fill="currentColor"/></svg><div><strong>The arm is locked, so the table can't draw.</strong><p>${this.why}</p></div><button class="main" @click=${this.toSetup}>Set up the arm</button></section>` : nothing}<p class="heard" role="status">${inside && this.locked ? 'The arm is locked.' : ''}</p>
      ${news ? html`<section id="news" aria-label="A new version is out"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M6.5 10l5.5 5.5L17.5 10M4 20.5h16"/></svg><div><strong>Version ${news.version} is out.</strong><p>Your table runs ${news.runs}.</p></div><span><button class="main" @click=${this.toVersion}>See what to do</button><button @click=${this.notNow}>Not now</button></span></section>` : nothing}<p class="heard" role="status">${news ? `Version ${news.version} is out. Your table runs ${news.runs}.` : ''}</p>
      ${this.view === 'wait' ? html`<main class="card">${said}</main>` : nothing}
      ${this.view === 'sign-in' ? html`<main class="card"><h1>Sign in</h1>${this.code ? html`<p>The ring is blinking a code. After the white dot runs round, count the blinks of each color. Four blue, three green, nine red is 4blue3green9red.</p>` : nothing}
        <form @submit=${this.signIn}><label for="pw">${this.code ? 'Code from the ring' : 'Password'}</label><input id="pw" name="password" type=${this.code ? 'text' : 'password'} autocomplete="current-password" required maxlength="64" autocapitalize="none" autocorrect="off" spellcheck="false"><button class="main">Sign in</button></form>${said}
        <p class="dim">Lost the password? Hold the table's button for 10 seconds, until the ring turns white, then let go. The ring then blinks a code.</p></main>` : nothing}
      ${this.view === 'password' ? html`<main class="card"><h1>${this.first ? 'Choose your password' : 'Change the password'}</h1><form @submit=${this.choose}>
        ${this.first ? nothing : html`<label for="old">Current password</label><input id="old" name="old" type="password" autocomplete="current-password" maxlength="64" required>`}
        <label for="next">New password, 8 characters or more</label><input id="next" name="next" type="password" autocomplete="new-password" minlength="8" maxlength="64" required><label for="again">The same again</label><input id="again" name="again" type="password" autocomplete="new-password" maxlength="64" required>
        <button class="main">Save password</button></form>${said}${this.first ? nothing : html`<button class="plain" @click=${() => { this.view = 'settings'; }}>Cancel</button>`}</main>` : nothing}
      ${inside && this.view === 'table' ? html`<main><table-now .locked=${this.locked} @drawings=${() => this.go('drawings')}></table-now></main>` : nothing}
      ${inside && this.view === 'drawings' ? html`<main><table-drawings @drawn=${() => this.go('table')}></table-drawings></main>` : nothing}
      ${inside && this.view === 'settings' ? html`<main style=${this.setup ? '--top: 76px' : ''}><table-settings @setup-runs=${(e: CustomEvent<boolean>) => { this.runs(e.detail); void this.look(); }} @install=${(e: CustomEvent<Firmware>) => { this.file = e.detail; }} @password=${() => { this.error = ''; this.view = 'password'; }}></table-settings></main>` : nothing}`;
  }
}
