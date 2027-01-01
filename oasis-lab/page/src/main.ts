// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { sun } from '@thrl/ui/theme';
import { base } from '@thrl/ui/style';
import { ask, call, form, tell } from './table';
import './drawings';
import './install';
import './now';
import type { Bench } from './setup';
import './settings';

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
  @state() private halt: '' | 'sent' | 'lost' = '';
  /** new firmware that is going on the table */
  @state() private file?: File;
  private timer = 0;

  static override styles = [base, form, sun, css`
    header { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 10px 18px; border-bottom: 1px solid var(--line); } header strong { flex: 1; font-size: 17px; }
    nav { display: flex; gap: 6px; } @media (max-width: 520px) { header { padding: 8px 10px; } nav { width: 100%; gap: 2px; } nav button, nav a { flex: auto; justify-content: center; padding: 6px 8px; } } nav button, nav a { background: none; border: 1px solid transparent; color: var(--dim); } nav button[aria-current=page] { background: var(--button); color: var(--text); border-color: var(--edge); box-shadow: inset 0 -3px var(--sand); } nav a:hover { color: var(--text); } nav a { display: inline-flex; align-items: center; padding: 6px 12px; text-decoration: none; }
    #running { position: sticky; top: 0; z-index: 5; height: 72px; display: flex; align-items: center; gap: 14px; padding: 0 18px; background: #a3122e; color: #fff; border-bottom: 2px solid #fff; } #running p { flex: 1; margin: 0; line-height: 1.25; } @media (max-width: 520px) { #running { padding: 0 10px; } #running span { display: none; } }
    #stop-setup { flex: none; display: flex; align-items: center; gap: 10px; min-height: 52px; padding: 6px 18px; background: #fff; color: #a3122e; border: 3px solid #1b0a4a; border-radius: 26px; font-size: 18px; font-weight: 800; } #stop-setup:hover { background: #ffe3e8; } #stop-setup svg { width: 28px; } #stop-setup:focus-visible { outline: 3px solid #fff; }
    #locked { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; padding: 14px 18px; background: var(--panel); border-bottom: 4px solid var(--bad); } #locked svg { width: 34px; flex: none; color: var(--bad); } #locked div { flex: 1; min-width: 220px; } #locked strong { font-size: 20px; } #locked p { margin: 2px 0 0; }
    main.card { max-width: 380px; margin: 8vh auto 0; padding: 0 18px; } h1 { font-size: 25px; margin: 0 0 8px; } .card button.main { width: 100%; }`];

  override connectedCallback() { super.connectedCallback(); window.addEventListener('signed-out', this.start); void this.start(); void this.look(); }
  override disconnectedCallback() { super.disconnectedCallback(); window.removeEventListener('signed-out', this.start); clearTimeout(this.timer); }
  private get inside() { return this.view === 'table' || this.view === 'drawings' || this.view === 'settings'; }
  /** While the arm is locked, every page says so first. */
  private look = async () => {
    clearTimeout(this.timer);
    if (this.inside && !this.file && !document.hidden) try {
      const s = await ask<{ locked: boolean; fault: string; state: string }>('/status', AbortSignal.timeout(6000)), b = s.locked || s.state === 'homing' ? await ask<Bench>('/bench', AbortSignal.timeout(6000)) : undefined;
      if (this.view !== 'settings') this.runs(!!b && b.busy && b.step > 0);      /* there the setup itself says so, and sooner */
      this.why = !b || !s.locked ? '' : s.fault ? `${s.fault[0]!.toUpperCase()}${s.fault.slice(1)}.` : b.ready ? 'If you locked it yourself, unlock it under Settings, Arm. Otherwise do its setup again.' : 'It unlocks when its setup is done. That shows the table where its middle is.';
      this.locked = s.locked;
    } catch { /* the page itself says when the table is out of reach */ }
    if (this.isConnected) this.timer = window.setTimeout(this.look, this.locked === undefined ? 500 : 3000);
  };
  private runs(on: boolean) { if (on === this.setup) return; this.setup = on; this.halt = ''; }
  /** Stop is what protects the arm. So one press is enough, it asks nothing, waits for nothing else, and tries again if the table doesn't hear it. */
  private async stop() {
    this.halt = 'sent';
    for (let i = 0; i < 4; i++) try { await call('POST', '/bench/stop', undefined, AbortSignal.timeout(2500)); return; } catch { /* again */ }
    if (this.setup) this.halt = 'lost';
  }
  private async toSetup() { this.view = 'settings'; await this.updateComplete; await this.renderRoot.querySelector('table-settings')?.setup(); }

  private start = async () => {
    try {
      const s = await ask<Session>('/session'); this.error = ''; this.code = !!s.code; this.first = s.access === 'must_set';
      const next: View = s.access === 'none' ? 'sign-in' : this.first ? 'password' : 'table'; if (next !== 'table' || (this.view !== 'settings' && this.view !== 'drawings')) this.view = next;
    } catch (e) { this.error = (e as Error).message; setTimeout(this.start, 3000); }
  };
  private async submit(e: Event, f: (d: Record<string, string>) => Promise<void>) {
    e.preventDefault(); const el = e.target as HTMLFormElement, b = el.querySelector('button')!; this.error = ''; b.disabled = true;
    try { await f(Object.fromEntries([...new FormData(el)].map(([k, v]) => [k, String(v)]))); el.reset(); } catch (x) { this.error = (x as Error).message; } b.disabled = false;
  }
  private signIn = (e: Event) => this.submit(e, async (d) => { await call('POST', '/login', { password: d.password }); await this.start(); });
  private choose = (e: Event) => this.submit(e, async (d) => { if (d.next !== d.again) throw new Error('The two passwords differ.'); await tell('/password', { password: d.next, old: d.old ?? '' }); this.view = 'wait'; await this.start(); });

  /** To another tab from a button that goes away with this one. */
  private go(v: View) { this.view = v; void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>('[aria-current=page]')?.focus()); }

  override render() {
    const inside = this.inside && !this.file, said = this.error ? html`<p class="bad" role="alert">${this.error}</p>` : nothing, tab = (v: View, label: string) => html`<button aria-current=${this.view === v ? 'page' : nothing} @click=${() => { if (v === 'settings' && this.setup) void this.toSetup(); else this.view = v; }}>${label}</button>`;
    return html`${inside && this.setup ? html`<section id="running" aria-label="The arm's setup is running"><p role="status">${this.halt === 'lost' ? html`<strong>The table didn't hear it.</strong> Press again, or unplug the table.` : this.halt ? 'Stopping…' : html`<strong>The arm's setup is running.</strong> <span>If anything looks wrong, stop it.</span>`}</p>
        <button id="stop-setup" @click=${this.stop}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 1h9L23 7.5v9L16.5 23h-9L1 16.5v-9z" fill="currentColor"/><path d="M8 8h8v8H8z" fill="#fff"/></svg>Stop the setup</button></section>` : nothing}<header class="sun"><strong>Sand table</strong>${inside ? html`<nav aria-label="Pages">${tab('table', 'Table')}${tab('drawings', 'Drawings')}${tab('settings', 'Settings')}<a href="/editor">Editor</a></nav>` : nothing}</header>
      ${this.file ? html`<new-version .file=${this.file} .locked=${this.view === 'sign-in'} @sign-in=${this.start} @closed=${() => { this.file = undefined; void this.look(); }}></new-version>` : nothing}
      ${inside && this.locked && !this.setup ? html`<section id="locked" aria-label="The arm is locked"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 11V8a5 5 0 0 1 10 0v3" fill="none" stroke="currentColor" stroke-width="2.4"/><rect x="4" y="11" width="16" height="11" rx="2" fill="currentColor"/></svg><div><strong>The arm is locked, so the table can't draw.</strong><p>${this.why}</p></div><button class="main" @click=${this.toSetup}>Set up the arm</button></section>` : nothing}<p class="heard" role="status">${inside && this.locked ? 'The arm is locked.' : ''}</p>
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
      ${inside && this.view === 'settings' ? html`<main style=${this.setup ? '--top: 76px' : ''}><table-settings @setup-runs=${(e: CustomEvent<boolean>) => { this.runs(e.detail); void this.look(); }} @install=${(e: CustomEvent<File>) => { this.file = e.detail; }} @password=${() => { this.error = ''; this.view = 'password'; }}></table-settings></main>` : nothing}`;
  }
}
