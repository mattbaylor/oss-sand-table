// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { angles } from '../core/light';
import type { RGB } from '../core/thrl';
import { openFile, type Doc } from '../ui/doc';
import type { SandView } from '../ui/sand-view';
import { sure } from '../ui/are-you-sure';
import { base } from '../ui/style';
import { Expected, gap, Pace, type Gap, type Now, type Table } from './compare';
import { colours, fileName, patiently, Refused, stoppedAt, TableLink, type Drawing, type Hello, type Settings, type Wire } from './feed';
import '../ui/sand-view';

const STATES: Record<string, string> = { unhomed: 'Has not found its place yet', homing: 'Finding its place', idle: 'Idle', moving: 'Drawing', paused: 'Paused', fault: 'Stopped by a fault' };
const time = (s: number) => { s = Math.round(Math.abs(s)); const m = Math.floor(s / 60); return m ? `${m} min ${s % 60} s` : `${s} s`; };
/** brighter for the screen, but never so bright that the color changes */
const lift = (c: RGB, gain: number): RGB => { const k = Math.min(gain, 1 / Math.max(1e-6, ...c)); return [c[0] * k, c[1] * k, c[2] * k]; };
const css3 = (c: RGB, gain: number) => `rgb(${lift(c, gain).map((v) => Math.round(255 * v ** (1 / 2.2))).join()})`;

/** The table as it is right now, next to what the file says it should be doing. */
@customElement('live-view')
export class LiveView extends LitElement {
  /** the drawing open in the editor, to send */
  @property({ attribute: false }) open?: () => { title: string; text: string; problems: string[] } | undefined;
  /** the table wants a sign-in first */
  @state() private away = false;
  @state() private up = false;
  @state() private error = '';
  @state() private busy = '';
  /** a command that failed, to give again */
  @state() private again?: { label: string; run: () => void };
  @state() private drawing?: Drawing;
  @state() private settings?: Settings;
  @state() private now?: Now;
  @state() private gap?: Gap;
  @state() private worst = { ball: 0, steps: 0 };
  @state() private gain = 5;
  /** the point where this page began to watch, when the drawing was already under way */
  @state() private since = 0;
  @query('#want') private want?: SandView;
  @query('#real') private real?: SandView;
  private readonly link = new TableLink(); private hello?: Hello; private doc?: Doc; private bytes?: Uint8Array; private exp?: Expected; private pace?: Pace; private stop?: AbortController; private lit: RGB[] = []; private joined = false; private code = false; private loads = 0;

  static override styles = [base, css`
    :host { display: block; padding: 14px 20px 30px; } form, .row { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; } label { display: flex; gap: 6px; align-items: center; color: var(--dim); } input[type=text], input[type=password] { width: 230px; }
    .bad { color: var(--bad); } .note { border-left: 3px solid var(--sand); padding: 4px 12px; } .dim, small { color: var(--dim); } p { margin: 8px 0; max-width: 75ch; } a { color: var(--sand); } .gap { flex: 1; }
    .two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 24px; margin: 10px auto; max-width: calc(2 * (100vh - 330px) + 24px); min-width: min(100%, 560px); } .two h2 { font-size: 16px; margin: 0; text-align: center; }
    .lamps { display: grid; grid-template-columns: 90px 1fr; gap: 2px 10px; align-items: center; font-size: 13px; } .lamps div { display: flex; gap: 2px; background: var(--night); padding: 3px; border-radius: 5px; } .lamps i { flex: 1; height: 16px; border-radius: 2px; } .lamps i.off { outline: 2px solid #ff9d86; }
    dl { display: flex; flex-wrap: wrap; gap: 8px 34px; margin: 14px 0; } dt { color: var(--dim); font-size: 13px; } dd { margin: 0; font-size: 18px; font-variant-numeric: tabular-nums; }
    @media (max-width: 700px) { .two { grid-template-columns: 1fr; min-width: 0; } }`];

  override disconnectedCallback() { super.disconnectedCallback(); this.leave(); }

  override connectedCallback() { super.connectedCallback(); void this.connect(); }

  // ---- the connection ----
  private async connect() {
    this.leave(); this.away = false; const stop = this.stop = new AbortController();
    while (!stop.signal.aborted) {
      try { await this.link.watch({ hello: (h) => { this.hello = h; this.up = true; this.error = ''; }, drawing: (d) => void this.starts(d), settings: (s) => { this.settings = s; this.expect(); }, frame: (f) => this.frame(f) }, stop.signal); this.error = 'The connection ended. Trying again.'; }
      catch (x) {
        if (stop.signal.aborted) return;
        if (x instanceof Refused && x.status === 401) { this.leave(); this.away = true; return; }
        this.error = `${(x as Error).message} Trying again.`;
      }
      this.up = false; await new Promise((r) => setTimeout(r, 2000));
    }
  }
  private signIn = async (e: Event) => {
    e.preventDefault(); const box = (e.target as HTMLFormElement).querySelector('input')!; this.error = '';
    try { await this.link.signIn(box.value); box.value = ''; void this.connect(); } catch (x) { this.error = (x as Error).message; }
  };
  private leave() { this.stop?.abort(); this.up = false; this.now = undefined; this.drawing = undefined; this.settings = undefined; this.doc = this.bytes = this.exp = undefined; this.gap = undefined; }

  /** the drawing on the table, once it has been read */
  get current() { return this.bytes && this.drawing ? { name: this.drawing.file, bytes: this.bytes } : undefined; }

  // ---- what comes in ----
  private async starts(d: Drawing) {
    const was = this.drawing; this.drawing = d;
    if (!d.run || !d.file) return;
    if (was?.run === d.run && this.doc) return;
    const mine = ++this.loads; this.doc = this.bytes = this.exp = undefined; this.dispatchEvent(new Event('changed')); this.gap = undefined; this.worst = { ball: 0, steps: 0 };
    try {
      const bytes = await this.link.file(d.file); if (mine !== this.loads) return;
      this.bytes = bytes; this.doc = openFile(d.file, bytes); this.joined = false; this.dispatchEvent(new Event('changed'));
      if (this.doc.points.length !== d.points) this.error = `The table counts ${d.points} points in ${d.file}, and this page ${this.doc.points.length}.`;
      this.expect();
    } catch (e) { if (mine === this.loads) this.error = `Couldn't read ${d.file} back from the table: ${(e as Error).message}`; }
  }
  private expect() {
    const h = this.hello, s = this.settings; if (!h || !s || !this.doc) return;
    const t: Table = { leds: h.leds, zero: h.first_deg, clockwise: h.clockwise, dimmer: s.on ? s.dim : 0, limit: s.limit_ma, speed: s.speed };
    const light = this.drawing?.light === false ? this.doc.light.map(() => []) : this.doc.light, speed = this.exp?.table.speed;
    this.exp = new Expected({ ...this.doc, light }, t); if (!this.pace || speed !== t.speed) this.pace = new Pace(this.exp);
  }
  /** the ring shows the file's light, not something set by hand */
  private get byFile() { return this.settings?.light === 'pattern' && !!this.drawing?.light; }
  private frame(f: Wire) {
    if (f.leds) { this.lit = colours(f.leds); this.code = false; } else if (f.leds === null) this.code = true;
    const r = f.rho ?? 0, a = f.theta ?? 0, now: Now | undefined = f.rho === null ? undefined : { t: f.t / 1000, state: f.state, file: this.drawing?.file ?? '', place: f.point, x: r * Math.cos(a), y: r * Math.sin(a), leds: this.lit };
    this.now = now; const e = this.exp; this.gap = undefined; if (!now || !e || !this.real || !this.want) { if (this.drawing) this.drawing = { ...this.drawing }; return; }
    const drawn = f.point > 0;
    if (!this.joined) { this.real.setTrack(e.track); this.want.setTrack(e.track); this.real.restart(drawn ? e.track.at(e.along(f.point)) : 0); this.pace = new Pace(e); this.joined = true; this.since = f.point; }
    if (drawn) { this.real.follow(now.x, now.y); if (this.drawing?.playing) { this.pace!.add(now, f.state === 'moving'); if (!this.code) { const g = gap(e, now); if (!this.byFile) g.steps = 0; this.gap = g; this.worst = { ball: Math.max(this.worst.ball, g.ball), steps: Math.max(this.worst.steps, g.steps) }; } } }
    this.paint();
  }
  private paint() {
    const e = this.exp, n = this.now; if (!e || !n || !this.real || !this.want) return;
    const h = this.hello!, deg = angles({ count: h.leds, zero: h.first_deg, clockwise: h.clockwise }), up = (l: readonly RGB[]) => l.map((c) => lift(c, this.gain)), [x, y] = e.ball(n.place), also = { angles: deg, room: 0.12, marks: [], line: 0, joins: false };
    this.want.draw({ ...also, s: e.along(n.place), bx: x, by: y, ...(this.drawing?.light === false ? { angles: [], leds: [], room: 0.55 } : { leds: up(e.leds(n.place)) }) }); this.real.draw({ ...also, bx: n.x, by: n.y, leds: up(n.leds) });
  }

  // ---- commands ----
  private async tell(what: string, f: (l: TableLink) => Promise<void>, again?: { label: string; run: () => void }) {
    if (this.busy) return; this.busy = what; this.error = ''; this.again = undefined;
    try { await f(this.link); } catch (e) { const why = (e as Error).message.replace(/\.$/, ''); this.error = e instanceof Refused ? `${what} didn't work. The table refused it: ${why}.` : `${what} didn't work: ${why}.`; this.again = again; }
    this.busy = '';
  }
  private send = () => {
    const d = this.open?.(); if (!d) return;
    if (d.problems.length) { this.error = `This drawing can't be sent yet: ${d.problems[0]}.`; return; }
    this.deliver(fileName(d.title), d.text);
  };
  private async deliver(name: string, text: string) {
    if (this.drawing?.playing && !await sure({ title: 'Stop the drawing?', text: `The table is drawing ${this.drawing.file}. It stops, and draws ${name === this.drawing.file ? 'yours' : name} instead.`, yes: 'Stop and send', no: 'Keep drawing' })) return;
    void this.tell('Sending the drawing', async (l) => { if (this.drawing?.playing) await l.say('stop'); await patiently(() => l.send(name, text)); await patiently(() => l.say('play', { file: name })); },
      { label: `Send ${name} again`, run: () => this.deliver(name, text) });
  }
  private replay(name: string) { void this.tell(`Drawing ${name} again`, (l) => patiently(() => l.say('play', { file: name })), { label: 'Try again', run: () => this.replay(name) }); }

  override render() {
    const n = this.now, d = this.drawing, e = this.exp, g = this.gap, mine = this.open?.();
    if (this.away) return html`<main><h1 class="heard">Sign in</h1><form @submit=${this.signIn}><label>The table's password <input type="password" autocomplete="current-password" required></label><button class="main">Sign in</button></form>
      ${this.error ? html`<p class="bad" role="alert">${this.error}</p>` : nothing}</main>`;
    const want = e && n ? e.leds(n.place) : [], playing = !!d?.playing, late = this.pace ? this.pace.real - this.pace.expected : 0, halt = stoppedAt(d, n?.place), idle = n?.state === 'idle' && !!d?.run && !playing, bare = d?.light === false;
    return html`<main><h1 class="heard">Live table</h1><div class="row"><strong role="status">${idle && this.up ? (halt === undefined ? 'Finished' : 'Stopped') : this.up ? STATES[n?.state ?? ''] ?? n?.state ?? 'Connected' : 'Not connected'}</strong><span>${d?.file ?? ''}</span>
        <button ?disabled=${!playing || !!this.busy} @click=${() => this.tell(n?.state === 'paused' ? 'Resume' : 'Pause', (l) => l.say(n?.state === 'paused' ? 'resume' : 'pause'))}>${n?.state === 'paused' ? 'Resume' : 'Pause'}</button>
        <button ?disabled=${!playing || !!this.busy} @click=${() => this.tell('Stop', (l) => l.say('stop'))}>Stop</button>
        ${d?.file && !playing ? html`<button ?disabled=${!!this.busy} @click=${() => this.replay(d.file)}>Draw it again</button>` : nothing}
        <button class="main" ?disabled=${!mine || !!this.busy} title=${mine ? '' : 'Open a drawing in the editor first'} @click=${this.send}>${mine ? `Send "${mine.title}" and draw it` : 'Send the open drawing'}</button>
        <span class="gap"></span><label>Picture brightness <input type="range" min="1" max="12" step="0.5" .value=${String(this.gain)} @input=${(x: Event) => { this.gain = (x.target as HTMLInputElement).valueAsNumber; this.paint(); }}></label></div>
      <div role="status">${this.busy ? html`<p class="dim">${this.busy}…</p>` : nothing}</div>${this.error ? html`<p class="bad" role="alert">${this.error} ${this.again && !this.busy ? html`<button @click=${this.again.run}>${this.again.label}</button>` : nothing}</p>` : nothing}
      ${idle && halt !== undefined && !this.busy ? html`<p class="note" role="status"><strong>This drawing was stopped at point ${halt} of ${d!.points - 1}, before its end.</strong> The table is waiting and won't go on by itself. You can draw it again from the start, or send another drawing.</p>` : nothing}
      ${bare && d?.run && !d.note ? html`<p class="note">This file has no light of its own, so the ring keeps the colors it had before. There is no light to compare.</p>` : nothing}${d?.note ? html`<p class="bad">The table is not using this file's light, so the ring keeps the colors it had before: ${d.note}</p>` : nothing}
      ${this.code ? html`<p>The ring is blinking a sign-in code, so its light can't be compared right now.</p>` : nothing}
      ${d?.playing && d.light && this.settings && !this.byFile ? html`<p>The ring is set by hand, so its light can't be compared with the file.</p>` : nothing}
      <div class="two"><div><h2>What the file says${bare ? ' (no light)' : ''}</h2><sand-view id="want"></sand-view></div><div><h2>What the firmware is doing</h2><sand-view id="real"></sand-view></div></div>
      ${e && n ? html`<div class="lamps">${bare ? nothing : html`<span class="dim">File</span><div role="img" aria-label="The color of each LED in the file">${want.map((c) => html`<i style="background:${css3(c, this.gain)}"></i>`)}</div>`}<span class="dim">Firmware</span><div role="img" aria-label="The color of each LED on the table">${n.leds.map((c, k) => html`<i class=${g && g.led === k && g.steps > 3 ? 'off' : ''} title="LED ${k} of the table: ${c.map((v) => Math.round(v * 255)).join(', ')}" style="background:${css3(c, this.gain)}"></i>`)}</div></div>
        <dl><div><dt>Point</dt><dd>${n.place.toFixed(1)} of ${e.points.length - 1}</dd></div>
          <div><dt>Ball off the line by</dt><dd>${g ? `${g.ball.toFixed(1)} mm` : '–'} <small>most ${this.worst.ball.toFixed(1)} mm</small></dd></div>
          <div><dt>Light off by, worst LED</dt><dd>${g && this.byFile ? `${Math.round(g.steps)} of 255${g.steps > 3 ? `, LED ${g.led}` : ''}` : '–'} <small>most ${Math.round(this.worst.steps)}</small></dd></div>
          <div><dt>Time against the editor's estimate</dt><dd>${this.pace && this.pace.expected > 5 ? `${time(late)} ${late > 0 ? 'slower' : 'faster'}` : '–'} <small>after ${time(this.pace?.real ?? 0)}</small></dd></div></dl>${this.since > 1 ? html`<p><small>This page began to watch at point ${Math.floor(this.since)}. The sand before that is drawn from the file.</small></p>` : nothing}`
        : html`<p class="dim">${!this.up ? 'Connecting to the table.' : d?.run ? (n ? 'Reading the drawing from the table.' : 'The arm does not know its place yet, so there is no ball to show.') : 'Nothing has been drawn since the table started. Open a drawing in the editor and send it.'}</p>`}</main>`;
  }
}
declare global { interface HTMLElementTagNameMap { 'live-view': LiveView } }
