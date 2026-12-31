// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { base } from '@thrl/ui/style';
import './player';

const DRAWINGS = [['comet-wipe', 'Comet wipe'], ['tide', 'Tide'], ['lace', 'Lace'], ['orbits', 'Orbits'], ['dunes', 'Dunes']] as const;

/** The table at the top of the page, and the drawings it can draw. */
@customElement('drawing-shelf')
export class DrawingShelf extends LitElement {
  @state() private which = 0;
  static override styles = [base, css`:host { display: block; } div { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; } button { flex: 1; min-height: 44px; }`];
  override render() {
    const [file, name] = DRAWINGS[this.which];
    return html`<sand-player src="drawings/${file}.${__EXT__}" label=${name} from="0.3" seconds="90"></sand-player>
      <div role="group" aria-label="Choose a drawing">${DRAWINGS.map(([, n], i) => html`<button aria-pressed=${i === this.which} @click=${() => { this.which = i; }}>${n}</button>`)}</div>`;
  }
}
