// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, svg, type PropertyValues } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { customElement, property } from 'lit/decorators.js';

/** How much of a move is done: the dish of <sand-wait>, with the ball going round once and the number in the middle.
 *  A step can have several moves, so a smaller number is the next move and not an error: the ring starts again there, it doesn't run backwards. */
@customElement('move-ring')
export class MoveRing extends LitElement {
  @property({ type: Number }) percent = 0;
  private round = 0;
  static override styles = css`
    :host { display: inline-block; width: 84px; aspect-ratio: 1; flex: none; } svg { display: block; width: 100%; height: 100%; }
    .done { fill: none; stroke: #7a5630; stroke-width: 7; stroke-linecap: round; } text { font: 700 21px system-ui, sans-serif; fill: #1b0a4a; text-anchor: middle; }
    @media (prefers-reduced-motion: no-preference) { .done { transition: stroke-dasharray .7s linear; } .ball { transition: transform .7s linear; } }`;
  override connectedCallback() { super.connectedCallback(); this.setAttribute('role', 'progressbar'); this.setAttribute('aria-label', 'This move'); this.setAttribute('aria-valuemin', '0'); this.setAttribute('aria-valuemax', '100'); }
  protected override willUpdate(was: PropertyValues<this>) {
    if (this.percent < (was.get('percent') ?? 0)) this.round++;
    this.setAttribute('aria-valuenow', String(this.percent));
  }
  override render() {
    const p = this.percent;
    return html`${keyed(this.round, svg`<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48" fill="#ecd9b8" stroke="#2a14d6" stroke-width="4"/>
      <circle class="done" cx="50" cy="50" r="36" pathLength="100" transform="rotate(-90 50 50)" style="stroke-dasharray: ${p} 200"/>
      <g class="ball" style="transform-origin: 50px 50px; transform: rotate(${p * 3.6}deg)"><circle cx="50" cy="14" r="6.5" fill="#1b0a4a"/></g>
      <text x="50" y="57.5">${p}%</text></svg>`)}`;
  }
}
declare global { interface HTMLElementTagNameMap { 'move-ring': MoveRing } }
