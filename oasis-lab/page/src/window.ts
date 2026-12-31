// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import { angles } from '@thrl/core/light';
import type { RGB } from '@thrl/core/thrl';
import type { SandView } from '@thrl/ui/sand-view';
import { base } from '@thrl/ui/style';
import { sun } from '@thrl/ui/theme';
import { Track } from '@thrl/ui/track';
import '@thrl/ui/sand-view';

/** What run.py says about the table as a thing. The firmware has no part in this page. */
interface About { on: boolean; why: string; fault: string; caught: boolean; seed: number; port: number; held: number; measures: Record<'switch' | 'play' | 'half' | 'ring' | 'arm', number> }
interface Seen { ball: [number, number]; leds: number[] }
const FAULTS: [string, string][] = [['', 'Nothing: a sound table'], ['jam1:300', 'The elbow motor sticks in the first circle'], ['jam1:900', 'The elbow motor sticks early on'], ['jam1:5000', 'The elbow motor sticks later'], ['jam0:4000', 'The shoulder motor sticks'], ['rev0', 'The shoulder motor turns backwards'],
  ['rev1', 'The elbow motor turns backwards'], ['swap', 'The two motors are swapped'], ['sensor0', 'The sensor is dead'], ['sensor1', 'The sensor is stuck on'], ['elbowblind', "The elbow never switches the sensor"]];
const RING = angles({ count: 43, zero: 0, clockwise: true });
/** brighter for the screen, but never so bright that the color changes */
const lift = (c: RGB): RGB => { const k = Math.min(5, 1 / Math.max(1e-6, ...c)); return [c[0] * k, c[1] * k, c[2] * k]; };

/** The emulated table as someone standing beside it sees it, and what they can do with their hands. */
@customElement('table-window')
export class TableWindow extends LitElement {
  @state() private about?: About;
  @state() private lost = false;
  @state() private error = '';
  @state() private busy = false;
  /** seconds left on the button */
  @state() private held = 0;
  @query('sand-view') private sand!: SandView;
  private seen: Seen = { ball: [9, 9], leds: [] }; private timer = 0;

  static override styles = [base, sun, css`
    :host { display: grid; grid-template: auto 1fr / minmax(0, 1fr) minmax(300px, 400px); min-height: 100vh; } header { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; padding: 10px 18px; border-bottom: 1px solid var(--line); }
    .stage { display: grid; place-items: center; padding: 14px; position: sticky; top: 0; align-self: start; height: calc(100vh - 60px); } 
    /* From above nobody sees an LED, only what it does to the sand. So the picture ends at the edge of the sand, where the LEDs are drawn just outside it. */
    .rim { width: min(100%, calc(100vh - 88px)); aspect-ratio: 1; border-radius: 50%; overflow: hidden; background: var(--night); } sand-view { pointer-events: none; background: none; clip-path: circle(44.1%); transform: scale(1.09); }
    aside { background: var(--panel); border-left: 1px solid var(--line); padding: 14px 20px 20px; } h1 { font-size: 17px; margin: 0; } h2 { font-size: 17px; margin: 26px 0 6px; } p { margin: 6px 0 10px; } ol { padding-left: 22px; margin: 6px 0; } li { margin-bottom: 8px; }
    a { color: var(--sand); } a.button { color: var(--text); text-decoration: none; } a.button:hover { background: var(--hover); }
    .dim { color: var(--dim); } .bad { color: var(--bad); } .buttons { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; } .buttons button, select { white-space: normal; } select { width: 100%; } label { display: block; margin-bottom: 4px; } code { overflow-wrap: anywhere; }
    summary { cursor: pointer; } dl { display: grid; grid-template-columns: 1fr auto; gap: 4px 12px; margin: 10px 0; } dd { margin: 0; }
    @media (max-width: 860px) { :host { grid-template: auto auto 1fr / minmax(0, 1fr); } .stage { padding: 6px; height: auto; background: var(--bg); z-index: 1; } .rim { width: min(100%, 55vh); } aside { border-left: 0; border-top: 1px solid var(--line); } }`];

  override firstUpdated() {
    this.sand.setTrack(new Track([[0, 0]])); this.paint();
    const see = new EventSource('/see'), on = (what: string, f: (d: never) => void) => see.addEventListener(what, (e) => f(JSON.parse((e as MessageEvent<string>).data) as never));
    see.onopen = () => { this.lost = false; }; see.onerror = () => { this.lost = true; if (see.readyState === EventSource.CLOSED) setTimeout(() => location.reload(), 5000); };
    on('table', (a: About) => { this.about = a; this.hold(a.held); });
    on('smooth', () => { this.sand.restart(); });
    on('line', (l: number[]) => { for (let i = 0; i < l.length; i += 2) this.sand.follow(l[i], l[i + 1]); this.paint(); });
    on('frame', (s: Seen) => { this.seen = s; this.paint(); });
  }
  private paint() {
    const l = this.seen.leds, [bx, by] = this.seen.ball;
    this.sand.draw({ bx, by, leds: RING.map((_, k) => lift([(l[3 * k] ?? 0) / 255, (l[3 * k + 1] ?? 0) / 255, (l[3 * k + 2] ?? 0) / 255])), angles: RING, room: 0.18, marks: [], line: 0, joins: false });
  }
  private hold(s: number) { clearInterval(this.timer); this.held = Math.ceil(s); if (s) this.timer = window.setInterval(() => { this.held--; if (this.held <= 0) { this.held = 0; clearInterval(this.timer); } }, 1000); }
  private async do(what: string, body: object = {}) {
    if (this.busy) return; this.busy = true; this.error = '';
    try { const r = await fetch(what, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); if (!r.ok) this.error = ((await r.json()) as { error: string }).error; } catch { this.error = "The emulator doesn't answer."; }
    this.busy = false;
  }

  override render() {
    const a = this.about, off = !a?.on, table = a ? `https://${location.hostname}:${a.port}/` : '';
    return html`<header class="sun"><h1>Emulated sand table</h1>${a ? html`<a class="button" href=${table} target="sand-table" rel="noopener">Open the table's own page</a>` : nothing}</header><div class="stage"><div class="rim"><sand-view></sand-view></div></div><aside>
      <p>This is the table as you would see it standing over it, with its cable at the top. The lights sit under the edge, so you see only what they do to the sand. The real firmware runs inside. Nothing here can touch a real table.</p>
      <p role="status">${this.lost ? 'Lost touch with the emulator. Trying again.' : !a ? 'Looking for the table…' : a.on ? (this.held ? `The button is held for ${this.held} more seconds.` : 'The power is on.') : 'The power is off.'}</p>
      ${a?.why ? html`<p class="bad">${a.why}</p>` : nothing}${a?.caught ? html`<p class="bad" role="alert">The elbow has folded as far as its catch. On a real table that can damage the arm. If you changed the firmware, that is what to look at.</p>` : nothing}${this.error ? html`<p class="bad" role="alert">${this.error}</p>` : nothing}
      <h2>The first time</h2>
      <ol><li>Open the table's own page. The browser warns, because the table made its certificate itself. Go on anyway.</li>
        <li>Count how often the sand here lights up in each color, type that as the code, and choose a password.</li>
        <li>Under Settings, Arm, start the setup. It asks what you see, and this picture is where you see it. That takes about half an hour, as on a real table.</li>
        <li>Under Drawings, add a <code>.thr</code> or <code>.thrl</code> file and play it.</li></ol>
      <p class="dim">There is no radio. To try the WiFi form, any name works, and the only password that joins is <code>harness-pass</code>.</p>
      <h2>With your hands</h2>
      <div class="buttons"><button ?disabled=${this.busy || !a} @click=${() => this.do('/power', { on: off })}>${off ? 'Plug it in' : 'Pull the plug'}</button><button ?disabled=${this.busy || !a} @click=${() => this.do('/smooth')}>Smooth the sand</button>
        <button ?disabled=${this.busy || off || !!this.held} @click=${() => this.do('/button', { seconds: 5 })}>Hold the button 5 seconds (WiFi)</button><button ?disabled=${this.busy || off || !!this.held} @click=${() => this.do('/button', { seconds: 10 })}>Hold the button 10 seconds (lost password)</button></div>
      <h2>Break something</h2>
      <label for="fault">What is wrong with this table</label><select id="fault" ?disabled=${this.busy || !a} @change=${(e: Event) => this.do('/break', { fault: (e.target as HTMLSelectElement).value })}>${FAULTS.map(([v, text]) => html`<option value=${v} ?selected=${v === (a?.fault ?? '')}>${text}</option>`)}${a && !FAULTS.some(([v]) => v === a.fault) ? html`<option value=${a.fault} selected>${a.fault}</option>` : nothing}</select>
      <p class="dim">A change takes the power away for a moment. The firmware should notice what is wrong and stop.</p>
      <h2>Another table</h2>
      <p>No two tables are alike, so this one got its measures by lot. A new one has other measures and remembers nothing.</p>
      <div class="buttons"><button ?disabled=${this.busy || !a} @click=${() => { if (confirm('This throws away the table with its password, setup and drawings. Go on?')) void this.do('/new'); }}>Take a new table</button></div>
      ${a ? html`<details><summary>This table's measures (the setup has to find them out)</summary><dl>
        <dt>Seed, to get the same table again</dt><dd>${a.seed}</dd><dt>Arm, both parts</dt><dd>${a.measures.arm} mm</dd><dt>LED 1, from the shoulder's mark</dt><dd>${a.measures.ring}°</dd><dt>Shoulder's mark, width</dt><dd>${Math.round(2 * a.measures.half)} steps</dd>
        <dt>Elbow lets go of the sensor, past the middle</dt><dd>${a.measures.switch} steps</dd><dt>Play in the elbow</dt><dd>${a.measures.play} steps</dd></dl></details>` : nothing}</aside>`;
  }
}
declare global { interface HTMLElementTagNameMap { 'table-window': TableWindow } }
