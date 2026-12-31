// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { angles, lightAt, ringOf, Ruler, type Light } from '@thrl/core/light';
import { read, toLight, type Drawing1 } from '@thrl/core/thrl1';
import { step } from '@thrl/core/thrl';
import { paced, Timeline } from '@thrl/core/timeline';
import type { SandView } from '@thrl/ui/sand-view';
import { base } from '@thrl/ui/style';
import { Track } from '@thrl/ui/track';
import '@thrl/ui/sand-view';

interface Loaded { file: Drawing1; light: Light; line: Timeline; ruler: Ruler; deg: number[]; text: string }
const still = matchMedia('(prefers-reduced-motion: reduce)');

/** A drawing on a table: the same sand and the same light the editor shows, played from a .thrl file. */
@customElement('sand-player')
export class SandPlayer extends LitElement {
  @property() src = '';
  @property() label = '';
  /** how long the drawing takes here, in seconds */
  @property({ type: Number }) seconds = 75;
  /** how far along it is when it first shows, from 0 to 1 */
  @property({ type: Number }) from = 0;
  /** a table that is faster or slower */
  @property({ type: Number }) rate = 1;
  @state() private on = false;
  @state() private failed = false;
  @state() private t = 0;
  @state() private now?: Loaded;
  @query('sand-view') private sand!: SandView;
  private seen = false; private frame = 0; private last = 0; private glowed = 0; private turn = 0; private eye?: IntersectionObserver;

  static override styles = [base, css`
    :host { display: block; } .table { position: relative; } sand-view { pointer-events: none; }
    .table::before { content: ''; position: absolute; inset: -14%; border-radius: 50%; background: radial-gradient(closest-side, var(--glow, transparent) 66%, transparent); opacity: .55; pointer-events: none; }
    .bar { position: relative; display: flex; gap: 14px; align-items: center; margin-top: 14px; } .bar button { min-width: 92px; min-height: 44px; } input { flex: 1; min-height: 44px; }
    p { text-align: center; }`];

  override connectedCallback() {
    super.connectedCallback(); still.addEventListener('change', this.calm);
    this.eye = new IntersectionObserver(([e]) => { this.seen = e.isIntersecting; this.wake(); }); this.eye.observe(this);
  }
  override disconnectedCallback() { super.disconnectedCallback(); still.removeEventListener('change', this.calm); this.eye?.disconnect(); cancelAnimationFrame(this.frame); this.frame = 0; this.turn++; }
  protected override updated(was: Map<PropertyKey, unknown>) { if (was.has('src') && this.src) void this.load(); }
  private calm = () => { if (still.matches) this.on = false; };

  private async load() {
    const mine = ++this.turn; this.failed = false;
    try {
      const r = await fetch(this.src); if (!r.ok) throw new Error(`${r.status}`);
      const data = new Uint8Array(await r.arrayBuffer()), file = read(data); if (mine !== this.turn) return;
      const n = file.points.length, length = file.points.reduce((s, p, i) => (i ? s + step(file.points[i - 1], p) : 0), 0), cues = paced(file.ball, n, (p) => p);
      const line = new Timeline(file.points, cues, length / this.seconds), leds = file.leds ?? 43;
      this.now = { file, light: toLight(file.rows, leds, n), line, ruler: new Ruler(file.points, undefined, (q) => line.reach(q) * 1000), deg: angles(ringOf(leds)), text: new TextDecoder().decode(data) };
      await this.sand.updateComplete; if (mine !== this.turn) return;
      this.sand.setTrack(new Track(file.points)); this.t = line.end * (still.matches ? 1 : this.from); this.on = !still.matches; this.glowed = 0;
      this.dispatchEvent(new CustomEvent('file', { detail: this.now.text })); this.show(); this.wake();
    } catch (e) { if (mine === this.turn) { console.error(e); this.failed = true; } }
  }
  private wake() { if (this.on && this.seen && this.now && !this.frame) { this.last = performance.now(); this.frame = requestAnimationFrame(this.tick); } }
  private tick = (at: number) => {
    this.frame = 0; if (!this.on || !this.seen || !this.now) return;
    this.t = Math.min(this.now.line.end, this.t + Math.min(0.1, Math.max(0, at - this.last) / 1000) * this.rate); this.last = at;
    if (this.t >= this.now.line.end) this.on = false;
    this.show(); if (this.on) this.frame = requestAnimationFrame(this.tick);
  };
  private show() {
    const { line, light, ruler, deg } = this.now!, b = line.ball(this.t), place = line.placeAt(this.t), leds = light.map((f) => lightAt(f, place, ruler, this.t * 1000));
    this.sand.draw({ s: b.s, bx: b.rho * Math.cos(b.theta), by: b.rho * Math.sin(b.theta), leds, angles: deg, room: 0.07, marks: [], line: 0, joins: false });
    const now = performance.now();
    if (!this.on || now - this.glowed > 200) { // the light the ring throws on what is around it
      this.glowed = now; const sum = [0, 1, 2].map((c) => leds.reduce((s, l) => s + l[c], 0) / leds.length), top = Math.max(...sum, 1e-6), much = Math.min(1, top * 2.2);
      this.style.setProperty('--glow', `rgb(${sum.map((v) => Math.round(255 * (v / top) ** (1 / 2.2))).join(' ')} / ${much.toFixed(2)})`);
    }
    this.dispatchEvent(new CustomEvent('place', { detail: place }));
  }
  private toggle = () => { if (!this.on && this.now && this.t >= this.now.line.end) this.t = 0; this.on = !this.on; this.wake(); };
  private seek = (e: Event) => { this.t = (e.target as HTMLInputElement).valueAsNumber * this.now!.line.end; this.show(); };

  override render() {
    const end = this.now?.line.end ?? 1, share = this.t / end, name = this.label || this.now?.file.info.title || 'the drawing';
    return html`<div class="table"><sand-view></sand-view></div>
      ${this.failed ? html`<p role="alert">The drawing couldn't be loaded. Reload the page to try again.</p>` : nothing}
      <div class="bar"><button ?disabled=${!this.now} @click=${this.toggle}>${this.on ? 'Pause' : share >= 1 ? 'Draw again' : 'Draw'}<span class="heard"> ${name}</span></button>
        <input type="range" min="0" max="1" step="0.001" aria-label="How far ${name} is drawn" aria-valuetext="${Math.round(share * 100)}% drawn" ?disabled=${!this.now} .value=${String(share)} @input=${this.seek}></div>`;
  }
}
declare global { interface HTMLElementTagNameMap { 'sand-player': SandPlayer } }
