// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import type { Value } from '../core/light';
import { base } from './style';

/** Hue 0 to 360, saturation and value 0 to 1. */
export function toHsv(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), v = Math.max(r, g, b), d = v - Math.min(r, g, b);
  const h = !d ? 0 : v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, v ? d / v : 0, v];
}
export function fromHsv(h: number, s: number, v: number): string {
  const f = (n: number) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return `#${[f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** The values of the chosen LEDs. Sends `value` with what was changed; `done` is false while a control is still held. */
@customElement('light-panel')
export class LightPanel extends LitElement {
  @property({ attribute: false }) value!: Required<Value>;
  /** the chosen LEDs don't agree on these */
  @property({ type: Boolean }) mixedColor = false;
  @property({ type: Boolean }) mixedBright = false;
  @property({ attribute: false }) used: readonly string[] = [];
  /** grey has no hue, so the sliders remember the last one */
  @state() private hue = 30; @state() private sat = 0;
  static override styles = [base, css`
    :host { display: block; } .row { display: grid; grid-template-columns: 84px 1fr 72px; gap: 10px; align-items: center; min-height: 36px; } .row input[type=number], .row input[type=text] { width: 100%; padding: 4px 6px; }
    .pair { display: flex; gap: 8px; } .pair input[type=color] { flex: 1; } small { color: var(--dim); }
    .hue::-webkit-slider-runnable-track, .sat::-webkit-slider-runnable-track, .bri::-webkit-slider-runnable-track { height: 12px; border: 1px solid var(--edge); border-radius: 6px; background: var(--track); } .hue::-moz-range-track, .sat::-moz-range-track, .bri::-moz-range-track { height: 12px; border: 1px solid var(--edge); border-radius: 6px; background: var(--track); }
    .used button { border-color: var(--edge); } .hue, .sat, .bri { appearance: none; background: none; width: 100%; } input::-webkit-slider-thumb { appearance: none; width: 18px; height: 18px; margin-top: -4px; border-radius: 50%; background: #fff; border: 2px solid #17181a; } input::-moz-range-thumb { width: 15px; height: 15px; border-radius: 50%; background: #fff; border: 2px solid #17181a; }
    .used { display: flex; flex-wrap: wrap; gap: 5px; margin: 6px 0 2px 94px; } .used button { width: 26px; height: 26px; min-height: 0; padding: 0; border-radius: 6px; }`];
  private send(v: Value, done: boolean) { this.dispatchEvent(new CustomEvent('value', { detail: { v, done } })); }
  override willUpdate() { const [h, s] = toHsv(this.value.color); if (s > 0.004) this.hue = h; this.sat = s; }
  override render() {
    const { color, bright } = this.value, [, , v] = toHsv(color), num = (e: Event) => (e.target as HTMLInputElement).valueAsNumber, full = fromHsv(this.hue, 1, v || 1);
    const slide = (name: string, cls: string, max: number, now: number, track: string, to: (n: number) => Value) => html`<input type="range" class=${cls} aria-label=${name} min="0" max=${max} step=${max > 1 ? 0.5 : 0.002} style="--track:${track}" .value=${String(now)} @input=${(e: Event) => this.send(to(num(e)), false)} @change=${(e: Event) => this.send(to(num(e)), true)}>`;
    const box = (name: string, max: number, now: number, to: (n: number) => Value) => html`<input type="number" aria-label=${`${name} number`} min="0" max=${max} step="1" .value=${String(Math.round(now))} @change=${(e: Event) => { const n = num(e); if (Number.isFinite(n)) this.send(to(Math.min(max, Math.max(0, n))), true); }}>`;
    const setHue = (h: number): Value => { this.hue = h; return { color: fromHsv(h % 360, this.sat, v || 1) }; }, setSat = (s: number): Value => ({ color: fromHsv(this.hue, s, v || 1) });
    return html`
      <div class="row"><span>Brightness</span>${slide('Brightness', 'bri', 1, bright, `linear-gradient(90deg,#000,${color})`, (n) => ({ bright: n }))}${box('Brightness', 100, bright * 100, (n) => ({ bright: n / 100 }))}</div>
      <div class="row"><span>Hue</span>${slide('Hue', 'hue', 360, this.hue, 'linear-gradient(90deg,red,#ff0,#0f0,#0ff,#00f,#f0f,red)', setHue)}${box('Hue', 360, this.hue, setHue)}</div>
      <div class="row"><span>Saturation</span>${slide('Saturation', 'sat', 1, this.sat, `linear-gradient(90deg,#fff,${full})`, setSat)}${box('Saturation', 100, this.sat * 100, (n) => setSat(n / 100))}</div>
      <div class="row"><span>Color</span><span class="pair"><input type="color" aria-label="Color" .value=${color} @input=${(e: Event) => this.send({ color: (e.target as HTMLInputElement).value }, false)} @change=${(e: Event) => this.send({ color: (e.target as HTMLInputElement).value }, true)}></span>
        <input type="text" aria-label="Color code" maxlength="7" spellcheck="false" .value=${color} @change=${(e: Event) => { const i = e.target as HTMLInputElement, h = `#${i.value.trim().replace(/^#/, '').toLowerCase()}`; if (/^#[0-9a-f]{6}$/.test(h)) this.send({ color: h }, true); else i.value = color; }}></div>
      ${this.used.length ? html`<div class="used">${this.used.map((c) => html`<button style="background:${c}" title=${c} aria-label=${`Use ${c}`} @click=${() => this.send({ color: c }, true)}></button>`)}</div>` : nothing}
      ${this.mixedColor || this.mixedBright ? html`<small>These differ in ${[this.mixedBright ? 'brightness' : '', this.mixedColor ? 'color' : ''].filter(Boolean).join(' and ')}. The first one is shown. A change sets them all.</small>` : nothing}`;
  }
}
declare global { interface HTMLElementTagNameMap { 'light-panel': LightPanel } }
