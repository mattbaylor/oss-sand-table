// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, type PropertyValues } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { count, lightAt, type Frame, type Light, type Picked, picks, type Ruler } from '../core/light';

const GUTTER = 40, TOP = 24, ROW = 5.4;
type Hit = { led: number; frame?: Frame };

/** Every LED's light along the line, one row each, with its keyframes. Left to right is distance along the track. */
@customElement('light-timeline')
export class LightTimeline extends LitElement {
  @property({ attribute: false }) light!: Light;
  @property({ attribute: false }) ruler!: Ruler;
  @property({ type: Number }) place = 0;
  @property({ attribute: false }) leds: ReadonlySet<number> = new Set();
  @property({ attribute: false }) picked: Picked = new Map();
  /** show only the chosen LEDs */
  @property({ type: Boolean }) only = false;
  /** places where the ball changes speed or rests */
  @property({ attribute: false }) stops: readonly number[] = [];
  @state() private from = 0; @state() private to = 1; @state() private top = 0;
  @state() private wide = 0; @state() private box?: { x: number; y: number; x1: number; y1: number };
  @query('canvas') private canvas!: HTMLCanvasElement;
  private strip = document.createElement('canvas'); private done: { key: string; rows: (readonly Frame[] | undefined)[] } = { key: '', rows: [] };
  private act?: { kind: 'scrub' | 'box' | 'move' | 'rows'; x: number; y: number; moved: boolean; hit?: Hit; add: boolean; by: number };
  private watch = new ResizeObserver(([e]) => { this.wide = Math.round(e.contentRect.width); });

  static override styles = css`
    :host { display: block; height: 262px; position: relative; } canvas { display: block; width: 100%; height: 100%; touch-action: none; cursor: default; border-radius: 6px; } canvas:focus-visible { outline: 2px solid var(--sand); outline-offset: 2px; }`;
  override render() { return html`<canvas tabindex="0" role="slider" aria-label="Keyframes along the track, one row for each LED. Left and right move the ball" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${this.percent} aria-valuetext="${this.percent}% along" @pointerdown=${this.down} @pointermove=${this.move} @pointerup=${this.up} @pointercancel=${this.up} @wheel=${this.wheel}></canvas>`; }
  override connectedCallback() { super.connectedCallback(); this.watch.observe(this); }
  override disconnectedCallback() { super.disconnectedCallback(); this.watch.disconnect(); }

  private get percent() { return this.ruler ? ((this.ruler.at(this.place) / (this.ruler.length || 1)) * 100).toFixed(1) : '0'; }

  // ---- places and pixels ----
  private get rows(): number[] { const all = this.light.map((_, k) => k); return this.only && this.leds.size ? all.filter((k) => this.leds.has(k)) : all; }
  private get high() { return 262 - TOP; }
  private get row() { return Math.min(26, Math.max(ROW, this.high / this.rows.length)); }
  private get fits() { return Math.min(this.rows.length, Math.floor(this.high / this.row + 0.01)); }
  private get span() { return Math.max(1, this.wide - GUTTER - 8); }
  private x(place: number) { return GUTTER + ((this.ruler.at(place) / this.ruler.length - this.from) / (this.to - this.from)) * this.span; }
  private share(x: number) { return Math.min(1, Math.max(0, this.from + ((x - GUTTER) / this.span) * (this.to - this.from))); }
  private placeAt(x: number) { return this.ruler.place(this.share(x) * this.ruler.length); }
  private ledAt(y: number) { const r = this.rows; return r[Math.min(r.length - 1, Math.max(0, this.top + Math.floor((y - TOP) / this.row)))]; }
  private hit(x: number, y: number): Hit | undefined {
    if (y < TOP) return undefined;
    const reach = Math.max(6, this.row / 2); let best: Hit | undefined, d = reach;
    for (let dy = 0; dy <= (this.row < 9 ? 1 : 0); dy++) for (const s of dy ? [-1, 1] : [0]) {
      const led = this.ledAt(y + s * this.row); for (const f of this.light[led]) { const e = Math.abs(this.x(f.at) - x) + dy * 3; if (e < d) { d = e; best = { led, frame: f }; } }
    }
    return best ?? { led: this.ledAt(y) };
  }
  zoom(by: number, at = this.x(this.place)) {
    const w = Math.min(1, Math.max(0.0005, (this.to - this.from) * by)), c = at < GUTTER || at > this.wide ? 0.5 : (at - GUTTER) / this.span, m = this.from + c * (this.to - this.from);
    this.from = Math.min(1 - w, Math.max(0, m - c * w)); this.to = this.from + w;
  }
  fit() { this.from = 0; this.to = 1; }
  private wheel(e: WheelEvent) {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) { this.zoom(Math.exp(e.deltaY * 0.004), e.offsetX); return; }
    const w = this.to - this.from, side = e.deltaX + (e.shiftKey ? e.deltaY : 0);
    this.from = Math.min(1 - w, Math.max(0, this.from + (side / this.span) * w)); this.to = this.from + w;
    if (!e.shiftKey) this.top = Math.min(this.rows.length - this.fits, Math.max(0, this.top + Math.sign(Math.trunc(e.deltaY / 4))));
  }

  // ---- the pointer ----
  private tell(type: string, detail: unknown) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  private down(e: PointerEvent) {
    if (e.button) return;
    const x = e.offsetX, y = e.offsetY, add = e.shiftKey || e.metaKey || e.ctrlKey, common = { x, y, moved: false, add, by: 0 };
    this.canvas.setPointerCapture(e.pointerId);
    if (y < TOP) { this.act = { ...common, kind: 'scrub' }; this.tell('seek', { place: this.placeAt(x) }); return; }
    const hit = this.hit(x, y)!;
    if (x < GUTTER) { this.act = { ...common, kind: 'rows', hit }; this.tell('led', { k: hit.led, start: true, add: e.metaKey || e.ctrlKey, range: e.shiftKey }); return; }
    if (!hit.frame) { this.act = { ...common, kind: 'box', hit }; return; }
    const { led, frame } = hit, on = this.picked.get(led)?.has(frame.at);
    if (add) { const list = [...this.picked].flatMap(([k, s]) => [...s].map((at) => [k, at] as const)); this.tell('picked', { picked: picks(on ? list.filter(([k, at]) => k !== led || at !== frame.at) : [...list, [led, frame.at]]) }); }
    else if (!on) this.tell('picked', { picked: picks([[led, frame.at]]), place: frame.at });
    this.act = { ...common, kind: 'move', hit };
  }
  private move(e: PointerEvent) {
    const a = this.act, x = e.offsetX, y = e.offsetY;
    if (!a) { const h = x > GUTTER ? this.hit(x, y) : undefined; this.canvas.style.cursor = y < TOP ? 'ew-resize' : h?.frame ? 'grab' : 'default'; this.canvas.title = h ? `LED ${h.led}, ${(this.share(x) * 100).toFixed(1)}% along the track` : ''; return; }
    if (Math.hypot(x - a.x, y - a.y) > 3) a.moved = true;
    if (!a.moved) return;
    if (a.kind === 'scrub') this.tell('seek', { place: this.placeAt(x) });
    else if (a.kind === 'rows') { const r = this.rows, i = r.indexOf(this.ledAt(a.y)), j = r.indexOf(this.ledAt(y)); for (let q = Math.min(i, j); q <= Math.max(i, j); q++) this.tell('led', { k: r[q], start: false, add: a.add, range: false }); }
    else if (a.kind === 'box') this.box = { x: a.x, y: a.y, x1: x, y1: y };
    else if (!a.add) {
      const s0 = this.ruler.at(a.hit!.frame!.at); let s = s0 + ((x - a.x) / this.span) * (this.to - this.from) * this.ruler.length;
      const head = this.ruler.at(this.place); if (Math.abs(((s - head) / this.ruler.length / (this.to - this.from)) * this.span) < 6) s = head;
      a.by = s - s0; this.tell('slide', { by: a.by, done: false });
    }
  }
  private up(e: PointerEvent) {
    const a = this.act; this.act = undefined; if (!a) return;
    if (a.kind === 'move') { if (a.moved && !a.add) this.tell('slide', { by: a.by, done: true }); else if (!a.add && !a.moved) this.tell('picked', { picked: picks([[a.hit!.led, a.hit!.frame!.at]]), place: a.hit!.frame!.at }); }
    if (a.kind !== 'box') return;
    if (!a.moved) { this.tell('led', { k: a.hit!.led, start: true, add: e.metaKey || e.ctrlKey, range: e.shiftKey }); this.tell('seek', { place: this.placeAt(a.x) }); return; }
    const b = this.box!; this.box = undefined;
    const [x0, x1] = [Math.min(b.x, b.x1), Math.max(b.x, b.x1)], [y0, y1] = [Math.min(b.y, b.y1), Math.max(b.y, b.y1)], list: [number, number][] = a.add ? [...this.picked].flatMap(([k, s]) => [...s].map((at): [number, number] => [k, at])) : [];
    this.rows.slice(this.top, this.top + this.fits).forEach((k, i) => { const y = TOP + (i + 0.5) * this.row; if (y >= y0 - this.row / 2 && y <= y1 + this.row / 2) for (const f of this.light[k]) { const x = this.x(f.at); if (x >= x0 && x <= x1) list.push([k, f.at]); } });
    this.tell('picked', { picked: picks(list) });
  }

  // ---- drawing ----
  override updated(_: PropertyValues) {
    if (!this.wide || !this.light) return;
    const dpr = Math.min(2, devicePixelRatio || 1), W = this.wide, H = 262, c = this.canvas; this.top = Math.min(this.top, Math.max(0, this.rows.length - this.fits));
    if (c.width !== W * dpr) { c.width = W * dpr; c.height = H * dpr; }
    // While it plays, keep the ball's place in view.
    const head = this.ruler.at(this.place) / this.ruler.length, w = this.to - this.from;
    if (!this.act && this.seen !== head && (head < this.from || head > this.to)) { this.from = Math.min(1 - w, Math.max(0, head - w * 0.1)); this.to = this.from + w; }
    this.seen = head;
    this.paint(dpr);
    const g = c.getContext('2d')!, h = this.row, show = this.rows.slice(this.top, this.top + this.fits); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    g.fillStyle = '#121316'; g.fillRect(0, 0, W, H); g.drawImage(this.strip, GUTTER, TOP, this.span, this.high);
    g.font = '11px system-ui, sans-serif'; g.textBaseline = 'middle';
    // ruler
    const steps = [50, 25, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01], by = steps.filter((s) => (s / 100 / w) * this.span >= 52).pop() ?? 50; g.textAlign = 'center';
    for (let q = Math.ceil((this.from * 100) / by); q * by <= this.to * 100 + 1e-9; q++) { const x = GUTTER + ((q * by) / 100 - this.from) / w * this.span; g.fillStyle = '#a5a29a'; g.fillText(`${+(q * by).toFixed(2)}%`, Math.min(W - 16, x), 9); g.fillStyle = '#858a93'; g.fillRect(x, 17, 1, 7); }
    g.fillStyle = '#7fb2ff'; for (const p of this.stops) { const x = this.x(p); if (x >= GUTTER && x <= W) g.fillRect(x - 1, 17, 3, 7); }
    // row names
    g.textAlign = 'right'; const every = Math.max(1, Math.ceil(12 / h));
    show.forEach((k, i) => { const y = TOP + (i + 0.5) * h, on = this.leds.has(k); if (on) { g.fillStyle = '#e3c48f'; g.fillRect(GUTTER - 5, TOP + i * h, 4, Math.max(1, h - 0.6)); } if (i % every === 0) { g.fillStyle = on ? '#ece7dd' : '#8b9099'; g.fillText(String(k), GUTTER - 9, y); } });
    // picked keyframes
    if (count(this.picked)) show.forEach((k, i) => { const s = this.picked.get(k); if (s) for (const at of s) { const x = this.x(at); if (x >= GUTTER - 4 && x <= W) this.gem(g, x, TOP + (i + 0.5) * h, Math.max(4.6, Math.min(7, h / 2 + 1)), '#ffd84d', '#000', this.light[k].find((f) => f.at === at)?.fade); } });
    if (this.box) { const b = this.box; g.fillStyle = 'rgba(227,196,143,.16)'; g.strokeStyle = '#e3c48f'; g.lineWidth = 1; g.fillRect(b.x, b.y, b.x1 - b.x, b.y1 - b.y); g.strokeRect(b.x, b.y, b.x1 - b.x, b.y1 - b.y); }
    const x = this.x(this.place); if (x >= GUTTER - 1 && x <= W) { g.fillStyle = '#ff5b4a'; g.fillRect(x - 0.75, 12, 1.5, H); g.beginPath(); g.moveTo(x - 6, 12); g.lineTo(x + 6, 12); g.lineTo(x, 20); g.fill(); }
  }
  private seen = -1;
  /** A diamond fades in; a square jumps. */
  private gem(g: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, edge: string, fade = false) {
    g.beginPath(); if (fade) { g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); } else g.rect(x - r * 0.72, y - r * 0.72, r * 1.44, r * 1.44);
    g.fillStyle = fill; g.fill(); g.lineWidth = 1; g.strokeStyle = edge; g.stroke();
  }
  /** The slow layer: the light in each row and its keyframes. Only rows that changed are drawn again. */
  private paint(dpr: number) {
    const W = Math.round(this.span * dpr), H = this.high * dpr, show = this.rows.slice(this.top, this.top + this.fits), h = this.row * dpr, key = [W, H, h, this.from, this.to, show.join()].join('|'), s = this.strip;
    const all = this.done.key !== key || this.drawnFor !== this.ruler; if (all) { s.width = W; s.height = H; this.done = { key, rows: [] }; this.drawnFor = this.ruler; }
    let places: number[] | undefined; const g = s.getContext('2d')!, step = Math.max(1, dpr);
    show.forEach((k, i) => {
      const f = this.light[k]; if (this.done.rows[i] === f) return; this.done.rows[i] = f;
      places ??= Array.from({ length: Math.ceil(W / step) }, (_, q) => this.ruler.place((this.from + ((q + 0.5) * step / W) * (this.to - this.from)) * this.ruler.length));
      const y = Math.round(i * h), rh = Math.max(1, Math.round((i + 1) * h) - y - (h > 8 ? 1 : 0)); g.fillStyle = k % 2 ? '#1b1d20' : '#202327'; g.fillRect(0, y, W, rh);
      if (f.length) places.forEach((p, q) => { const c = lightAt(f, p, this.ruler); if (c[0] + c[1] + c[2] > 0.002) { g.fillStyle = `rgb(${c.map((v) => Math.round(255 * Math.min(1, v) ** (1 / 2.2))).join()})`; g.fillRect(q * step, y, step, rh); } });
      const xs = f.map((x) => ((this.x(x.at) - GUTTER) * dpr)), r = Math.max(2.4, Math.min(5.5, (h / dpr) / 2 - 0.4)) * dpr; let last = -99;
      f.forEach((x, q) => { if (xs[q] < -r || xs[q] > W + r || xs[q] - last < r * 0.8) return; last = xs[q]; g.save(); g.beginPath(); g.rect(0, y, W, rh); g.clip(); this.gem(g, xs[q], y + rh / 2, r, '#f4f1ea', 'rgba(0,0,0,.8)', x.fade); g.restore(); });
    });
  }
  private drawnFor?: Ruler;
}
declare global { interface HTMLElementTagNameMap { 'light-timeline': LightTimeline } }
