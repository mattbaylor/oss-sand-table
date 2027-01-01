// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { base } from './style';
import { sun } from './theme';

export type Tab = 'table' | 'drawings' | 'editor' | 'settings';
const AT: Record<Tab, string> = { table: '/', drawings: '/#drawings', editor: '/editor', settings: '/#settings' };

/** The bar at the top of every page that the table serves, the editor included. Its tabs are links. Before one is followed the bar sends `go` with the tab;
 *  a page that shows it itself, or has to ask first, calls preventDefault(). Without `here` it is only the name, for signing in. */
@customElement('table-bar')
export class TableBar extends LitElement {
  @property() here: Tab | '' = '';
  static override styles = [base, sun, css`
    :host { display: block; } header { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 10px 18px; border-bottom: 1px solid var(--line); } strong { flex: 1; font-size: 17px; } nav { display: flex; gap: 6px; }
    a { display: inline-flex; align-items: center; justify-content: center; min-height: 42px; padding: 6px 12px; border: 1px solid transparent; border-radius: 7px; color: var(--dim); text-decoration: none; } a:hover { color: var(--text); background: var(--hover); } a:focus-visible { outline-color: var(--text); }
    a[aria-current=page] { background: var(--button); color: var(--text); border-color: var(--edge); box-shadow: inset 0 -3px #2a14d6; } .gear { margin-left: 10px; min-width: 46px; } svg { width: 24px; height: 24px; }
    @media (prefers-color-scheme: dark) { a[aria-current=page] { box-shadow: inset 0 -3px #ffc61a; } }
    @media (max-width: 520px) { header { padding: 8px 10px; } header.in strong { flex-basis: 100%; line-height: 42px; } nav { width: 100%; gap: 2px; } a { flex: 1; } .gear { position: absolute; right: 10px; top: 8px; } }`];
  override focus() { this.renderRoot.querySelector<HTMLElement>('[aria-current=page]')?.focus(); }
  private to(e: MouseEvent, tab: Tab) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;                 // into a new tab or window: the browser's own affair
    if (!this.dispatchEvent(new CustomEvent('go', { detail: tab, cancelable: true }))) e.preventDefault();
  }
  override render() {
    const tab = (t: Tab, label: unknown, name?: string) => html`<a href=${AT[t]} class=${name ? 'gear' : nothing} aria-label=${name ?? nothing} title=${name ?? nothing} aria-current=${this.here === t ? 'page' : nothing} @click=${(e: MouseEvent) => this.to(e, t)}>${label}</a>`;
    return html`<header class="sun ${this.here ? 'in' : ''}"><strong>Sand table</strong>${this.here ? html`<nav aria-label="Pages">${tab('table', 'Table')}${tab('drawings', 'Drawings')}${tab('editor', 'Editor')}${tab('settings', html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M10.3 1.3h3.4l.5 2.7 1.9.8 2.3-1.6 2.4 2.4-1.6 2.3.8 1.9 2.7.5v3.4l-2.7.5-.8 1.9 1.6 2.3-2.4 2.4-2.3-1.6-1.9.8-.5 2.7h-3.4l-.5-2.7-1.9-.8-2.3 1.6-2.4-2.4 1.6-2.3-.8-1.9-2.7-.5v-3.4l2.7-.5.8-1.9-1.6-2.3 2.4-2.4 2.3 1.6 1.9-.8z"/></svg>`, 'Settings')}</nav>` : nothing}</header>`;
  }
}
declare global { interface HTMLElementTagNameMap { 'table-bar': TableBar } }
