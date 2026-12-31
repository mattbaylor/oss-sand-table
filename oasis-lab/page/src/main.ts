// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { sun } from '@thrl/ui/theme';
import { base } from '@thrl/ui/style';
import { ask, call, form, tell } from './table';
import './drawings';
import './now';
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

  static override styles = [base, form, sun, css`
    header { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 10px 18px; border-bottom: 1px solid var(--line); } header strong { flex: 1; font-size: 17px; }
    nav { display: flex; gap: 6px; } @media (max-width: 520px) { header { padding: 8px 10px; } nav { width: 100%; gap: 2px; } nav button, nav a { flex: auto; justify-content: center; padding: 6px 8px; } } nav button, nav a { background: none; border: 1px solid transparent; color: var(--dim); } nav button[aria-current=page] { background: var(--button); color: var(--text); border-color: var(--edge); box-shadow: inset 0 -3px var(--sand); } nav a:hover { color: var(--text); } nav a { display: inline-flex; align-items: center; padding: 6px 12px; text-decoration: none; }
    main.card { max-width: 380px; margin: 8vh auto 0; padding: 0 18px; } h1 { font-size: 25px; margin: 0 0 8px; } .card button.main { width: 100%; }`];

  override connectedCallback() { super.connectedCallback(); window.addEventListener('signed-out', this.start); void this.start(); }
  override disconnectedCallback() { super.disconnectedCallback(); window.removeEventListener('signed-out', this.start); }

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
    const inside = this.view === 'table' || this.view === 'drawings' || this.view === 'settings', said = this.error ? html`<p class="bad" role="alert">${this.error}</p>` : nothing, tab = (v: View, label: string) => html`<button aria-current=${this.view === v ? 'page' : nothing} @click=${() => { this.view = v; }}>${label}</button>`;
    return html`<header class="sun"><strong>Sand table</strong>${inside ? html`<nav aria-label="Pages">${tab('table', 'Table')}${tab('drawings', 'Drawings')}${tab('settings', 'Settings')}<a href="/editor">Editor</a></nav>` : nothing}</header>
      ${this.view === 'wait' ? html`<main class="card">${said}</main>` : nothing}
      ${this.view === 'sign-in' ? html`<main class="card"><h1>Sign in</h1>${this.code ? html`<p>The ring is blinking a code. After the white dot runs round, count the blinks of each color. Four blue, three green, nine red is 4blue3green9red.</p>` : nothing}
        <form @submit=${this.signIn}><label for="pw">${this.code ? 'Code from the ring' : 'Password'}</label><input id="pw" name="password" type=${this.code ? 'text' : 'password'} autocomplete="current-password" required maxlength="64" autocapitalize="none" autocorrect="off" spellcheck="false"><button class="main">Sign in</button></form>${said}
        <p class="dim">Lost the password? Hold the table's button for 10 seconds, until the ring turns white, then let go. The ring then blinks a code.</p></main>` : nothing}
      ${this.view === 'password' ? html`<main class="card"><h1>${this.first ? 'Choose your password' : 'Change the password'}</h1><form @submit=${this.choose}>
        ${this.first ? nothing : html`<label for="old">Current password</label><input id="old" name="old" type="password" autocomplete="current-password" maxlength="64" required>`}
        <label for="next">New password, 8 characters or more</label><input id="next" name="next" type="password" autocomplete="new-password" minlength="8" maxlength="64" required><label for="again">The same again</label><input id="again" name="again" type="password" autocomplete="new-password" maxlength="64" required>
        <button class="main">Save password</button></form>${said}${this.first ? nothing : html`<button class="plain" @click=${() => { this.view = 'settings'; }}>Cancel</button>`}</main>` : nothing}
      ${this.view === 'table' ? html`<main><table-now @drawings=${() => this.go('drawings')}></table-now></main>` : nothing}
      ${this.view === 'drawings' ? html`<main><table-drawings @drawn=${() => this.go('table')}></table-drawings></main>` : nothing}
      ${this.view === 'settings' ? html`<main><table-settings @password=${() => { this.error = ''; this.view = 'password'; }}></table-settings></main>` : nothing}`;
  }
}
