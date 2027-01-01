// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import type { RGB } from '../core/thrl';
import { HOP, RIM } from '../core/join';
import type { Track } from './track';

/** LEDs shade the sand one by one up to this many; more than that are taken in groups. */
const LAMPS = 72;
const N = 1024, R = N * 0.436, GROOVE = 0.0125 * R, EDGE = 0.024 * R, LED_AT = 1.04, DOTS = 1.095;
export interface Mark { x: number; y: number; color: string; on: boolean }
export interface Frame { /** how far along the track the sand is drawn; without it, only what `follow` draws */ s?: number; bx: number; by: number; leds: RGB[]; /** where each LED sits, in degrees */ angles: readonly number[]; /** the LEDs that are chosen. Only with this is the ring shown, to choose them on */ chosen?: ReadonlySet<number>; room: number; marks: Mark[]; line: number; joins: boolean; arm?: [number, number] }

const VERT = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}`;
const FRAG = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D h; uniform vec3 led[${LAMPS}]; uniform float ang[${LAMPS}]; uniform int count; uniform float room; out vec4 o;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
void main(){
  ivec2 c=ivec2(gl_FragCoord.xy); vec2 p=(gl_FragCoord.xy-${(N / 2).toFixed(1)})/${R.toFixed(2)}; float r=length(p);
  if(r>1.012){o=vec4(0);return;}
  float dx=texelFetch(h,c+ivec2(1,0),0).r-texelFetch(h,c-ivec2(1,0),0).r, dy=texelFetch(h,c+ivec2(0,1),0).r-texelFetch(h,c-ivec2(0,1),0).r;
  vec2 g=vec2(hash(vec2(c)),hash(vec2(c)+71.7))-.5;
  vec3 n=normalize(vec3(-vec2(dx,dy)*.5+g*.16,1.)), sum=vec3(0);
  for(int k=0;k<count;k++){
    float a=ang[k]; vec2 d=vec2(cos(a),sin(a))*${LED_AT}-p; float q=dot(d,d);
    sum+=led[k]*max(0.,dot(n,normalize(vec3(d,.05))))/(q+.10);
  }
  sum*=2.6/float(max(count,1));
  sum+=room*vec3(1.,.97,.92)*(.16+.62*max(0.,dot(n,normalize(vec3(-.6,.7,.45)))));
  vec3 col=sum*vec3(.96,.9,.82); col=col/(1.+col*.35);
  o=vec4(pow(col,vec3(1./2.2)),1.)*smoothstep(1.012,1.004,r);
}`;

/** The table from above: the sand, the ball, and what the light does to the sand. The LEDs themselves can't be seen from there, so they are
 *  left out, unless the page lets people choose LEDs (`chosen`). Every page that shows a table uses this one. Set its width; it is always square. */
@customElement('sand-view')
export class SandView extends LitElement {
  @query('#gl') private glCanvas!: HTMLCanvasElement;
  @query('#top') private top!: HTMLCanvasElement;
  @state() private broken = false;
  private gl?: WebGL2RenderingContext; private uLed?: WebGLUniformLocation | null; private uRoom?: WebGLUniformLocation | null; private uAng?: WebGLUniformLocation | null; private uCount?: WebGLUniformLocation | null;
  private height = new Float32Array(N * N); private drawn = 0; private lo = 0; private hi = N;
  private track?: Track; private plan?: HTMLCanvasElement; private joinPlan?: HTMLCanvasElement; private ghost?: HTMLCanvasElement; private lastPick = { x: 9, y: 9, k: 0 };

  static override styles = css`
    /* the table is shown in the dark, whatever the page around it: that is how its light looks */ :host { display: block; position: relative; aspect-ratio: 1; border-radius: 50%; background: var(--night, #140b2e); overflow: hidden; } canvas { position: absolute; inset: 0; width: 100%; height: 100%; } /* no ring: the sand fills the circle */ :host(:not([ring])) canvas { transform: scale(1.11); } #top { cursor: crosshair; touch-action: manipulation; }
    /* on its own ground: the markers and lines are still drawn behind it */ p { position: absolute; inset: auto 10%; top: 50%; transform: translateY(-50%); margin: 0; padding: 12px 16px; border-radius: 10px; background: var(--night, #140b2e); text-align: center; color: #ece7dd; pointer-events: none; }`;
  override render() {
    return html`<canvas id="gl" width=${N} height=${N} aria-hidden="true"></canvas>
      <canvas id="top" width=${N} height=${N} role="img" aria-label="The drawing in the sand, with its light" @click=${this.pick} @pointerdown=${this.down} @pointermove=${this.move} @pointerup=${this.up} @pointercancel=${this.up}></canvas>
      ${this.broken ? html`<p>This browser has WebGL 2 turned off, so the sand can't be shown. Converting and saving still work.</p>` : ''}`;
  }
  override firstUpdated() {
    this.setup();
    this.glCanvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.gl = undefined; });
    this.glCanvas.addEventListener('webglcontextrestored', () => this.setup());
  }
  private setup() {
    const gl = this.glCanvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true });
    if (!gl) { this.broken = true; return; }
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s); }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(prog)); this.broken = true; return; }
    gl.useProgram(prog); gl.bindVertexArray(gl.createVertexArray());
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R32F, N, N);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    this.uLed = gl.getUniformLocation(prog, 'led'); this.uRoom = gl.getUniformLocation(prog, 'room'); this.uAng = gl.getUniformLocation(prog, 'ang'); this.uCount = gl.getUniformLocation(prog, 'count');
    this.gl = gl; this.lo = 0; this.hi = N;
  }

  setTrack(track: Track) {
    this.track = track; this.wipe(); this.lastPick = { x: 9, y: 9, k: 0 };
    const layer = (want: (how: number) => boolean, style: string, w: number) => {
      const c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = c.height = N;
      g.strokeStyle = style; g.lineWidth = w; g.lineJoin = g.lineCap = 'round'; g.beginPath();
      for (let i = 1; i < track.size; i++) if (want(track.how[i])) { if (i === 1 || !want(track.how[i - 1])) g.moveTo(...this.px(track.x[i - 1], track.y[i - 1])); g.lineTo(...this.px(track.x[i], track.y[i])); }
      g.stroke(); return c;
    };
    this.plan = layer(() => true, 'rgba(236,231,221,.34)', 1.2);
    this.joinPlan = track.how.some((h) => h === HOP || h === RIM) ? layer((h) => h === HOP || h === RIM, '#ff6f91', 3.5) : undefined;
  }
  /** The line to compare with. Only the parts that differ from the line shown are drawn. Undefined takes it away. */
  setGhost(track?: Track) {
    if (!track || !this.track) { this.ghost = undefined; return; }
    const same = new Uint8Array(N * N), now = this.track;
    for (let i = 0; i < now.size; i++) { const [x, y] = this.px(now.x[i], now.y[i]).map(Math.round); for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) same[(y + b) * N + x + a] = 1; }
    const c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = c.height = N;
    g.strokeStyle = 'rgba(255,111,145,.8)'; g.lineWidth = 1.6; g.beginPath();
    for (let i = 1; i < track.size; i++) {
      const [x, y] = this.px(track.x[i], track.y[i]);
      if (!same[Math.round(y) * N + Math.round(x)]) { g.moveTo(...this.px(track.x[i - 1], track.y[i - 1])); g.lineTo(x, y); }
    }
    g.stroke(); this.ghost = c;
  }
  /** On the canvas. Theta 0, where LED 1 and the plug are, is at the top, as people set up their table; theta still rises counterclockwise. */
  private px(x: number, y: number): [number, number] { return [N / 2 - R * y, N / 2 - R * x]; }
  private wipe() { this.height.fill(0); this.drawn = 0; this.lo = 0; this.hi = N; }

  /** Push sand aside along the line, up to sample `to`. */
  private carve(to: number) {
    const t = this.track!;
    for (let i = this.drawn + 1; i <= to; i++) this.cut(t.x[i - 1], t.y[i - 1], t.x[i], t.y[i]);
    this.drawn = to;
  }
  private pen?: [number, number];
  /** Draw where a real ball went, one position after another. */
  follow(x: number, y: number) { if (this.pen) { if (Math.hypot(x - this.pen[0], y - this.pen[1]) < 0.002) return; this.cut(...this.pen, x, y); } this.pen = [x, y]; }
  /** Smooth sand, or the track drawn as far as sample `to`. */
  restart(to = 0) { this.wipe(); this.pen = undefined; if (to) this.carve(to); }
  private cut(ax: number, ay: number, bx: number, by: number) {
    const H = this.height, x0 = -ay * R, y0 = ax * R, dx = -by * R - x0, dy = bx * R - y0, l = Math.hypot(dx, dy);
    if (l < 1e-4) return;
      const nx = -dy / l, ny = dx / l, n = Math.ceil(l / 0.7);
      const cy = N / 2 + y0; this.lo = Math.max(0, Math.min(this.lo, Math.floor(cy - EDGE - l - 2))); this.hi = Math.min(N, Math.max(this.hi, Math.ceil(cy + EDGE + l + 2)));
      for (let k = 1; k <= n; k++) for (let o = -EDGE; o <= EDGE; o += 0.7) {
        const X = Math.floor(N / 2 + x0 + (dx * k) / n + nx * o), Y = Math.floor(cy + (dy * k) / n + ny * o), a = Math.abs(o);
        H[Y * N + X] = a < GROOVE ? -3.4 * Math.cos((a / GROOVE) * 1.5708) : 1.5 * Math.sin(((a - GROOVE) / (EDGE - GROOVE)) * 3.1416);
      }
  }

  draw(f: Frame) {
    const t = this.track; if (!t || !this.top) return;
    if (f.s !== undefined) { const to = t.at(f.s); if (to < this.drawn) this.wipe(); if (to > this.drawn) this.carve(to); }
    const gl = this.gl;
    if (gl) {
      if (this.hi > this.lo) { gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, this.lo, N, this.hi - this.lo, gl.RED, gl.FLOAT, this.height, this.lo * N); this.lo = N; this.hi = 0; }
      const n = f.leds.length, m = Math.min(n, LAMPS), led = new Float32Array(LAMPS * 3), ang = new Float32Array(LAMPS);
      for (let k = 0; k < m; k++) {
        const a = Math.floor((k * n) / m), b = Math.floor(((k + 1) * n) / m);
        for (let i = a; i < b; i++) for (let c = 0; c < 3; c++) led[k * 3 + c] += f.leds[i][c] / (b - a);
        ang[k] = (((f.angles[a] + f.angles[b - 1]) / 2 + 90) * Math.PI) / 180;
      }
      gl.uniform3fv(this.uLed!, led); gl.uniform1fv(this.uAng!, ang); gl.uniform1i(this.uCount!, m); gl.uniform1f(this.uRoom!, f.room); gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    const g = this.top.getContext('2d')!; g.clearRect(0, 0, N, N);
    if (f.line && this.plan) { g.globalAlpha = f.line; g.drawImage(this.plan, 0, 0); g.globalAlpha = 1; }
    if (f.joins && this.joinPlan) g.drawImage(this.joinPlan, 0, 0);
    if (this.ghost) g.drawImage(this.ghost, 0, 0);
    if (f.arm) {
      g.lineCap = g.lineJoin = 'round'; const [ex, ey] = this.px(...f.arm);
      for (const [w, c] of [[13, 'rgba(0,0,0,.45)'], [8, 'rgba(178,190,205,.8)']] as const) { g.lineWidth = w; g.strokeStyle = c; g.beginPath(); g.moveTo(N / 2, N / 2); g.lineTo(ex, ey); g.lineTo(...this.px(f.bx, f.by)); g.stroke(); }
      g.fillStyle = '#3b4048'; for (const [a, b] of [[N / 2, N / 2], [ex, ey]]) { g.beginPath(); g.arc(a, b, 5, 0, 7); g.fill(); }
    }
    this.angles = f.angles; this.choosing = !!f.chosen; this.toggleAttribute('ring', this.choosing);
    if (f.chosen) this.ring(g, f, f.chosen);
    for (const on of [false, true]) for (const m of f.marks) if (m.on === on) {
      const [x, y] = this.px(m.x, m.y); g.beginPath(); g.arc(x, y, on ? 13 : 8, 0, 7); g.fillStyle = m.color; g.fill();
      g.lineWidth = on ? 4 : 2.5; g.strokeStyle = '#fff'; g.stroke(); g.lineWidth = 1.5; g.strokeStyle = 'rgba(0,0,0,.7)'; g.beginPath(); g.arc(x, y, on ? 15.5 : 9.5, 0, 7); g.stroke();
    }
    const [x, y] = this.px(f.bx, f.by), shine = g.createRadialGradient(x - 4, y - 5, 1, x, y, 12);
    shine.addColorStop(0, '#fff'); shine.addColorStop(0.35, '#c4c8ce'); shine.addColorStop(1, '#5d626a');
    g.fillStyle = shine; g.beginPath(); g.arc(x, y, 11, 0, 7); g.fill();
  }

  /** The LEDs around the sand, with their numbers, to choose from. */
  private ring(g: CanvasRenderingContext2D, f: Frame, chosen: ReadonlySet<number>) {
    const size = Math.min(24, (Math.PI * DOTS * R) / f.leds.length * 0.86);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `600 ${Math.round(size * 0.92)}px system-ui, sans-serif`;
    f.leds.forEach((c, k) => {
      const a = (f.angles[k] * Math.PI) / 180, [x, y] = this.px(Math.cos(a) * DOTS, Math.sin(a) * DOTS);
      g.fillStyle = `rgb(${c.map((v) => Math.round(255 * Math.max(0.17, Math.min(1, v) ** (1 / 2.2)))).join()})`; g.beginPath(); g.arc(x, y, size, 0, 7); g.fill();
      if (size > 11) { const light = c[0] * 0.21 + c[1] * 0.72 + c[2] * 0.07; g.fillStyle = light > 0.18 ? '#000' : '#fff'; g.fillText(String(k), x, y + 1); }
      const on = chosen.has(k); g.lineWidth = on ? 4.5 : 1.5; g.strokeStyle = on ? '#fff' : 'rgba(255,255,255,.5)'; g.beginPath(); g.arc(x, y, size + (on ? 1 : 0), 0, 7); g.stroke();
    });
  }

  /** The sand once the line is drawn as far as sample `to`, in even light: a square picture, `side` pixels wide. */
  async picture(to: number, side: number): Promise<Blob | undefined> {
    const c = document.createElement('canvas'), g = c.getContext('2d')!, r = R * 1.015; c.width = c.height = side;
    this.restart(to); this.draw({ bx: 9, by: 9, leds: [], angles: [], room: 1, marks: [], line: this.gl ? 0 : 1, joins: false });
    for (const layer of [this.glCanvas, this.top]) g.drawImage(layer, N / 2 - r, N / 2 - r, 2 * r, 2 * r, 0, 0, side, side);
    return new Promise((done) => c.toBlob((b) => done(b ?? undefined), 'image/webp', 0.85));
  }
  private angles: readonly number[] = []; private choosing = false; private held?: { last: number };
  private spot(e: MouseEvent): [number, number] { const b = this.top.getBoundingClientRect(); return [-(((e.clientY - b.top) / b.height) * N - N / 2) / R, -(((e.clientX - b.left) / b.width) * N - N / 2) / R]; }
  private ledAt(x: number, y: number): number {
    const a = (Math.atan2(y, x) * 180) / Math.PI; let best = -1, d = Infinity;
    this.angles.forEach((q, k) => { const e = Math.abs(((((q - a) % 360) + 540) % 360) - 180); if (e < d) { d = e; best = k; } }); return best;
  }
  private send(k: number, e: PointerEvent, start: boolean) { this.dispatchEvent(new CustomEvent('led', { detail: { k, start, add: e.metaKey || e.ctrlKey, range: e.shiftKey } })); }
  private down(e: PointerEvent) {
    const [x, y] = this.spot(e); if (!this.choosing || e.button || Math.hypot(x, y) < 1.03) return;
    e.preventDefault(); this.top.setPointerCapture(e.pointerId); const k = this.ledAt(x, y); this.held = { last: k }; this.send(k, e, true);
  }
  private move(e: PointerEvent) { if (!this.held) return; const k = this.ledAt(...this.spot(e)); if (k === this.held.last) return;
    const n = this.angles.length, up = (k - this.held.last + n) % n, dir = up <= n / 2 ? 1 : -1; // a quick drag skips some: take those too
    while (this.held.last !== k) { this.held.last = (this.held.last + dir + n) % n; this.send(this.held.last, e, false); } }
  private up() { this.held = undefined; }

  private pick(e: MouseEvent) {
    const t = this.track; if (!t) return;
    const [x, y] = this.spot(e); if (this.choosing && Math.hypot(x, y) >= 1.03) return;
    const hits = t.near(x, y, 0.09); if (!hits.length) return;
    const again = Math.hypot(x - this.lastPick.x, y - this.lastPick.y) < 0.015, k = again ? (this.lastPick.k + 1) % hits.length : 0;
    this.lastPick = again ? { ...this.lastPick, k } : { x, y, k };
    this.dispatchEvent(new CustomEvent('pick', { detail: { sample: hits[k], pass: k + 1, passes: hits.length } }));
  }
}
declare global { interface HTMLElementTagNameMap { 'sand-view': SandView } }
