// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { base } from '@thrl/ui/style';
import './player';

interface Line { text: string; /** the places where this row is at work */ from?: number; to?: number }
const RATES = [[0.4, 'Slow table'], [1, 'Normal'], [2.5, 'Fast table']] as const;

/** A short .thrl file beside the table that draws it. The row at work is marked, at any speed. */
@customElement('file-demo')
export class FileDemo extends LitElement {
  @state() private lines: Line[] = [];
  @state() private place = 0;
  @state() private rate = 1;
  private points = 0;
  static override styles = [base, css`
    :host { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: clamp(24px, 4vw, 56px); align-items: center; } @media (max-width: 860px) { :host { grid-template-columns: minmax(0, 1fr); } sand-player { order: -1; width: min(100%, 340px); justify-self: center; } }
    figure { margin: 0; } figcaption { color: var(--dim); margin-bottom: 8px; }
    pre { margin: 0; padding: 14px 0; overflow-x: auto; background: var(--panel); border: 1px solid var(--line); border-radius: 10px; font: 14px/1.75 'Atkinson Hyperlegible Mono Variable', ui-monospace, monospace; }
    code { font: inherit; display: block; width: max-content; min-width: 100%; } span { display: block; padding: 0 16px; border-left: 4px solid transparent; } .on { background: var(--button); border-color: var(--sand); font-weight: 700; } .dim { color: var(--dim); }
    .rates { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; } .rates button { min-height: 44px; }`];

  private take(text: string) {
    const all = text.split('\n'), head = all.filter((l) => l.startsWith('#@')), track = all.filter((l) => l && !l.startsWith('#')); this.points = track.length; let kind = '';
    const last = this.points - 1;
    this.lines = [...head.filter((l) => !/^#@ (by|about|tags):/.test(l)).map((l): Line => {
      const h = /^#@ (light|ball)\[/.exec(l); if (h) kind = h[1]; if (!l.startsWith('#@   ')) return { text: l };
      const cells = l.slice(5).split(','), from = Number(cells[0]), over = Number(cells[kind === 'light' ? 4 : 2]); return { text: l, from, to: Math.min(last, from + Math.max(over, 40)) };
    }), ...track.slice(0, 3).map((text) => ({ text })), { text: `… and ${this.points - 3} more points` }];
  }
  override render() {
    return html`<figure><figcaption>The file, dawn.${__EXT__}. The marked rows are at work now, at point ${Math.floor(this.place)} of ${this.points || '…'}.</figcaption>
        <pre tabindex="0" aria-label="The text of dawn.${__EXT__}"><code>${this.lines.map((l) => html`<span class=${l.from !== undefined && this.place >= l.from && this.place < l.to! ? 'on' : l.from === undefined && !l.text.startsWith('#@ ') ? 'dim' : ''}>${l.text}</span>`)}</code></pre>
        <div class="rates" role="group" aria-label="How fast the table is">${RATES.map(([r, n]) => html`<button aria-pressed=${r === this.rate} @click=${() => { this.rate = r; }}>${n}</button>`)}</div></figure>
      <sand-player src="drawings/dawn.${__EXT__}" label="Dawn" seconds="32" .rate=${this.rate} @file=${(e: CustomEvent<string>) => this.take(e.detail)} @place=${(e: CustomEvent<number>) => { this.place = e.detail; }}></sand-player>`;
  }
}
