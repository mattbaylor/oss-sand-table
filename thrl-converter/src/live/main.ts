// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import { LISTED } from '../core/share';
import type { ThrlApp } from '../ui/app';
import { sun } from '../ui/theme';
import { base } from '../ui/style';
import '../ui/app';
import './live-view';

/** The editor, and next to it the table itself. Both stay as they are while the other is in view. */
@customElement('thrl-live')
export class ThrlLive extends LitElement {
  @state() private live = true;
  @query('thrl-app') private app!: ThrlApp;
  static override styles = [base, sun, css`nav { display: flex; align-items: center; gap: 6px; padding: 8px 18px; border-bottom: 1px solid var(--line); } nav a { color: var(--sand); padding: 8px 14px 8px 0; text-decoration: none; } nav a:hover { text-decoration: underline; } button[aria-pressed=true] { font-weight: 600; } [hidden] { display: none !important; }`];
  override render() {
    const home = location.pathname.startsWith('/editor');     // served by the table itself, whose own page is at /
    return html`<nav class="sun" aria-label="Pages">${home ? html`<a href="/">‹ Sand table</a>` : nothing}<button aria-pressed=${this.live} @click=${() => { this.live = true; }}>Live table</button><button aria-pressed=${!this.live} @click=${() => { this.live = false; }}>Editor</button></nav>
      <live-view ?hidden=${!this.live} .open=${() => this.app?.current} @edit=${(e: CustomEvent<{ name: string; bytes: Uint8Array }>) => { this.live = false; this.app.load(e.detail.name, e.detail.bytes); }}></live-view><thrl-app .tagsFrom=${LISTED} ?hidden=${this.live}></thrl-app>`;
  }
}
