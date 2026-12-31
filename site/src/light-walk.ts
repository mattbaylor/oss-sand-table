// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import { angles, OASIS_MINI } from '@thrl/core/light';
import { toLinear, type RGB } from '@thrl/core/thrl';
import { read } from '@thrl/core/thrl1';
import type { SandView } from '@thrl/ui/sand-view';
import { base } from '@thrl/ui/style';
import { Track } from '@thrl/ui/track';
import '@thrl/ui/sand-view';

const DEG = angles(OASIS_MINI), WARM = toLinear('#ff7a10'), COOL = toLinear('#3a2cff');

/** A finished drawing, and a lamp to walk around it: the question the project started with. */
@customElement('light-walk')
export class LightWalk extends LitElement {
  /** where the warm light comes from, in degrees clockwise from the top */
  @state() private from = 300;
  @query('sand-view') private sand!: SandView;
  private track?: Track;
  static override styles = [base, css`:host { display: block; } sand-view { pointer-events: none; } .table { cursor: grab; touch-action: pan-y; } label { display: block; margin: 14px 0 0; font-weight: 700; } input { display: block; width: 100%; min-height: 44px; }`];

  override async firstUpdated() {
    try {
      const file = read(new Uint8Array(await (await fetch(`drawings/lace.${__EXT__}`)).arrayBuffer())); await this.sand.updateComplete;
      this.track = new Track(file.points); this.sand.setTrack(this.track); this.show();
    } catch (e) { console.error(e); }
  }
  protected override updated() { this.show(); }
  private show() {
    const t = this.track; if (!t) return;
    const leds = DEG.map((d): RGB => { const near = (at: number) => Math.exp(-((Math.abs((((d + at) % 360) + 540) % 360 - 180) / 48) ** 2)), a = near(this.from), b = near(this.from + 180) * 0.8; return [0, 1, 2].map((c) => WARM[c] * a + COOL[c] * b) as RGB; });
    this.sand.draw({ s: t.s[t.size - 1], bx: 9, by: 9, leds, angles: DEG, room: 0.05, marks: [], line: 0, joins: false });
  }
  private drag = (e: PointerEvent) => {
    if (e.type === 'pointerdown') (e.currentTarget as Element).setPointerCapture(e.pointerId); else if (!e.buttons) return;
    const b = (e.currentTarget as Element).getBoundingClientRect(); this.from = Math.round((Math.atan2(e.clientX - b.left - b.width / 2, b.top + b.height / 2 - e.clientY) * 180 / Math.PI + 360) % 360);
  };
  override render() {
    return html`<div class="table" @pointerdown=${this.drag} @pointermove=${this.drag}><sand-view></sand-view></div>
      <label>Walk the orange light around the table<input type="range" min="0" max="360" aria-valuetext="${this.from} degrees clockwise from the top" .value=${String(this.from)} @input=${(e: Event) => { this.from = (e.target as HTMLInputElement).valueAsNumber; }}></label>`;
  }
}
