// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { angles } from '@thrl/core/light';
import type { RGB } from '@thrl/core/thrl';
import { colours, stoppedAt, TableLink, type Drawing, type Hello, type Settings, type Wire } from '@thrl/live/feed';
import type { SandView } from '@thrl/ui/sand-view';
import { nice, paces, points, secondsLeft, timeLeft, type Pace, type Point } from '@thrl/core/drawing';
import { base } from '@thrl/ui/style';
import { Track } from '@thrl/ui/track';
import '@thrl/ui/sand-view';
import '@thrl/ui/sand-wait';
import { ask, call, form, tell } from './table';
import './playlists';

interface Playing { name: string; doing: '' | 'drawing' | 'wipe' | 'waiting'; at: number; count: number; next: string; wait_s: number }

/** brighter for the screen, but never so bright that the color changes */
const lift = (c: RGB): RGB => { const k = Math.min(5, 1 / Math.max(1e-6, ...c)); return [c[0] * k, c[1] * k, c[2] * k]; };

/** The table as it is right now: the sand, the ball and the ring, and what a person wants to do with them. */
@customElement('table-now')
export class TableNow extends LitElement {
  /** nothing may move: the line above the page says why. Undefined while that isn't known */
  @property({ attribute: false }) locked?: boolean;
  @state() private up = false;
  @state() private drawing?: Drawing;
  @state() private settings?: Settings;
  @state() private place = 0;
  @state() private arm = '';
  @state() private busy = false;
  @state() private error = '';
  @state() private list?: Playing;
  @state() private resting = false;
  @state() private files: string[] = [];
  private poll = 0;
  /** what a slider shows while it is being moved */
  @state() private hand: { speed?: number; dim?: number } = {};
  @query('sand-view') private sand!: SandView;
  private hello?: Hello; private track?: Point[]; private pace: Pace[] = []; private ball?: [number, number]; private leds: RGB[] = []; private stop?: AbortController; private loads = 0; private left = { at: -1, speed: 0, s: 0 };

  static override styles = [base, form, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr) minmax(300px, 380px); min-height: calc(100vh - 63px); } .stage { display: grid; place-items: center; padding: 14px; position: sticky; top: 0; align-self: start; height: calc(100vh - 63px); box-sizing: border-box; } sand-view { width: min(100%, calc(100vh - 95px)); pointer-events: none; }
    aside { background: var(--panel); border-left: 1px solid var(--line); padding: 20px; display: grid; gap: 26px; align-content: start; } h1 { font-size: 25px; line-height: 1.2; margin: 0; overflow-wrap: anywhere; }
    .bar { background: var(--field); border: 1px solid var(--edge); height: 10px; border-radius: 5px; overflow: hidden; margin-top: 12px; } .bar i { display: block; height: 100%; background: var(--sand); forced-color-adjust: none; }
    label.slide { display: grid; grid-template-columns: 1fr auto; margin: 0 0 8px; } .slide input { grid-column: 1 / 3; width: 100%; } .slide output { color: var(--dim); }
    .quiet { border-top: 1px solid var(--line); color: var(--dim); } summary { min-height: 44px; display: flex; align-items: center; gap: 8px; cursor: pointer; list-style: none; } summary::-webkit-details-marker { display: none; } summary::before { content: ''; border: 5px solid transparent; border-left-color: currentColor; border-right: 0; } [open] > summary::before { transform: rotate(90deg); } summary small { margin-left: auto; font-size: inherit; } .quiet > div { padding-top: 6px; } .quiet input[type=range] { accent-color: var(--dim); }
    @media (max-width: 860px) { :host { grid-template-columns: minmax(0, 1fr); } .stage { padding: 6px; position: static; height: auto; } sand-view { width: min(100%, 60vh); } aside { border-left: 0; border-top: 1px solid var(--line); } }`];

  override connectedCallback() { super.connectedCallback(); document.addEventListener('visibilitychange', this.seen); void this.updateComplete.then(() => { this.sand.setTrack(new Track([[0, 0]])); this.paint(); this.seen(); }); this.poll = window.setInterval(this.look, 2000); this.look(); void ask<{ name: string }[]>('/files').then((l) => { this.files = l.map((f) => f.name).sort((a, b) => a.localeCompare(b)); }, () => {}); }
  override disconnectedCallback() { super.disconnectedCallback(); clearInterval(this.poll); document.removeEventListener('visibilitychange', this.seen); this.stop?.abort(); }
  /** The table serves three watchers at most, so a page nobody looks at lets go. */
  private seen = () => { this.stop?.abort(); if (!document.hidden && this.isConnected) { this.drawing = undefined; this.ball = undefined; void this.watch(this.stop = new AbortController()); } };

  /** The live feed doesn't tell of playlists. */
  private look = () => { if (!document.hidden) void ask<{ list?: Playing; resting?: boolean }>('/status').then((s) => { this.resting = !!s.resting; this.list = s.list?.name ? s.list : undefined; }, () => {}); };
  private listed(l: Playing) {
    const next = l.next ? nice(l.next) : '', wait = l.wait_s > 90 ? `${Math.round(l.wait_s / 60)} minutes` : `${l.wait_s} seconds`;
    return `${nice(l.name)}, ${l.at} of ${l.count}. ${l.doing === 'waiting' ? `${next} starts in ${wait}.` : l.doing === 'wipe' ? `Clearing the sand for ${next}.` : next ? `Next: ${next}.` : ''}`;
  }

  private async watch(stop: AbortController) {
    const link = new TableLink();
    while (!stop.signal.aborted) {
      try { await link.watch({ hello: (h) => { this.hello = h; this.up = true; }, drawing: (d) => void this.starts(d), settings: (s) => { this.settings = s; }, frame: (f) => this.frame(f) }, stop.signal); }
      catch (e) { if (stop.signal.aborted) return; if ((e as { status?: number }).status === 401) { window.dispatchEvent(new Event('signed-out')); return; } }
      this.up = false; await new Promise((r) => setTimeout(r, 1500));
    }
  }
  private async starts(d: Drawing) {
    const was = this.drawing; this.drawing = d; if (!d.file || (was?.run === d.run && this.track)) return;
    const mine = ++this.loads, first = !was; this.track = undefined;
    try {
      const text = await (await call('GET', `/files/${d.file}`)).text(), track = points(text); if (mine !== this.loads) return;
      this.track = track; this.pace = paces(text, track.length); this.left.at = -1;
      if (first && track.length) { const t = new Track(track); this.sand.setTrack(t); let to = 0; while (to < t.size - 1 && t.seg[to + 1] <= this.place) to++; this.sand.restart(to); }     // later drawings go over the sand that is there, as on the table
      this.requestUpdate();
    } catch { /* gone from the table since: the ball is still shown */ }
  }
  private frame(f: Wire) {
    if (f.leds) this.leds = colours(f.leds).map(lift); else if (f.leds === null) this.leds = [];
    this.place = f.point; this.arm = f.state;
    if (f.theta !== null && f.rho !== null) { this.ball = [f.rho * Math.cos(f.theta), f.rho * Math.sin(f.theta)]; if (this.track || !this.drawing?.file) this.sand.follow(...this.ball); }
    this.paint();
  }
  private paint() {
    const h = this.hello ?? { leds: 43, first_deg: 0, clockwise: true }, [bx, by] = this.ball ?? [9, 9];
    this.sand.draw({ bx, by, leds: Array.from({ length: h.leds }, (_, k) => this.leds[k] ?? [0, 0, 0]), angles: angles({ count: h.leds, zero: h.first_deg, clockwise: h.clockwise }), room: 0.18, marks: [], line: 0, joins: false });
  }

  private async do(f: () => Promise<unknown>) { if (this.busy) return; this.busy = true; this.error = ''; try { await f(); } catch (e) { this.error = (e as Error).message; } this.busy = false; this.look(); }
  private slid(what: 'speed' | 'dim', path: string) { void this.do(async () => { await tell(path); setTimeout(() => { this.hand = { ...this.hand, [what]: undefined }; }, 600); }); }
  private words(): [string, string] {
    const d = this.drawing, s = this.settings, t = this.track, on = !!d?.playing;
    if (!this.up || this.locked === undefined) return ['Connecting…', ''];
    if (this.arm === 'fault') return ['Stopped', 'The arm was not where it should be. Settings, under Arm, says why.'];
    if (this.arm === 'homing') return on ? [nice(d!.file), 'Finding the center first'] : ['Finding the center', ''];
    if (!on && this.locked) return ["Can't draw yet", ''];
    if (!on) { const halt = stoppedAt(d, this.place); return ['Ready to draw', d?.run ? `${halt === undefined ? 'Finished' : 'Stopped before the end'}: ${nice(d.file)}` : '']; }
    if (!t || !s) return [nice(d!.file), ''];
    const at = Math.floor(this.place); if (at !== this.left.at || s.speed !== this.left.speed) this.left = { at, speed: s.speed, s: secondsLeft(t, at, s.speed, this.pace) };
    return [nice(d!.file), `${Math.floor(this.done * 100)}% drawn, ${this.arm === 'paused' ? 'paused' : this.resting ? 'resting, as the drawing asks' : timeLeft(this.left.s)}`];
  }
  private get done() { return this.drawing && this.drawing.points > 1 ? Math.min(1, this.place / (this.drawing.points - 1)) : 0; }

  override render() {
    const d = this.drawing, s = this.settings, on = !!d?.playing, q = this.list, [title, line] = this.words(), speed = this.hand.speed ?? s?.speed ?? 6, dim = this.hand.dim ?? Math.round((s?.dim ?? 1) * 100);
    return html`<div class="stage"><sand-view></sand-view></div><aside>
      <div><h1 class=${this.up && this.locked !== undefined ? '' : 'wait'}>${this.up && this.locked !== undefined ? nothing : html`<sand-wait></sand-wait>`}${title}</h1><p class="dim">${line}</p><p class="heard" role="status">${title}${this.up && this.arm === 'paused' ? ', paused' : on && this.resting ? ', resting' : ''}</p>${this.list ? html`<p id="list">${this.listed(this.list)}</p>` : nothing}${d?.note && on ? html`<p class="bad">Part of the file isn't used: ${d.note}</p>` : nothing}${this.error ? html`<p class="bad" role="alert">${this.error}</p>` : nothing}
        ${on ? html`<div class="bar" role="progressbar" aria-label="Drawn" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(this.done * 100)}><i style="width:${this.done * 100}%"></i></div>` : nothing}
        <div class="buttons">${on ? html`${this.arm === 'moving' || this.arm === 'paused' ? html`<button ?disabled=${this.busy} @click=${() => this.do(() => tell(this.arm === 'paused' ? '/resume' : '/pause'))}>${this.arm === 'paused' ? 'Go on' : 'Pause'}</button>` : nothing}
          <button ?disabled=${this.busy} @click=${() => this.do(() => tell('/stop'))}>Stop</button>` : q ? html`<button ?disabled=${this.busy} @click=${() => this.do(() => tell('/stop'))}>End the playlist</button>` : this.up && this.locked === false && this.arm !== 'homing' ? html`<button class="main" @click=${() => this.dispatchEvent(new Event('drawings'))}>Choose a drawing</button><button ?disabled=${this.busy} @click=${() => this.do(() => tell('/home'))}>Find the center</button>` : nothing}${q && (q.doing !== 'drawing' || q.next) ? html`<button ?disabled=${this.busy} @click=${() => this.do(() => tell('/next'))}>${q.doing === 'waiting' ? 'Start it now' : q.doing === 'wipe' ? 'Skip the wipe' : 'Next drawing'}</button>` : nothing}</div></div>
      <table-playlists .playing=${q?.name ?? ''} .busy=${this.locked !== false || on || !!q || this.arm === 'homing' || !this.up} .files=${this.files}></table-playlists>
      <details class="quiet"><summary>Speed and light<small>${speed} mm/s, ${dim ? `${dim}%` : 'off'}</small></summary><div><label class="slide">Ball speed<output>${speed} mm/s</output><input type="range" min="3" max="20" step="1" .value=${String(speed)} ?disabled=${!s} @input=${(e: Event) => { this.hand = { ...this.hand, speed: (e.target as HTMLInputElement).valueAsNumber }; }} @change=${() => this.slid('speed', `/speed?mm_s=${this.hand.speed}`)}></label>
        <label class="slide">Light<output>${dim ? `${dim}%` : 'off'}</output><input type="range" min="0" max="100" step="1" .value=${String(dim)} ?disabled=${!s} @input=${(e: Event) => { this.hand = { ...this.hand, dim: (e.target as HTMLInputElement).valueAsNumber }; }} @change=${() => this.slid('dim', `/dim?level=${(this.hand.dim ?? 100) / 100}`)}></label>
        <label class="row"><span>One color for the whole ring</span><input type="color" value="#ffb45a" @change=${(e: Event) => this.do(() => tell(`/led?mode=solid&color=${(e.target as HTMLInputElement).value.slice(1)}`))}></label>
        ${on && d?.light && s && s.light !== 'pattern' ? html`<button @click=${() => this.do(() => tell('/led?mode=pattern'))}>Use the drawing's light again</button>` : nothing}</div></details></aside>`;
  }
}
