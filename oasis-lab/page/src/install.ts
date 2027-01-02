// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import '@thrl/ui/sand-wait';
import { base } from '@thrl/ui/style';
import { ask, call, form } from './table';

interface Status { version?: string }
/** New firmware: a file that the owner chose, or the number of a release that the table gets from GitHub by itself. */
export type Firmware = File | string;
const STAGES = ['Sending it to the table', 'Checking it', 'Restarting the table', 'Trying it out for half a minute'];
/** The table keeps a new version once it has run this long without a crash (api.c, settled), and a little more to be sure. Else it goes back to the one before. */
const TRIED = 33;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Every program file carries its version at the same place: esp_app_desc_t, after the headers. */
const inside = async (f: File) => { const b = new Uint8Array(await f.slice(48, 80).arrayBuffer()), end = b.indexOf(0); return new TextDecoder().decode(end < 0 ? b : b.subarray(0, end)); };
const named = (v: string | undefined) => (v && /^[\x21-\x7e]+$/.test(v) ? `version ${v}` : 'a version without a number');

/** The connection broke off while the table was getting the file. It notices that only after a while, so it may go on and install it. */
class Lost extends Error {}

/** New firmware goes on the table. Nothing else is on the page meanwhile, and at the end it says what the table runs now. */
@customElement('new-version')
export class NewVersion extends LitElement {
  @property({ attribute: false }) file!: Firmware;
  /** the table has forgotten who was signed in, and only tells its version to its owner */
  @property({ type: Boolean }) locked = false;
  @state() private stage = 0;
  @state() private sent = 0;
  @state() private late = false;
  @state() private left = 0;
  @state() private end?: { good: boolean; title: string; text: string };
  private want = '';
  private restarts = 0;

  static override styles = [base, form, css`
    :host { display: block; max-width: 620px; margin: 5vh auto 0; padding: 0 18px 18px; } section { background: var(--panel); border: 3px solid var(--sand); border-radius: 14px; padding: 22px; } section.bad { border-color: var(--bad); color: inherit; }
    .head { display: flex; align-items: center; gap: 18px; } .head sand-wait, .head svg { width: 84px; flex: none; } h1 { font-size: 25px; line-height: 1.2; margin: 0; overflow-wrap: anywhere; } h1:focus { outline: none; }
    ol { list-style: none; margin: 18px 0 0; padding: 0; } li { display: flex; align-items: center; gap: 12px; padding: 7px 0; color: var(--dim); } li.now { color: var(--text); font-weight: 600; } li.done { color: var(--text); } li > div { flex: 1; }
    i { flex: none; width: 30px; height: 30px; display: grid; place-items: center; border: 1px solid var(--edge); border-radius: 50%; font-style: normal; font-size: 15px; } .now i { background: var(--sand); color: var(--ink); border-color: var(--sand); } .done i { background: var(--done); color: #fff; border-color: var(--done); }
    .bar { background: var(--field); border: 1px solid var(--edge); height: 12px; border-radius: 6px; overflow: hidden; margin-top: 6px; } .bar b { display: block; height: 100%; background: var(--sand); forced-color-adjust: none; } button { margin-top: 14px; }`];

  override connectedCallback() { super.connectedCallback(); window.addEventListener('beforeunload', this.stay); void this.updateComplete.then(() => this.renderRoot.querySelector('h1')?.focus()); void this.go(); }
  override disconnectedCallback() { super.disconnectedCallback(); window.removeEventListener('beforeunload', this.stay); }
  private stay = (e: Event) => { if (!this.end && this.stage < 2) e.preventDefault(); };

  /** The table says how far it is, a line at a time, and the last line says how it went. */
  private async fetch(version: string) {
    const r = (await call('POST', `/update?version=${version}`)).body!.getReader(), text = new TextDecoder(); let rest = '', over = false;
    try {
      for (let x = await r.read(); !x.done; x = await r.read()) {
        const lines = (rest + text.decode(x.value, { stream: true })).split('\n'); rest = lines.pop()!;
        for (const l of lines) { const j = JSON.parse(l) as { got?: number; of?: number; ok?: boolean; error?: string }; if (j.error) throw new Error(`The table said: ${j.error}.`); if (j.ok) over = true; else if (j.of! > 0) { this.sent = j.got! / j.of!; if (this.sent >= 1) this.stage = 1; } }
      }
    } catch (e) { if (e instanceof Error && e.message.startsWith('The table said')) throw e; }      // the connection broke off
    if (!over && this.sent < 1) throw new Lost();      // when all of it was there, the answer may have got lost while the table restarts
  }
  private send(file: File) {
    return new Promise<void>((done, no) => {
      const x = new XMLHttpRequest(); x.open('PUT', '/update');
      x.upload.onprogress = (e) => { this.sent = e.loaded / e.total; if (e.loaded === e.total) this.stage = 1; }; x.upload.onload = () => { this.stage = 1; };
      x.onload = () => { if (x.status === 200) { done(); return; } let why = ''; try { why = (JSON.parse(x.responseText) as { error: string }).error; } catch { /* no words from the table */ } no(new Error(why ? `The table said: ${why}.` : `The table answered ${x.status}.`)); };
      x.onerror = () => { if (this.stage) done(); else no(new Error('The connection broke off.')); };     // when all of it was sent, the answer may have got lost while the table restarts
      x.send(file);
    });
  }
  private async go() {
    const was = await ask<Status>('/status').then((s) => s.version, () => undefined); const f = this.file; this.want = typeof f === 'string' ? f : await inside(f);
    try { await (typeof f === 'string' ? this.fetch(f) : this.send(f)); } catch (e) { this.end = e instanceof Lost ? { good: false, title: 'The connection to the table broke off', text: 'It may still be installing the new version. Wait two minutes, then look under Settings, Version, to see what it runs.' } : { good: false, title: 'The new version is not on the table', text: `${(e as Error).message} Nothing was changed${was ? `: the table still runs version ${was}` : ''}.` }; return; }
    this.stage = 2; const from = Date.now(); await wait(2500);
    for (let gone = false, back = 0, again = true; ;) {
      await wait(1000); this.late = this.stage === 2 && Date.now() - from > 60000; let s: Status;
      try {
        const { access } = await ask<{ access: string }>('/session', AbortSignal.timeout(5000)); if (!this.isConnected) return;
        /* A restart signs everyone out. So the first "none" is the sign of it, and one after signing in means that it restarted again. */
        if (access === 'none') { gone = true; if (again) { back = Date.now(); this.restarts++; } again = false; this.stage = 3; if (!this.locked) this.dispatchEvent(new Event('sign-in')); continue; }
        again = true; s = await ask<Status>('/status', AbortSignal.timeout(5000));
      } catch { gone = true; again = true; continue; }
      if (!gone) { if (Date.now() - from < 30000) continue; this.end = { good: false, title: 'The table did not restart', text: 'Unplug it, plug it in again, and look here under Settings, Version.' }; return; }
      back ||= Date.now(); this.stage = 3; this.left = Math.max(0, TRIED - Math.round((Date.now() - back) / 1000)); if (this.left) continue;
      this.end = s.version === undefined ? { good: true, title: 'The table is back', text: `It runs, but this version is too old to say its number. The new one was ${named(this.want)}.` }
        : s.version === this.want ? { good: true, title: `Your table now runs ${named(s.version)}`, text: this.restarts > 1 ? 'It restarted once more on the way, and has stayed up since.' : was && was !== s.version ? `Before, it ran version ${was}.` : 'It started well and stayed up.' }
          : { good: false, title: `The table went back to ${named(s.version)}`, text: `The new one, ${named(this.want)}, didn't stay up for half a minute. The table works as before.` };
      return;
    }
  }
  private named(i: number) { return !i && typeof this.file === 'string' ? 'The table gets it from GitHub' : STAGES[i]!; }
  private note(i: number) {
    if (i === 0) return html`<div class="bar" role="progressbar" aria-label=${typeof this.file === 'string' ? 'Fetched' : 'Sent'} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(this.sent * 100)}><b style="width:${this.sent * 100}%"></b></div>`;
    if (i === 2 && this.late) return html`<p class="bad" role="alert">It hasn't come back yet. Look at it: if the ring is dark, unplug the table, wait ten seconds and plug it in again. If the new version can't start, it goes back to the one before by itself. This page keeps looking for it.</p>`;
    return i !== 3 ? nothing : html`<p class="dim">${this.locked ? 'It is back. Sign in below, and it says which version it runs.' : this.left ? `It is back. About ${this.left} more seconds. If it crashes, it goes back to the version before.` : 'Looking for the table…'}</p>`;
  }
  override render() {
    const e = this.end, title = e?.title ?? `Installing ${this.want ? named(this.want) : 'new firmware'}`;
    return html`<section class=${e && !e.good ? 'bad' : ''}><div class="head">${e ? e.good ? html`<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="var(--done)"/><path d="M6 12.5l4 4L18 8" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>` : nothing : html`<sand-wait></sand-wait>`}
        <div><h1 tabindex="-1">${title}</h1><p>${e ? e.text : this.stage < 3 ? html`<strong>Don't unplug the table.</strong> This takes about a minute.` : 'Almost there.'}</p></div></div>
      <p class="heard" role="status">${e ? `${e.title}. ${e.text}` : `Step ${this.stage + 1} of ${STAGES.length}: ${this.named(this.stage)}`}</p>
      ${e ? html`<button class="main" @click=${() => { if (e.good) { history.replaceState(null, '', '/'); location.reload(); } else this.dispatchEvent(new Event('closed')); }}>${e.good ? 'Open the table\'s page' : 'Back to Settings'}</button>`
        : html`<ol>${STAGES.map((_, i) => html`<li class=${i < this.stage ? 'done' : i === this.stage ? 'now' : ''} aria-current=${i === this.stage ? 'step' : nothing}><i aria-hidden="true">${i < this.stage ? '✓' : i + 1}</i><div>${this.named(i)}${i === this.stage ? this.note(i) : nothing}</div></li>`)}</ol>`}</section>`;
  }
}
declare global { interface HTMLElementTagNameMap { 'new-version': NewVersion } }
