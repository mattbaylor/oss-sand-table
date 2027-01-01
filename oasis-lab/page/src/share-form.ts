// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { nice, words, type Words } from '@thrl/core/drawing';
import { licenseOf, LICENSES } from '@thrl/core/licenses';
import { askCode, Refused, sendIn, signedIn, signIn, signOut, type Code, type Pass, type Sent } from '@thrl/core/send';
import { DIRECTORY, labelled, LISTED, SEND_IN, sharedName, wrong, type Said } from '@thrl/core/share';
import { base } from '@thrl/ui/style';
import '@thrl/ui/sand-wait';
import '@thrl/ui/tag-field';
import type { TagField } from '@thrl/ui/tag-field';
import { form } from './table';

type Step = { at: 'form' } | { at: 'code'; code?: Code } | { at: 'sending' } | { at: 'sent'; sent: Sent } | { at: 'failed'; why: Refused };
type Way = 'github' | 'open';

/** Sends one drawing in to the directory on thrl.ing, with the words it needs. The browser does it, not the table, and the table never sees anybody's GitHub sign-in. */
@customElement('share-form')
export class ShareForm extends LitElement {
  /** the file's name on the table */
  @property() file = '';
  /** what is in it */
  @property() text = '';
  @state() private had: Words = { tags: [] };
  @state() private problems: string[] = [];
  @state() private step: Step = { at: 'form' };
  @state() private me?: Pass = signedIn();
  /** the code is in the clipboard */
  @state() private copied = false;
  private ready?: { name: string; text: string; way: Way; title: string; by: string };
  private stop?: AbortController;

  static override styles = [base, form, css`
    fieldset { border: 0; margin: 14px 0 0; padding: 0; } legend { padding: 0; margin-bottom: 4px; } .pick { display: flex; gap: 10px; align-items: flex-start; margin: 0; padding: 8px 0; border-top: 1px solid var(--line); cursor: pointer; } .pick input { flex: none; width: 18px; height: 18px; margin: 3px 0 0; accent-color: var(--sand); } .pick small { display: block; color: var(--dim); }
    tag-field { margin-top: 12px; } .mine { border-bottom: 1px solid var(--line); margin-top: 14px; } ul { padding-left: 22px; margin: 10px 0; } li { margin: 6px 0; overflow-wrap: anywhere; } a.button { display: inline-flex; align-items: center; text-decoration: none; color: var(--text); } a.button:hover { background: var(--hover); } a.button.main { background: var(--sand); border-color: var(--sand); color: var(--ink); font-weight: 600; } a.button.main:hover { background: var(--sand-hover); } #next:focus { outline: none; } h3 { margin: 4px 0 8px; } [hidden] { display: none; }
    .ways { margin-top: 18px; } .ways button { width: 100%; min-height: 46px; margin: 0; white-space: normal; } .ways > small { display: block; margin: 6px 2px 14px; color: var(--dim); } .ways .who { display: flex; align-items: center; justify-content: space-between; margin: 4px 2px 10px; color: var(--dim); } .ways .who button { width: auto; min-height: 42px; }
    .code { font: 700 clamp(26px, 9vw, 38px)/1 ui-monospace, Menlo, Consolas, monospace; letter-spacing: .08em; text-align: center; background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 22px 8px; margin: 14px 0; user-select: all; } .wait { margin-top: 16px; }
    .ok { display: flex; align-items: center; gap: 12px; font-size: 20px; } .ok span { flex: none; width: 34px; height: 34px; border-radius: 50%; background: var(--done); color: #fff; display: grid; place-items: center; }`];

  override willUpdate(was: PropertyValues<this>) { if (was.has('text')) { this.had = words(this.text); this.step = { at: 'form' }; this.problems = []; } }
  override disconnectedCallback() { super.disconnectedCallback(); this.stop?.abort(); }
  /** The next thing to see, with the keyboard on its headline. */
  private async go(step: Step) { this.step = step; await this.updateComplete; this.renderRoot.querySelector<HTMLElement>('#next')?.focus(); }
  private async tell(problems: string[]) { this.step = { at: 'form' }; this.problems = problems; await this.updateComplete; this.renderRoot.querySelector<HTMLElement>('#problems')!.focus(); }
  private share(e: SubmitEvent) {
    e.preventDefault(); const f = e.target as HTMLFormElement, d = Object.fromEntries([...new FormData(f)].map(([k, v]) => [k, String(v)]));
    const field = this.renderRoot.querySelector<TagField>('tag-field')!; field.take();
    const said: Said = { title: d.title, by: d.by, about: d.about, tags: field.value, license: d.license ?? '' }, text = labelled(this.text, said), problems = wrong(said, text);
    if (!d.mine) problems.push('Share only what you made, or what its license lets you share. Tick the box if that is so.');
    if (problems.length) { void this.tell(problems); return; }
    this.problems = []; this.ready = { name: sharedName(this.file), text, way: (e.submitter as HTMLButtonElement | null)?.value === 'open' ? 'open' : 'github', title: said.title.trim(), by: said.by.trim() }; void this.send();
  }
  private async send() {
    const r = this.ready!, mine = (this.stop?.abort(), this.stop = new AbortController());
    try {
      if (r.way === 'github' && !(this.me = signedIn() ?? this.me)) {
        this.copied = false; await this.go({ at: 'code' }); const code = await askCode(); if (mine.signal.aborted) return; await this.go({ at: 'code', code });
        const me = await signIn(code, mine.signal); if (!me || mine.signal.aborted) return; this.me = me;
      }
      await this.go({ at: 'sending' }); const sent = await sendIn(r.name, r.text, r.way === 'github' ? this.me!.pass : undefined); if (this.stop === mine) await this.go({ at: 'sent', sent });
    } catch (e) {
      if (this.stop !== mine || mine.signal.aborted) return; const why = e instanceof Refused ? e : new Refused(0, 'Something went wrong on this page.');
      if (why.status === 401) { this.leave(); void this.send(); return; }      // the sign-in ran out: once more, from the code on
      if (why.problems.length) await this.tell([why.message, ...why.problems.map((p) => `${p[0].toUpperCase()}${p.slice(1)}.`)]); else await this.go({ at: 'failed', why });
    }
  }
  private leave = () => { signOut(); this.me = undefined; };
  private back = () => { this.stop?.abort(); void this.go({ at: 'form' }); };
  /** The link opens GitHub by itself. Copying has to begin before this page is left. */
  private copy = (c: Code) => { navigator.clipboard?.writeText(c.code).then(() => { this.copied = true; }, () => { /* it can be read and typed */ }); };
  private save = () => { const a = document.createElement('a'), url = URL.createObjectURL(new Blob([this.ready!.text], { type: 'text/plain' })); a.href = url; a.download = this.ready!.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000); };
  private cancel = () => { this.stop?.abort(); this.dispatchEvent(new Event('cancel')); };

  private codeStep(code?: Code) {
    return html`<h3 id="next" tabindex="-1">Sign in with GitHub</h3>${code ? html`<p>GitHub asks for this code. You do this once on this browser.</p><p class="code" aria-label=${[...code.code].join(' ')}>${code.code}</p>
      <div class="buttons"><a class="button main" href=${code.url} target="_blank" rel="noopener" @click=${() => this.copy(code)}>Copy the code and open GitHub</a><button @click=${this.back}>Back</button></div>
      <p class="wait" role="status"><sand-wait></sand-wait>${this.copied ? 'The code is copied. ' : ''}Waiting for GitHub. Your drawing goes in by itself after that.</p><p class="dim"><small>thrl.ing sees only your public profile. It can't change anything in your account.</small></p>`
      : html`<p class="wait" role="status"><sand-wait></sand-wait>Asking GitHub for a code…</p><div class="buttons"><button @click=${this.back}>Back</button></div>`}`;
  }
  private sentStep(s: Sent) {
    return html`<h3 id="next" class="ok" tabindex="-1"><span aria-hidden="true">✓</span>Sent, waiting for approval</h3>
      <p><strong>${this.ready!.title}</strong> is in, ${s.login ? html`from <strong>${s.login}</strong>` : html`with the name <strong>${this.ready!.by}</strong> and no account behind it`}. A person looks at every drawing, and that can take a few days.</p>
      <p>Once it's approved, it shows up at <a href=${DIRECTORY} target="_blank" rel="noopener">thrl.ing/drawings</a>.</p>
      <div class="buttons"><button class="main" @click=${this.cancel}>Close</button><a class="button" href=${/^https:\/\/github\.com\//.test(s.url) ? s.url : DIRECTORY} target="_blank" rel="noopener">See it on GitHub</a></div>`;
  }
  private failedStep(why: Refused) {
    return html`<h3 id="next" tabindex="-1">It didn't go in</h3><p class="bad" role="alert">${why.message}</p><p>Your drawing is still on the table.</p>
      <div class="buttons"><button class="main" @click=${() => this.send()}>Try again</button><button @click=${this.back}>Back</button><button @click=${this.save}>Save the file instead</button><button @click=${this.cancel}>Close</button></div>
      <p class="dim"><small>A saved file can also be <a href=${SEND_IN} target="_blank" rel="noopener">sent in on GitHub</a> by hand.</small></p>`;
  }
  override render() {
    const t = this.step, over = t.at === 'code' ? this.codeStep(t.code) : t.at === 'sending' ? html`<h3 id="next" tabindex="-1">Sending it in</h3><p class="wait" role="status"><sand-wait></sand-wait>This takes a few seconds.</p>` : t.at === 'sent' ? this.sentStep(t.sent) : t.at === 'failed' ? this.failedStep(t.why) : nothing;
    const w = this.had, mine = licenseOf(w.license)?.id;
    // The form stays underneath, so that Back finds every word as it was
    return html`${over}<form novalidate ?hidden=${over !== nothing} @submit=${this.share}><p>Anyone can then see it and download it, with the name you put here.</p>
      ${this.problems.length ? html`<div id="problems" class="bad" role="alert" tabindex="-1">${this.problems.length > 1 ? html`<ul>${this.problems.map((p) => html`<li>${p}</li>`)}</ul>` : this.problems[0]}</div>` : nothing}
      <label for="title">Title</label><input id="title" name="title" type="text" maxlength="120" autocomplete="off" .value=${w.title || nice(this.file)}>
      <label for="by">Who made it</label><input id="by" name="by" type="text" maxlength="120" autocomplete="name" .value=${w.by ?? ''}>
      <tag-field .value=${w.tags.join(', ')} .from=${LISTED}></tag-field>
      <label for="about">About it, if you like</label><input id="about" name="about" type="text" maxlength="180" autocomplete="off" aria-describedby="other" .value=${w.about ?? ''}><small id="other" class="dim">If you started from somebody else's drawing, name them and their license here.</small>
      <fieldset><legend>License: what others may do with it</legend>${LICENSES.map((l) => html`<label class="pick"><input type="radio" name="license" value=${l.id} .checked=${mine === l.id}><span>${l.name}<small>${l.why}</small></span></label>`)}</fieldset>
      ${w.license && !mine ? html`<p class="dim">The file says its license is "${w.license}". The directory takes only these three, so change it only if the drawing is yours.</p>` : nothing}
      <label class="pick mine"><input type="checkbox" name="mine"><span>I made this drawing, or its license lets me share it</span></label>
      <div class="ways">${this.me ? html`<button class="main" value="github">Share as ${this.me.login}</button><p class="who"><small>Signed in with GitHub on this browser</small><button type="button" class="plain" @click=${this.leave}>Sign out</button></p><button value="open">Share without an account</button>`
        : html`<button class="main" value="github" aria-describedby="why">Share with GitHub (suggested)</button><small id="why">Your GitHub name goes with the drawing, so people know it's really from you. You sign in once, and an account is free.</small><button value="open" aria-describedby="none">Share without an account</button><small id="none">It's sent in with the name above, and marked as having no account behind it.</small>`}<button type="button" class="plain" @click=${this.cancel}>Cancel</button></div></form>`;
  }
}
declare global { interface HTMLElementTagNameMap { 'share-form': ShareForm } }
