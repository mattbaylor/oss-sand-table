// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { nice } from '@thrl/core/drawing';
import { sure } from '@thrl/ui/are-you-sure';
import { base } from '@thrl/ui/style';
import type { DrawingPicker } from './picker';
import './picker';
import type { Words } from '@thrl/core/drawing';
import { call, form } from './table';

export interface List { name: string; drawings: string[]; shuffle: boolean; repeat: boolean; wait_min: number; wipe: string }
export const MOST = 30;
/** "Sunday evening" as the table stores it. */
const slug = (s: string) => s.normalize('NFKD').replace(/\p{M}+/gu, '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20).replace(/-+$/, '');
export const fresh = (files: readonly string[], drawings: string[] = []): List => ({ name: '', drawings, shuffle: false, repeat: false, wait_min: 30, wipe: files.find((f) => /wipe/i.test(f)) ?? '' });

/** One playlist to make or change. Sends `saved` with its name, `removed`, or `cancel`. */
@customElement('playlist-form')
export class PlaylistForm extends LitElement {
  /** where to begin: a new one, or one that the table has */
  @property({ attribute: false }) list!: List;
  /** its name on the table; none when it is new */
  @property() was = '';
  @property({ attribute: false }) names: ReadonlyMap<string, string> = new Map();
  @property({ attribute: false }) words: ReadonlyMap<string, Words> = new Map();
  /** the names of all lists on the table, and the one that plays now */
  @property({ attribute: false }) taken: readonly string[] = [];
  @property() playing = '';
  @state() private edit!: List;
  @state() private error = '';
  @state() private said = '';
  @query('#name') private first!: HTMLInputElement;

  static override styles = [base, form, css`
    ol { list-style: none; margin: 12px 0 0; padding: 0; } li { display: flex; align-items: center; gap: 8px; padding: 8px 0; border-top: 1px solid var(--line); } li > span { flex: 1; min-width: 0; overflow-wrap: anywhere; } form button { margin-top: 0; } ol button { min-width: 42px; padding: 0; } .check { display: flex; gap: 8px; align-items: center; }`];

  override willUpdate(was: Map<string, unknown>) { if (was.has('list')) this.edit = { ...this.list, name: nice(this.list.name), drawings: this.list.drawings.filter((d) => this.names.has(d)), wipe: this.names.has(this.list.wipe) ? this.list.wipe : '' }; }
  override focus() { this.first.focus(); }
  private set(p: Partial<List>) { this.edit = { ...this.edit, ...p }; }
  private name(d: string) { return this.names.get(d) ?? nice(d); }
  private swap(i: number, k: number) {
    const d = [...this.edit.drawings]; [d[i], d[k]] = [d[k], d[i]]; this.set({ drawings: d }); this.said = `${this.name(d[k])} is number ${k + 1} now`;
    void this.updateComplete.then(() => { const b = this.renderRoot.querySelectorAll('ol li')[k].querySelectorAll('button'), same = b[k < i ? 0 : 1]; (same.disabled ? b[k < i ? 1 : 0] : same).focus(); });      // along with the drawing
  }
  private out(i: number) {
    const d = this.edit.drawings; this.said = `${this.name(d[i])} taken out`; this.set({ drawings: d.filter((_, k) => k !== i) });
    void this.updateComplete.then(() => { const l = this.renderRoot.querySelectorAll<HTMLElement>('ol .plain'); (l[Math.min(i, l.length - 1)] ?? this.renderRoot.querySelector<DrawingPicker>('#add'))?.focus(); });
  }
  private add(f: string) { this.error = ''; if (this.edit.drawings.length >= MOST) { this.error = `A playlist holds ${MOST} drawings at most.`; return; } this.set({ drawings: [...this.edit.drawings, f] }); this.said = `${this.name(f)} added, ${this.edit.drawings.length} in the list`; }
  private async do(f: () => Promise<unknown>) { this.error = ''; try { await f(); } catch (e) { this.error = (e as Error).message; } }
  private send(type: string, detail?: string) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  private save = (e: Event) => {
    e.preventDefault(); const l = this.edit, name = slug(l.name);
    void this.do(async () => {
      if (!name) throw new Error('Give the playlist a name with letters or digits.');
      if (!l.drawings.length) throw new Error('Add a drawing first.');
      if (l.drawings.length > MOST) throw new Error(`A playlist holds ${MOST} drawings at most. Take ${l.drawings.length - MOST} out.`);
      if (name !== this.was && this.taken.includes(name) && !await sure({ title: `Replace the playlist ${nice(name)}?`, text: 'There is one with this name already. Yours takes its place.', yes: 'Replace it', bad: true })) return;
      await call('PUT', `/lists/${name}`, { drawings: l.drawings, shuffle: l.shuffle, repeat: l.repeat, wait_min: l.wait_min, wipe: l.wipe }); if (this.was && this.was !== name) await call('DELETE', `/lists/${this.was}?renamed=${name}`);
      this.send('saved', name);
    });
  };
  private async discard() { const on = this.playing === this.was; if (await sure({ title: `Remove the playlist ${nice(this.was)}?`, text: on ? 'It is playing now, so the table stops. Its drawings stay.' : 'Its drawings stay.', yes: on ? 'Stop and remove it' : 'Remove it', no: 'Keep it', bad: true })) void this.do(async () => { await call('DELETE', `/lists/${this.was}${on ? '?playing=stop' : ''}`); this.send('removed'); }); }

  override render() {
    const l = this.edit, check = (k: 'shuffle' | 'repeat', label: string) => html`<label class="check"><input type="checkbox" .checked=${l[k]} @change=${(e: Event) => this.set({ [k]: (e.target as HTMLInputElement).checked })}> ${label}</label>`;
    return html`<form @submit=${this.save}><label for="name">Name</label><input id="name" maxlength="20" required .value=${l.name} @input=${(e: Event) => this.set({ name: (e.target as HTMLInputElement).value })}>
      <ol role="list" aria-label="Drawings, in order">${l.drawings.map((d, i) => html`<li><span>${this.name(d)}</span><button type="button" ?disabled=${!i} aria-label="Move ${this.name(d)} up" @click=${() => this.swap(i, i - 1)}>↑</button><button type="button" ?disabled=${i === l.drawings.length - 1} aria-label="Move ${this.name(d)} down" @click=${() => this.swap(i, i + 1)}>↓</button><button type="button" class="plain" aria-label="Take ${this.name(d)} out" @click=${() => this.out(i)}>×</button></li>`)}</ol>
      <drawing-picker id="add" many label="Add drawings" .names=${this.names} .words=${this.words} .value=${l.drawings} @choose=${(e: CustomEvent<string>) => this.add(e.detail)}></drawing-picker>
      <drawing-picker id="wipe" label="Clear the sand before each drawing with" none="Nothing" .names=${this.names} .words=${this.words} .value=${l.wipe ? [l.wipe] : []} @choose=${(e: CustomEvent<string>) => this.set({ wipe: e.detail })}></drawing-picker>
      <label for="wait">Minutes to enjoy each one</label><input id="wait" type="number" min="0" max="1440" step="any" required .value=${String(l.wait_min)} @input=${(e: Event) => this.set({ wait_min: (e.target as HTMLInputElement).valueAsNumber || 0 })}>
      ${check('shuffle', 'Shuffle')}${check('repeat', 'Start again after the last one')}<span class="heard" role="status">${this.said}</span>${this.error ? html`<p class="bad" role="alert">${this.error}</p>` : nothing}
      <div class="buttons"><button class="main">Save</button><button type="button" @click=${() => this.send('cancel')}>Cancel</button>${this.was ? html`<button type="button" class="plain" @click=${() => this.discard()}>Remove</button>` : nothing}</div></form>`;
  }
}
declare global { interface HTMLElementTagNameMap { 'playlist-form': PlaylistForm } }
