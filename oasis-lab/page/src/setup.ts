// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing, svg, type PropertyValues, type TemplateResult } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { customElement, state } from 'lit/decorators.js';
import { base } from '@thrl/ui/style';
import { ask, form, tell } from './table';

/** What GET /bench says. The table does the setup and asks; this page only shows its question and sends the answer. */
export interface Bench { unlocked: boolean; ready: boolean; once: boolean; busy: boolean; sensor: boolean; known: boolean; let_go: number; fold: number; ask: string; no: number; step: number; circles: number; quick: boolean; doing: string; result: string }
interface Question { title: string; help: string; answers: [string, string][]; again?: boolean }
const yesNo = (yes: string, no: string): [string, string][] => [['yes', yes], ['no', no]];
const QUESTIONS: Record<string, Question> = {
  light: { title: 'Which light is nearest the ball?', help: 'One light on the ring is pink. Move it until it is the one nearest the ball.', answers: [['yes', 'This is the nearest']] },
  together: { title: 'Did the light stay with the ball?', help: 'Both should have gone round in the same direction, by the same amount. The light may be one place off.', answers: yesNo('Yes, together', 'No') },
  distance: { title: 'Is the ball as far from the edge as before?', help: 'The line it drew should follow the ring. It should not come closer to the middle or go further out.', answers: yesNo('Yes, the same', 'No') },
  closer: { title: 'Did the ball come closer to the middle?', help: 'It rolled a little way, about 6 mm.', answers: yesNo('Yes, closer', 'No') },
  roll: { title: 'Tap when the ball is in the middle', help: 'It rolls by itself, slowly. It stops when you tap. It only has to look right: the circles after this find the exact place. If it stops before the middle, just wait.', answers: [['there', 'It is in the middle']] },
  pair: { title: 'Which of the last two circles is bigger?', help: 'The newest circle has the color that the light has now. Compare it with the one the ball drew before it.', answers: [['yellow2', 'Yellow, at least twice as big'], ['yellow', 'Yellow, a little'], ['same', 'They look the same'], ['blue', 'Blue, a little'], ['blue2', 'Blue, at least twice as big']], again: true },
  still: { title: 'Did the ball stay in one place?', help: 'It may turn, but it should not draw a circle you can see.', answers: yesNo('Yes, it stayed', 'No, it drew a circle'), again: true },
  middle: { title: 'Is the ball in the middle, and did it stay there?', help: 'This is where every drawing will count from.', answers: yesNo('Yes', 'No') },
};
interface Step { name: string; look: string; drawing?: TemplateResult }
/** The steps, as motion.c counts them from 1. The ring beside the ball has the same colors: show() there.  */
const STEPS: Step[] = [
  { name: 'The light by the ball', look: 'Move the pink light until it is the one nearest the ball.' },
  { name: 'A short move', look: 'The ball goes an eighth of the way round. The light should stay with it.' },
  { name: 'The first circle', look: 'In two halves. The ball should keep its distance, and the light should stay with it.' },
  { name: 'To the middle', look: 'The ball rolls inwards, and you say when it is there. Then it draws circles, yellow and blue in turn. Compare the last two.', drawing: svg`<circle cx="32" cy="32" r="25" stroke="#ffaa00"/><circle cx="32" cy="32" r="14" stroke="#4d9dff"/>` },
  { name: 'Until the ball stands still', look: 'With a green light. The ball tries a few places close to the middle.', drawing: svg`<circle cx="32" cy="32" r="7" stroke="#3ddc68" fill="#3ddc68"/>` },
  { name: 'Until it just moves', look: 'A little further out, then a little further in. The middle is halfway.', drawing: svg`<circle cx="32" cy="32" r="7" stroke="#3ddc68" fill="#3ddc68"/><path d="M14 32H4m46 0h10" stroke="#3ddc68"/>` },
  { name: 'Past the middle and back', look: 'The ball goes about 14 mm past the middle, the last bit in tiny steps, and comes back. Then the table checks itself.' },
];
/** Where the sensor is known to respond to the elbow, it finds the middle, and step 6 is left out. */
const QUICK: Record<number, Step> = {
  4: { name: 'To the sensor and back', look: 'The ball rolls in, and about 14 mm past the middle. There the sensor responds. If the ball goes clearly further than 15 mm past the middle, press Stop: the sensor may not work, and going on could damage the table.' },
  5: { name: 'The middle', look: 'With a green light. The ball comes back to the middle and turns there.', drawing: STEPS[4]?.drawing },
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The first setup: the ball rolls to the middle and draws circles there, and the person says what they see. */
@customElement('arm-setup')
export class ArmSetup extends LitElement {
  @state() private bench?: Bench;
  @state() private wrong = '';
  /** an answer is on its way */
  @state() private sending = false;
  @state() private led = 0;
  /** the arm was repaired, or something pushed it */
  @state() private touched = false;
  @state() private halfway = false;
  private shown = -1;
  /** the step on the screen, and whether it changed while the page was open */
  private step = 0;
  private moved = false;
  private light = Promise.resolve();

  static override styles = [base, form, css`
    :host { display: block; } h4 { font-size: 16px; margin: 16px 0 4px; } h4:focus { outline: none; } p { margin: 6px 0 12px; } .bad { color: var(--bad); }
    .answers { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0; } .answers button { white-space: normal; } .pick { display: flex; gap: 8px; align-items: center; } .pick input { flex: 1; }
    .check { display: flex; gap: 8px; align-items: baseline; margin: 12px 0; }
    .steps { list-style: none; margin: 12px 0; padding: 0; } .steps li { display: flex; gap: 12px; align-items: center; padding: 5px 12px; color: var(--dim); } .steps li > div { flex: 1; } .steps strong { font-weight: 600; }
    .number, .steps .check { flex: none; width: 32px; height: 32px; box-sizing: border-box; border-radius: 50%; } .number { display: grid; place-items: center; border: 1px solid var(--edge); font-size: 15px; }
    .steps .check { display: block; margin: 0; padding: 5px; background: var(--done); fill: none; stroke: #fff; stroke-width: 3.5; stroke-linecap: round; stroke-linejoin: round; } .steps .done { color: var(--text); }
    .steps .now { background: var(--night); color: var(--moon); border-radius: 10px; padding: 12px; margin: 6px 0; } .now strong { font-size: 18px; font-weight: 700; } .now p { margin: 2px 0 0; } .now .number { background: var(--moon); color: var(--night); font-weight: 700; } .look { flex: none; width: 64px; height: 64px; fill: none; stroke-width: 4; }
    @media (prefers-reduced-motion: no-preference) { .done.changed .check, .now.changed { animation: in .9s ease-out; } @keyframes in { 0% { transform: scale(.9); box-shadow: 0 0 0 0 var(--done); } 40% { transform: scale(1.03); box-shadow: 0 0 0 7px var(--done); } 100% { transform: none; box-shadow: 0 0 0 0 transparent; } } }`];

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

  /** The steps: a check on what is done, and for the one that runs, what to look at. It says so already while the ball draws. */
  private steps(b: Bench) {
    if (b.step !== this.step) { this.moved = this.step > 0 && b.step > 0; this.step = b.step; }
    return html`<p class="heard" role="status">${this.moved && b.step > 1 ? `Step ${b.step - (b.quick && b.step === 7 ? 2 : 1)} is done. ` : ''}Step ${b.quick && b.step === 7 ? 6 : b.step} of ${STEPS.length - (b.quick ? 1 : 0)}: ${(b.quick && QUICK[b.step] || STEPS[b.step - 1])?.name}</p>
      <ol class="steps">${STEPS.map((all, i) => { const n = i + 1, s = b.quick && QUICK[n] || all, state = n < b.step ? 'done' : n === b.step ? 'now' : 'later', { look, drawing } = s; if (b.quick && n === 6) return nothing;
        return keyed(`${n}${state}`, html`<li class="${state} ${this.moved && (n === b.step || n === b.step - 1 || b.quick && b.step === 7 && n === 5) ? 'changed' : ''}" aria-current=${state === 'now' ? 'step' : 'false'}>
          ${state === 'done' ? html`<svg class="check" viewBox="0 0 24 24" role="img" aria-label="Done"><path d="M4 13l5.5 5.5L20 6"/></svg>` : html`<span class="number">${b.quick && n === 7 ? 6 : n}</span>`}
          <div><strong>${s.name}</strong>${state === 'now' ? html`<p>${look}</p>` : nothing}</div>${state === 'now' && drawing ? html`<svg class="look" viewBox="0 0 64 64" aria-hidden="true">${drawing}</svg>` : nothing}</li>`); })}</ol>`;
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
    return html`<p>Do this once on a new table, after a repair, or when drawings are no longer centered. ${b.quick ? 'The ball rolls past the middle until the sensor responds, comes back, and turns in the middle. You say whether it stays there. It takes about five minutes.' : 'The ball rolls to the middle and draws about 24 circles, and you say what you see. It takes about half an hour.'} Nothing moves until you answer, and Stop always works.</p>
      <p>Smooth the sand first, and stay with the table.</p>
      ${b.known ? html`<label class="check"><input type="checkbox" .checked=${this.touched} @change=${(e: Event) => { this.touched = (e.target as HTMLInputElement).checked; }}> The arm was repaired or pushed out of place since it last moved</label>` : nothing}
      <p>${left || b.once ? 'The table brings the ball out by itself. It rolls outwards then. If it rolls towards the middle instead, press Stop.' : html`<strong>The ball has to be at least halfway out from the middle.</strong> If it is closer in, don't start: this firmware can't tell yet which way is out on your table. Put the table's own firmware back, let a drawing leave the ball near the rim, and install this one again.`}</p>
      ${left || b.once ? html`<button id=${left ? 'begin' : 'begin-near'} class="main" ?disabled=${this.sending} @click=${() => this.send(`/bench/setup?ball=${left ? 'left' : 'near'}`)}>Bring the ball out and start</button>` : nothing}
      ${left ? nothing : html`<label class="check"><input id="halfway" type="checkbox" .checked=${this.halfway} @change=${(e: Event) => { this.halfway = (e.target as HTMLInputElement).checked; }}> I can see that the ball is at least halfway out</label>
      <button id="begin" class=${b.once ? '' : 'main'} ?disabled=${this.sending || !this.halfway} @click=${() => this.send('/bench/setup?ball=out')}>Start from where the ball is</button>`}`;
  }
  override render() {
    const b = this.bench;
    const now = !b ? 'Asking the table…' : b.busy ? (b.ask ? '' : `${b.doing || 'Moving'}…`) : b.result === 'done' ? 'Done. The table knows its middle, and the arm is unlocked.' : b.result === 'stopped' ? 'Stopped. Nothing was changed.' : b.result && b.result !== 'scanned' ? `It ended: ${b.result}.` : '';
    return html`<p role="status">${now}</p>${this.wrong ? html`<p class="bad" role="alert">${this.wrong}</p>` : nothing}
      ${!b ? nothing : b.ask in QUESTIONS && b.ask ? this.question(b) : b.busy ? html`<p class="dim">${b.circles ? `Circle ${b.circles}${b.quick ? ' of about 3' : ''}. One takes about 40 seconds. If the ball leaves its circle, press Stop.` : 'Keep your eyes on the ball. If it leaves its circle, press Stop.'}</p>` : this.begin(b)}
      ${b?.busy ? html`<p><button id="stop-setup" @click=${() => this.send('/bench/stop')}>Stop the setup</button></p>` : nothing}
      ${b?.busy ? this.steps(b) : nothing}`;
  }
}
const LOST = 'Lost touch with the table. Trying again.';
declare global { interface HTMLElementTagNameMap { 'arm-setup': ArmSetup } }
