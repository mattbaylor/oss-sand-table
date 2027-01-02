// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing, type TemplateResult } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { live } from 'lit/directives/live.js';
import '@thrl/ui/sand-wait';
import { sure } from '@thrl/ui/are-you-sure';
import { base } from '@thrl/ui/style';
import type { Firmware } from './install';
import type { Bench } from './setup';
import './setup';
import { ask, form, tell } from './table';
import { type Build, file, look, newer, notes, state as known, turn } from './updates';

interface Status { version?: string; build?: Build; state: string; fault: string; playing: string; reach?: number }
interface Wifi { joined: boolean; ssid: string; ip: string; trying: boolean; failed: boolean; setup: boolean }
interface Hook { name: string; url: string; last: string; seconds_ago: number }
interface Matter { homes: number; code?: string; open_seconds: number }
interface All { status: Status; wifi: Wifi; bench: Bench; keys: string[]; mayHook: string[]; hooks: Hook[]; matter?: Matter }
const WORKING = 'Working…';
const NAME = '[A-Za-z0-9_\\-]+';

/** What is set once and rarely looked at again. */
@customElement('table-settings')
export class TableSettings extends LitElement {
  @state() private all?: All;
  @state() private said = '';
  @state() private bad = false;
  @state() private nets: string[] = [];
  /** shown once, never again */
  @state() private newKey?: { key: string; fingerprint: string };
  @state() private newSecret?: string;
  private timer = 0;
  private slow = 0;

  static override styles = [base, form, css`
    :host { display: block; max-width: 720px; margin: 0 auto; padding: 18px; } details { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; margin-bottom: 10px; } summary { padding: 13px 16px; cursor: pointer; font-weight: 600; } summary small { color: var(--dim); font-weight: 400; margin-left: 8px; font-size: 14px; }
    details > div { padding: 0 16px 16px; } details details { background: none; margin: 16px 0 0; } summary > * { display: inline; margin: 0; font-size: 16px; font-weight: 600; } h4, #version h3 { font-size: 16px; margin: 20px 0 4px; } #install { margin-top: 8px; }
    summary { position: relative; padding-right: 54px; } .mark { position: absolute; right: 16px; top: calc(50% - 12px); width: 24px; height: 24px; stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; fill: none; } .good > summary .mark { stroke: #fff; } .good > summary circle { fill: var(--done); stroke: none; }
    details.bad { border: 2px solid var(--bad); color: inherit; } .bad > summary small { color: var(--bad); } .bad > summary circle { fill: var(--bad); stroke: none; } .bad > summary .mark { stroke: var(--panel); }
    .tell { position: sticky; top: var(--top, 0); z-index: 1; } .said { margin: 0 0 12px; padding: 11px 16px; border-radius: 10px; background: var(--button); border: 1px solid var(--edge); }`];

  override connectedCallback() { super.connectedCallback(); void this.load(); }
  override disconnectedCallback() { super.disconnectedCallback(); clearTimeout(this.timer); }
  private async load() {
    clearTimeout(this.timer);
    try {
      const status = await ask<Status>('/status'), wifi = await ask<Wifi>('/wifi'), bench = await ask<Bench>('/bench'), { keys, webhooks: mayHook } = await ask<{ keys: string[]; webhooks: string[] }>('/keys'), { hooks } = await ask<{ hooks: Hook[] }>('/hooks'), matter = await ask<Matter>('/matter').catch(() => undefined);
      this.all = { status, wifi, bench, keys, mayHook, hooks, matter };
    } catch (e) { this.say((e as Error).message, true); }
    if (this.isConnected) this.timer = window.setTimeout(() => this.load(), 3000);
  }
  private say(text: string, bad = false) { clearTimeout(this.slow); this.said = text; this.bad = bad; }
  private async do(f: () => Promise<unknown>, done = '') {
    this.say(''); this.slow = window.setTimeout(() => this.say(WORKING), 400);       /* at once, it would push the page down and let it jump back after most clicks */
    try { await f(); this.say(done); } catch (e) { this.say((e as Error).message, true); } void this.load();
  }
  private sent = (f: (d: Record<string, string>) => Promise<unknown>, done = '') => (e: Event) => { e.preventDefault(); const el = e.target as HTMLFormElement, d = Object.fromEntries([...new FormData(el)].map(([k, v]) => [k, String(v)])); void this.do(async () => { await f(d); el.reset(); }, done); };
  private scan = () => { if (!this.nets.length) void ask<string[]>('/wifi/scan').then((l) => { this.nets = l; }, () => {}); };
  private chosen = (e: Event) => { e.preventDefault(); this.install((e.target as HTMLFormElement).querySelector('input')!.files![0]!); };
  private install(what: Firmware) {
    void this.do(async () => {
      if ((await ask<Status>('/status')).playing) { if (!await sure({ title: 'Stop the drawing?', text: 'The table is drawing. Installing new firmware stops it.', yes: 'Stop and install', no: 'Keep drawing' })) throw new Error('Nothing was changed.'); await tell('/stop'); }
      this.dispatchEvent(new CustomEvent('install', { detail: what }));
    });
  }

  /** Down to the arm's setup, for a button that is further up or on another page. */
  async setup() {
    while (!this.all) { if (!this.isConnected) return; await new Promise((r) => setTimeout(r, 100)); } await this.updateComplete;
    const at = this.renderRoot.querySelector<HTMLDetailsElement>('#setup')!; at.open = true; at.parentElement!.closest('details')!.open = true; at.scrollIntoView({ block: 'start' }); at.querySelector('summary')!.focus({ preventScroll: true });
  }
  /** Down to the version, from the notice about a new one. */
  async version() {
    while (!this.all) { if (!this.isConnected) return; await new Promise((r) => setTimeout(r, 100)); } await this.updateComplete;
    const at = this.renderRoot.querySelector('#version')!.closest('details')!; at.open = true; at.scrollIntoView({ block: 'start' }); at.querySelector('summary')!.focus({ preventScroll: true });
  }
  /** `state`: a green check for what is set up and works, a red mark for what needs somebody. Nothing for what nobody has set up: that is no fault. */
  private group(title: string, note: string, state: '' | 'good' | 'bad', body: TemplateResult, open = false) {
    return html`<details class=${state} ?open=${open}><summary><h2>${title}</h2> <small>${note}</small>${state ? html`<span class="heard">, ${state === 'good' ? 'all good' : 'needs attention'}</span><svg class="mark" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12"/><path d=${state === 'good' ? 'M6.5 12.5l3.8 3.8L17.5 8.5' : 'M12 5.5v8M12 17.3v.2'}/></svg>` : nothing}</summary><div>${body}</div></details>`;
  }
  private wifi(w: Wifi) {
    return this.group('WiFi', w.joined ? w.ssid : w.trying ? `joining ${w.ssid}` : 'not joined', w.joined && !w.failed ? 'good' : w.trying ? '' : 'bad', html`
      <p>${w.trying ? `Joining ${w.ssid}…` : w.failed ? 'Could not join. Check the name and password.' : w.joined ? `The table is at https://sandtable.local or https://${w.ip}.` : 'The table is not on a network.'}</p>
      ${w.setup ? html`<form @submit=${this.sent((d) => tell('/wifi', { ssid: d.ssid, pass: d.pass }))}><label for="ssid">Network name</label><input id="ssid" name="ssid" list="nets" maxlength="32" required autocapitalize="none" autocorrect="off" @focus=${this.scan}><datalist id="nets">${this.nets.map((n) => html`<option value=${n}></option>`)}</datalist>
        <label for="pass">WiFi password</label><input id="pass" name="pass" type="password" maxlength="63" autocomplete="off"><button class="main">Join</button></form>` : html`<p class="dim">To change it, hold the table's button for 5 seconds, until the ring turns blue.</p>`}`, w.setup);
  }
  private arm(b: Bench, s: Status) {
    return this.group('Arm', s.fault ? 'stopped' : b.busy && b.step ? 'being set up' : b.unlocked ? 'ready' : 'locked', s.fault ? 'bad' : b.busy && b.step ? '' : b.unlocked ? 'good' : 'bad', html`
      ${b.unlocked ? html`${s.fault ? html`<p class="bad">${s.fault}</p>` : nothing}<p>The arm is unlocked, so the table can draw.</p>` : nothing}
      <div class="buttons"><button id="halt" @click=${() => this.do(() => tell('/bench/stop'), 'Stop sent.')}>Stop the arm</button><button id="lock" ?disabled=${b.busy} @click=${() => this.do(() => tell(`/bench/${b.unlocked ? 'lock' : 'unlock'}`))}>${b.unlocked ? 'Lock the arm' : 'Unlock the arm'}</button></div>
      ${s.reach ? html`<label for="reach">How far out drawings go</label><select id="reach" ?disabled=${!!s.playing} @change=${(e: Event) => this.do(() => tell(`/reach?percent=${(e.target as HTMLSelectElement).value}`), 'Saved.')}>
        ${[97, 98, 98.5, 99].map((p) => html`<option value=${p} ?selected=${s.reach === p}>${p}% of the arm's length</option>`)}</select><p class="dim">97% is the maker's own. Go up one step at a time, and watch the ball go once around the edge before the next.</p>` : nothing}
      <details id="setup" ?open=${!b.ready}><summary><h3>Set up the arm</h3></summary><div><arm-setup></arm-setup></div></details>`);
  }
  /** The tick shows at once. What the table answers next puts it right if it refused. */
  private allow(name: string, on: boolean) {
    this.all = { ...this.all!, mayHook: [...this.all!.mayHook.filter((n) => n !== name), ...(on ? [name] : [])] };
    void this.do(() => tell('/keys/allow', { name, webhooks: on }), 'Saved.');
  }
  private keys(l: string[], may: string[]) {
    return this.group('Keys for programs', l.length ? `${l.length} key${l.length > 1 ? 's' : ''}` : 'none', l.length ? 'good' : '', html`<p>A key lets one program, such as an AI companion, run the table. It can't change the password, WiFi, keys, version or arm lock.</p>
      <p>You can also let a key change the messages to other programs, further down this page. Its program can then have the table tell any address what it is drawing.</p>
      <p>An AI program that speaks MCP can use the table directly: address <code>https://sandtable.local/mcp</code>, with the key as its "Bearer" token. If it refuses the certificate, give it <a href="/sandtable.pem" download>this file</a> to trust.</p>
      ${l.map((name) => html`<div class="row"><span>${name}<br><label class="check"><input type="checkbox" aria-label="${name} may change messages" .checked=${live(may.includes(name))} @change=${(e: Event) => this.allow(name, (e.target as HTMLInputElement).checked)}> May change messages</label></span><button aria-label="Cancel key ${name}" @click=${async () => { if (await sure({ title: `Cancel the key ${name}?`, text: 'Its program can no longer use the table.', yes: 'Cancel the key', no: 'Keep it', bad: true })) void this.do(() => tell('/keys/remove', { name })); }}>Cancel key</button></div>`)}
      <form @submit=${this.sent(async (d) => { this.newKey = await tell('/keys/add', { name: d.name, webhooks: !!d.webhooks }); })}><label for="key">Name for a new key</label><input id="key" name="name" maxlength="16" pattern=${NAME} required autocapitalize="none"><label class="check"><input type="checkbox" name="webhooks"> May change messages to other programs</label><button>Make a key</button></form>
      ${this.newKey ? html`<p>Shown only once. Key: <code>${this.newKey.key}</code> Certificate fingerprint: <code>${this.newKey.fingerprint}</code></p>` : nothing}`);
  }
  private home(m: Matter) {
    return this.group('Smart home', m.homes ? 'paired' : 'not paired', m.homes ? 'good' : '', html`<p>The ring can join Home Assistant, Google Home or Alexa as a color light, through Matter.</p>${m.code ? html`<p>In the home's app, add a Matter device and type this code: <strong>${m.code}</strong>. It works for ${Math.ceil(m.open_seconds / 60)} more minutes.</p>` : nothing}
      <div class="buttons"><button @click=${() => this.do(() => tell(m.code ? '/matter/close' : '/matter/open'))}>${m.code ? 'Stop pairing' : 'Pair with a home'}</button>${m.homes ? html`<button @click=${async () => { if (await sure({ title: 'Leave every home?', text: 'Every smart home loses the light. To get it back, pair again.', yes: 'Leave them', no: 'Stay', bad: true })) void this.do(() => tell('/matter/forget')); }}>Leave every home</button>` : nothing}</div>`);
  }
  private hooks(l: Hook[]) {
    const ago = (h: Hook) => (h.last ? `Last message: ${h.last}, ${h.seconds_ago < 90 ? `${h.seconds_ago} seconds` : `${Math.round(h.seconds_ago / 60)} minutes`} ago.` : 'Nothing sent yet.');
    const failed = l.filter((h) => h.last && h.last !== 'delivered');
    return this.group('Messages to other programs', failed.length ? (l.length > 1 ? `the last one to ${failed[0].name} failed` : 'the last one failed') : l.length ? `${l.length} set up` : 'none', failed.length ? 'bad' : l.some((h) => h.last) ? 'good' : '', html`<p>The table can tell a program, such as Home Assistant, when a drawing starts, finishes, pauses or stops, and when something is wrong. These messages are also called webhooks.</p>
      ${l.map((h) => html`<div class="row"><span>${h.name}: ${h.url}<br><small class="dim">${ago(h)}</small></span><button aria-label="Test ${h.name}" @click=${() => this.do(() => tell('/hooks/test', { name: h.name }), 'Test sent.')}>Test</button><button aria-label="Remove ${h.name}" @click=${() => this.do(() => tell('/hooks/remove', { name: h.name }))}>Remove</button></div>`)}
      <form @submit=${this.sent(async (d) => { this.newSecret = (await tell<{ secret: string }>('/hooks/add', { name: d.name, url: d.url })).secret; })}><label for="hook">Name</label><input id="hook" name="name" maxlength="16" pattern=${NAME} required autocapitalize="none"><label for="url">Address, starting with http:// or https://</label><input id="url" name="url" maxlength="159" pattern="https?://.+" required autocapitalize="none" autocorrect="off" inputmode="url"><button>Add</button></form>
      ${this.newSecret ? html`<p>Shown only once. The program can check that a message came from this table with the secret <code>${this.newSecret}</code></p>` : nothing}`);
  }
  /** What the table runs, whether there is something newer, and how it gets there. */
  private firmware(s?: Status) {
    const { on, answered, newest } = known(), own = s?.build !== 'emulator', is = own && newest && s ? newer(newest.version, s.version) : undefined, get = is && file(newest!, s!.build), day = newest?.published ? `, since ${new Date(newest.published).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}` : '';
    const ago = (t: number) => { const h = Math.max(0, Date.now() - t) / 3600000; return h < 1 ? 'less than an hour ago' : h < 24 ? `${Math.round(h)} hour${Math.round(h) > 1 ? 's' : ''} ago` : `on ${new Date(t).toLocaleDateString()}`; };
    return this.group('Version', `${s?.version ?? ''}${is ? `, ${newest!.version} is out` : ''}`, s?.version && !is ? 'good' : '', html`<div id="version">${s?.version ? html`<p>The table runs version ${s.version}.</p>` : nothing}
      ${is ? html`<p><strong>Version ${newest!.version} is out${day}.</strong> <a href=${notes(newest!)} target="_blank" rel="noopener noreferrer">What is new in it</a> opens on GitHub. Read it first.</p>
        ${get ? html`<button id="install" class="main" @click=${() => this.install(newest!.version)}>Install version ${newest!.version}</button><p>The table gets it from GitHub by itself and restarts. That takes a minute or two, and nothing may move the arm meanwhile. Your drawings and settings stay.</p>
          <p class="dim">Is the table not on the internet? <a href=${get.url} rel="noreferrer">Download ${get.name}</a>, and choose that file below.</p>` : html`<p>The update file is on that page.</p>`}` : nothing}
      <form @submit=${this.chosen}><label for="bin">Program file</label><input id="bin" type="file" accept=".bin" required><button>Update the table</button></form><p>If a new version doesn't stay up for half a minute, the table goes back to the one before.</p>
      ${own ? html`<h3>New versions</h3><p>${!answered ? 'This browser hasn\'t looked yet.' : html`Looked ${ago(answered)}. ${is ? nothing : is === false ? 'There is nothing newer.' : newest ? html`The newest release is <a href=${notes(newest)} target="_blank" rel="noopener noreferrer">${newest.version}</a>. This table's version has no number to compare it with.` : nothing}`}</p>
        <label class="check"><input id="daily" type="checkbox" .checked=${live(on)} @change=${(e: Event) => { turn((e.target as HTMLInputElement).checked); this.say('Saved.'); this.requestUpdate(); }}> Look for a new version once a day</label><p class="dim">Your browser asks GitHub, and GitHub sees your internet address, as with any page you open. The table itself asks nobody, and installs only when you press Install. This setting is for this browser only.</p>
        <button id="look" @click=${() => this.do(look, 'Looked.')}>Look now</button>` : html`<p class="dim">This is the emulated table. It gets a new version with its container, not here.</p>`}
      <p><a href="/log" target="_blank" rel="noopener">The table's log</a> opens in a new tab. It helps to find out why something went wrong. It names your WiFi network, so look before you share it.</p></div>`);
  }
  override render() {
    const a = this.all;
    return html`<h1 class="heard">Settings</h1><div class="tell" role="status">${this.said ? html`<p class="said wait ${this.bad ? 'bad' : ''}">${this.said === WORKING ? html`<sand-wait></sand-wait>` : nothing}${this.said}</p>` : nothing}</div>
      ${a ? html`${this.wifi(a.wifi)}${this.arm(a.bench, a.status)}${this.keys(a.keys, a.mayHook)}${a.matter ? this.home(a.matter) : nothing}${this.hooks(a.hooks)}` : html`<p class="dim wait"><sand-wait></sand-wait>Asking the table…</p>`}
      ${this.firmware(a?.status)}
      ${this.group('Sign-in', a ? 'password set' : '', a ? 'good' : '', html`<div class="buttons"><button @click=${() => this.dispatchEvent(new Event('password'))}>Change password</button><button @click=${() => this.do(async () => { await tell('/logout'); window.dispatchEvent(new Event('signed-out')); })}>Sign out</button></div>`)}`;
  }
}
declare global { interface HTMLElementTagNameMap { 'table-settings': TableSettings } }
