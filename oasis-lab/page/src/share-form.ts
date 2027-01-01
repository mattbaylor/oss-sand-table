// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { nice, words, type Words } from '@thrl/core/drawing';
import { licenseOf, LICENSES } from '@thrl/core/licenses';
import { DIRECTORY, labelled, LISTED, SEND_IN, sharedName, wrong, type Said } from '@thrl/core/share';
import { base } from '@thrl/ui/style';
import '@thrl/ui/tag-field';
import type { TagField } from '@thrl/ui/tag-field';
import { form } from './table';

/** Gets one drawing ready for the directory on thrl.ing: the words it needs, saved as a file to send in on GitHub. The table never sees anybody's GitHub sign-in. */
@customElement('share-form')
export class ShareForm extends LitElement {
  /** the file's name on the table */
  @property() file = '';
  /** what is in it */
  @property() text = '';
  @state() private had: Words = { tags: [] };
  @state() private problems: string[] = [];
  /** the file that was saved */
  @state() private ready?: { name: string; data: Blob };

  static override styles = [base, form, css`
    fieldset { border: 0; margin: 14px 0 0; padding: 0; } legend { padding: 0; margin-bottom: 4px; } .pick { display: flex; gap: 10px; align-items: flex-start; margin: 0; padding: 8px 0; border-top: 1px solid var(--line); cursor: pointer; } .pick input { flex: none; width: 18px; height: 18px; margin: 3px 0 0; accent-color: var(--sand); } .pick small { display: block; color: var(--dim); }
    tag-field { margin-top: 12px; } .mine { border-bottom: 1px solid var(--line); margin-top: 14px; } ul, ol { padding-left: 22px; margin: 10px 0; } li { margin: 6px 0; overflow-wrap: anywhere; } a.button { display: inline-flex; align-items: center; text-decoration: none; background: var(--sand); border-color: var(--sand); color: var(--ink); font-weight: 600; } a.button:hover { background: var(--sand-hover); } #next:focus { outline: none; }`];

  override willUpdate(was: PropertyValues<this>) { if (was.has('text')) { this.had = words(this.text); this.ready = undefined; this.problems = []; } }
  private async send(e: Event) {
    e.preventDefault(); const f = e.target as HTMLFormElement, d = Object.fromEntries([...new FormData(f)].map(([k, v]) => [k, String(v)]));
    const field = this.renderRoot.querySelector<TagField>('tag-field')!; field.take();
    const said: Said = { title: d.title, by: d.by, about: d.about, tags: field.value, license: d.license ?? '' }, text = labelled(this.text, said);
    this.problems = wrong(said, text); if (!d.mine) this.problems = [...this.problems, 'Share only what you made, or what its license lets you share. Tick the box if that is so.'];
    if (this.problems.length) { await this.updateComplete; this.renderRoot.querySelector<HTMLElement>('#problems')!.focus(); return; }
    this.ready = { name: sharedName(this.file), data: new Blob([text], { type: 'text/plain' }) }; this.save(); window.open(SEND_IN, '_blank', 'noopener');
    await this.updateComplete; this.renderRoot.querySelector<HTMLElement>('#next')!.focus();
  }
  private save = () => { const a = document.createElement('a'), url = URL.createObjectURL(this.ready!.data); a.href = url; a.download = this.ready!.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000); };
  private cancel = () => { this.dispatchEvent(new Event('cancel')); };

  private next(name: string) {
    return html`<h3 id="next" tabindex="-1">Almost there</h3>
      <ol><li><strong>${name}</strong> is with your downloads.</li><li>GitHub opened in a new tab. Sign in there if it asks; an account is free.</li><li>Drop the file on that page, then press <strong>Propose changes</strong> and <strong>Create pull request</strong>.</li></ol>
      <p>A program checks the file, then a person looks at it. Once it's approved, it shows up at <a href=${DIRECTORY} target="_blank" rel="noopener">thrl.ing/drawings</a>.</p>
      <div class="buttons"><a class="button" href=${SEND_IN} target="_blank" rel="noopener">Open GitHub again</a><button @click=${this.save}>Save the file again</button><button @click=${this.cancel}>Close</button></div>`;
  }
  override render() {
    if (this.ready) return this.next(this.ready.name);
    const w = this.had, mine = licenseOf(w.license)?.id;
    return html`<form novalidate @submit=${this.send}><p>Anyone can then see it and download it, with the name you put here.</p>
      ${this.problems.length ? html`<div id="problems" class="bad" role="alert" tabindex="-1">${this.problems.length > 1 ? html`<ul>${this.problems.map((p) => html`<li>${p}</li>`)}</ul>` : this.problems[0]}</div>` : nothing}
      <label for="title">Title</label><input id="title" name="title" type="text" maxlength="120" autocomplete="off" .value=${w.title || nice(this.file)}>
      <label for="by">Who made it</label><input id="by" name="by" type="text" maxlength="120" autocomplete="name" .value=${w.by ?? ''}>
      <tag-field .value=${w.tags.join(', ')} .from=${LISTED}></tag-field>
      <label for="about">About it, if you like</label><input id="about" name="about" type="text" maxlength="180" autocomplete="off" aria-describedby="other" .value=${w.about ?? ''}><small id="other" class="dim">If you started from somebody else's drawing, name them and their license here.</small>
      <fieldset><legend>License: what others may do with it</legend>${LICENSES.map((l) => html`<label class="pick"><input type="radio" name="license" value=${l.id} .checked=${mine === l.id}><span>${l.name}<small>${l.why}</small></span></label>`)}</fieldset>
      ${w.license && !mine ? html`<p class="dim">The file says its license is "${w.license}". The directory takes only these three, so change it only if the drawing is yours.</p>` : nothing}
      <label class="pick mine"><input type="checkbox" name="mine"><span>I made this drawing, or its license lets me share it</span></label>
      <div class="buttons"><button class="main">Save the file and open GitHub</button><button type="button" @click=${this.cancel}>Cancel</button></div></form>`;
  }
}
declare global { interface HTMLElementTagNameMap { 'share-form': ShareForm } }
