// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, LitElement, svg, unsafeCSS } from 'lit';
import { customElement } from 'lit/decorators.js';

/** a round star of five points that ends where it starts, in a dish of 100 by 100 */
const PATH = `M${Array.from({ length: 150 }, (_, i) => { const t = (i / 150) * 2 * Math.PI; return [26 * Math.cos(2 * t) + 12 * Math.cos(3 * t), 26 * Math.sin(2 * t) - 12 * Math.sin(3 * t)].map((v) => (50 + v).toFixed(1)).join(' '); }).join('L')}Z`;
/** the groove behind the ball, longest and faintest first: the sand fills it again. Its far side catches the light */
const TAIL = [88, 66, 44, 22];

/** Something is being read: a small dish of sand in which a ball draws without end. It is 1.75em wide unless the page gives it a width.
 *  It is only a picture, so the page says in words beside it what it waits for. Who asked for less motion sees it still. */
@customElement('sand-wait')
export class SandWait extends LitElement {
  static override styles = css`
    :host { display: inline-block; width: 1.75em; aspect-ratio: 1; vertical-align: middle; flex: none; } svg { display: block; width: 100%; height: 100%; }
    path { fill: none; stroke-linecap: round; stroke-linejoin: round; } .tail { animation: draw 7s linear infinite; } .ball { offset-path: path('${unsafeCSS(PATH)}'); offset-rotate: 0deg; animation: roll 7s linear infinite; }
    @keyframes draw { to { stroke-dashoffset: calc((var(--n) - 100) * 1px); } } @keyframes roll { from { offset-distance: 0%; } to { offset-distance: 100%; } }
    @media (prefers-reduced-motion: reduce) { .tail, .ball { animation: none; } }`;
  override render() {
    return svg`<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48" fill="#ecd9b8" stroke="#2a14d6" stroke-width="4"/>
      ${[['#fffaf0', .5, 1.6], ['#7a5630', .3, 0]].map(([color, strength, off]) => TAIL.map((n) => svg`<path class="tail" d=${PATH} transform="translate(${off} ${off})" pathLength="100" stroke=${color} stroke-opacity=${strength} stroke-width="4" stroke-dasharray="${n} ${100 - n}" stroke-dashoffset=${n} style="--n:${n}"/>`))}
      <g class="ball"><circle r="6.5" fill="#1b0a4a"/><circle cx="-2" cy="-2.3" r="1.9" fill="#fff"/></g></svg>`;
  }
}
declare global { interface HTMLElementTagNameMap { 'sand-wait': SandWait } }
