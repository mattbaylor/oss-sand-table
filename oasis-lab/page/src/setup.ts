// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing, svg, type PropertyValues, type TemplateResult } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { customElement, state } from 'lit/decorators.js';
import { base } from '@thrl/ui/style';
import { ask, form, tell } from './table';

/** What GET /bench says. The table does the setup and asks; this page only shows its question and sends the answer. */
export interface Bench { unlocked: boolean; ready: boolean; busy: boolean; sensor: boolean; known: boolean; let_go: number; fold: number; ask: string; next: string; no: number; circles: number; doing: string; result: string }
interface Question { title: string; help: string; answers: [string, string][]; again?: boolean }
const yesNo = (yes: string, no: string): [string, string][] => [['yes', yes], ['no', no]];
const QUESTIONS: Record<string, Question> = {
  light: { title: 'Which light is nearest the ball?', help: 'One light on the ring is white. Move it until it is the one nearest the ball.', answers: [['yes', 'This is the nearest']] },
  together: { title: 'Did the light stay with the ball?', help: 'Both should have gone round in the same direction, by the same amount. The light may be one place off.', answers: yesNo('Yes, together', 'No') },
  distance: { title: 'Is the ball as far from the edge as before?', help: 'The line it drew should follow the ring. It should not come closer to the middle or go further out.', answers: yesNo('Yes, the same', 'No') },
  size: { title: 'How big was that circle?', help: 'Compare it with the one the ball drew before it.', answers: [['smaller', 'Smaller'], ['still', 'The ball only turned in place'], ['bigger', 'Bigger']], again: true },
  pair: { title: 'Which of the last two circles was bigger?', help: 'Compare the two with each other, not with the ones before. The first had a yellow light, the second a blue one. They look alike when the middle is right, so look closely.', answers: [['first', 'The first, yellow'], ['same', 'They were the same'], ['second', 'The second, blue']], again: true },
  still: { title: 'Did the ball stay in one place?', help: 'It may turn, but it should not draw a circle you can see.', answers: yesNo('Yes, it stayed', 'No, it drew a circle'), again: true },
  middle: { title: 'Is the ball in the middle, and did it stay there?', help: 'This is where every drawing will count from.', answers: yesNo('Yes', 'No') },
};
/** What to look at, in the three parts that are easy to mix up. The ring beside the ball has the same colors: show() in motion.c. The two circles are drawn alike, so as not to suggest an answer. */
const PARTS: Record<string, { name: string; look: string; drawing: TemplateResult }> = {
  size: { name: 'One circle at a time', look: 'Compare each circle with the one before it.', drawing: svg`<circle cx="32" cy="32" r="25" stroke="#fff" stroke-dasharray="4 5"/><circle cx="32" cy="32" r="16" stroke="#fff"/>` },
  pair: { name: 'Two circles at a time', look: 'First one with a yellow light, then one with a blue light. Compare those two.', drawing: svg`<circle cx="17" cy="32" r="13" stroke="#ffaa00"/><circle cx="47" cy="32" r="13" stroke="#4d9dff"/>` },
  still: { name: 'No circle at all', look: 'The light is green. The ball should turn in one place.', drawing: svg`<circle cx="32" cy="32" r="7" stroke="#3ddc68" fill="#3ddc68"/>` },
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The first setup: the ball draws smaller and smaller circles, and the person says what they see. */
@customElement('arm-setup')
export class ArmSetup extends LitElement {
  @state() private bench?: Bench;
  @state() private wrong = '';
  /** an answer is on its way */
  @state() private sending = false;
  @state() private led = 0;
  /** the arm was opened, or its ball was moved by hand */
  @state() private touched = false;
  private shown = -1;
  /** the part of the setup on the screen, and the number of its first question */
  private kind = '';
  private fresh = -1;
  private light = Promise.resolve();

  static override styles = [base, form, css`
    :host { display: block; } h4 { font-size: 16px; margin: 16px 0 4px; } h4:focus { outline: none; } p { margin: 6px 0 12px; } .bad { color: var(--bad); }
    .answers { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0; } .answers button { white-space: normal; } .pick { display: flex; gap: 8px; align-items: center; } .pick input { flex: 1; }
    .check { display: flex; gap: 8px; align-items: baseline; margin: 12px 0; }
    .part { display: flex; gap: 14px; align-items: center; background: var(--night); color: var(--moon); border-radius: 10px; padding: 12px 14px; margin: 12px 0; }
    .part svg { flex: none; width: 64px; height: 64px; fill: none; stroke-width: 4; } .part p { margin: 2px 0 0; } .part strong { font-size: 18px; } .new { background: var(--moon); color: var(--night); border-radius: 6px; padding: 1px 7px; margin-right: 8px; font-size: 14px; font-weight: 700; }
    @media (prefers-reduced-motion: no-preference) { .part.changed { animation: in 1.2s ease-out; } @keyframes in { 0%, 50% { box-shadow: 0 0 0 6px var(--sand); transform: scale(1.02); } 100% { box-shadow: 0 0 0 0 transparent; transform: none; } } }`];

  override connectedCallback() { super.connectedCallback(); void this.follow(); }
  private async follow() {
    while (this.isConnected) {
      try { this.bench = await ask<Bench>('/bench'); if (this.wrong === LOST) this.wrong = ''; } catch { this.wrong = LOST; }
      await wait(this.bench?.busy ? 700 : 3000);
    }
  }
  private async send(path: string) {
    if (this.sending) return; this.sending = true; this.wrong = '';
    try { await tell(path); this.bench = await ask<Bench>('/bench'); } catch (e) { this.wrong = (e as Error).message; }
    this.sending = false;
  }
  private pick(led: number) {
    this.led = (led + 43) % 43; const mine = this.led;
    this.light = this.light.then(async () => { if (mine === this.led) await tell(`/bench/light?led=${mine}`).then(() => { this.wrong = ''; }, (e: Error) => { this.wrong = e.message; }); });
  }
  private async answer(is: string, no: number) { await this.light; await this.send(`/bench/answer?no=${no}&is=${is}`); }
  /** A question takes the place of the buttons before it, so the keyboard goes to it. */
  protected override updated(_: PropertyValues) {
    const b = this.bench; if (!b?.ask) { if (b && !b.busy) this.shown = -1; return; }
    if (b.no === this.shown) return; this.shown = b.no; if (b.ask === 'light') this.led = 0;
    this.renderRoot.querySelector<HTMLElement>('#question')?.focus();
  }

  /** Says what to look at, while the ball draws and while it waits for the answer. "New" stays until the first answer of that kind. */
  private lookAt(b: Bench) {
    const kind = b.ask || b.next, p = PARTS[kind]; if (!p) { this.kind = ''; return nothing; }
    if (kind !== this.kind) { this.fresh = this.kind ? b.ask ? b.no : b.no + 1 : -1; this.kind = kind; }
    const fresh = b.no <= this.fresh;
    return keyed(kind, html`<div class="part ${fresh ? 'changed' : ''}" role="status"><svg viewBox="0 0 64 64" aria-hidden="true">${p.drawing}</svg><div>${fresh ? html`<span class="new">New</span>` : nothing}<strong>${p.name}</strong><p>${p.look}</p></div></div>`);
  }
  private question(b: Bench) {
    const q = QUESTIONS[b.ask];
    return html`<h4 id="question" tabindex="-1">${q.title}</h4><p>${q.help}</p>
      ${b.ask === 'light' ? html`<div class="pick"><button aria-label="Back one light" @click=${() => this.pick(this.led - 1)}>Back</button><input type="range" min="0" max="42" .value=${String(this.led)} aria-label="Light" @input=${(e: Event) => this.pick(Number((e.target as HTMLInputElement).value))}><button aria-label="Next light" @click=${() => this.pick(this.led + 1)}>Next</button></div>` : nothing}
      <div class="answers">${q.answers.map(([is, text]) => html`<button class=${q.answers.length === 1 ? 'main' : ''} data-is=${is} ?disabled=${this.sending} @click=${() => this.answer(is, b.no)}>${text}</button>`)}</div>
      ${q.again ? html`<button class="plain" data-is="again" ?disabled=${this.sending} @click=${() => this.answer('again', b.no)}>Not sure, draw it again</button>` : nothing}`;
  }
  private begin(b: Bench) {
    const left = b.known && !this.touched;
    return html`<p>Do this once on a new table, after a repair, or when drawings are no longer centered. The ball draws smaller and smaller circles, and you say what you see. It takes about half an hour. Nothing moves until you answer, and Stop always works.</p>
      <p>Smooth the sand first, and stay with the table.</p>
      ${b.known ? html`<label class="check"><input type="checkbox" .checked=${this.touched} @change=${(e: Event) => { this.touched = (e.target as HTMLInputElement).checked; }}> The arm was taken apart or turned by hand since it last moved</label>` : nothing}
      <p>${left ? 'The table brings the ball out by itself.' : html`<strong>The ball has to be at least halfway out from the middle.</strong> If it is closer in, don't start: with the table off and open, turn the outer arm until the ball is out there.`}</p>
      <button id="begin" class="main" ?disabled=${this.sending} @click=${() => this.send(`/bench/setup?ball=${left ? 'left' : 'out'}`)}>${left ? 'Start' : 'It is at least halfway out. Start'}</button>`;
  }
  override render() {
    const b = this.bench;
    const now = !b ? 'Asking the table…' : b.busy ? (b.ask ? '' : `${b.doing || 'Moving'}…`) : b.result === 'done' ? 'Done. The table knows its middle, and the arm is unlocked.' : b.result === 'stopped' ? 'Stopped. Nothing was changed.' : b.result && b.result !== 'scanned' ? `It ended: ${b.result}.` : '';
    return html`<p role="status">${now}</p>${this.wrong ? html`<p class="bad" role="alert">${this.wrong}</p>` : nothing}
      ${b?.busy ? this.lookAt(b) : nothing}
      ${!b ? nothing : b.ask in QUESTIONS && b.ask ? this.question(b) : b.busy ? html`<p class="dim">${b.circles ? `Circle ${b.circles}. One takes about 40 seconds. If the ball leaves its circle, press Stop.` : 'Keep your eyes on the ball. If it leaves its circle, press Stop.'}</p>` : this.begin(b)}
      ${b?.busy ? html`<p><button id="stop-setup" @click=${() => this.send('/bench/stop')}>Stop the setup</button></p>` : nothing}`;
  }
}
const LOST = 'Lost touch with the table. Trying again.';
declare global { interface HTMLElementTagNameMap { 'arm-setup': ArmSetup } }
