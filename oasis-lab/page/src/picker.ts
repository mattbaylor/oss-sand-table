// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { matches, type Words } from '@thrl/core/drawing';
import { base } from '@thrl/ui/style';
import { form } from './table';

/** A field to type in, with the drawings that fit below it: the "editable combobox with list" of the ARIA practices guide.
 *  Sends `choose` with a file. With `many` it stays open for the next one; without, it shows the one that was chosen. */
@customElement('drawing-picker')
export class DrawingPicker extends LitElement {
  @property() label = '';
  /** the files, and what to call each */
  @property({ attribute: false }) names: ReadonlyMap<string, string> = new Map();
  @property({ attribute: false }) words: ReadonlyMap<string, Words> = new Map();
  @property({ type: Boolean }) many = false;
  /** the files chosen so far */
  @property({ attribute: false }) value: readonly string[] = [];
  /** the words for choosing none, where that can be done */
  @property() none = '';
  @state() private open = false;
  @state() private typed = '';
  @state() private at = -1;
  @query('input') private box!: HTMLInputElement;

  static override shadowRootOptions = { ...LitElement.shadowRootOptions, delegatesFocus: true };
  static override styles = [base, form, css`
    :host { display: block; position: relative; } input { padding-right: 40px !important; } .field { position: relative; } .down { position: absolute; right: 1px; top: 1px; bottom: 1px; width: 38px; min-height: 0; padding: 0; border: 0; background: none; }
    ul { list-style: none; margin: 4px 0 0; padding: 4px; position: absolute; z-index: 3; left: 0; right: 0; max-height: min(300px, 45vh); overflow: auto; background: var(--panel); border: 1px solid var(--edge); border-radius: 8px; box-shadow: 0 8px 24px #0006; }
    li { padding: 8px 10px; border-radius: 5px; cursor: pointer; display: flex; gap: 10px; align-items: baseline; border: 2px solid transparent; } li > span { flex: 1; min-width: 0; overflow-wrap: anywhere; } li small { color: var(--dim); } li:hover { background: var(--button); } li.at { background: var(--button); border-color: var(--sand); } .none { cursor: default; color: var(--dim); }`];

  private get list(): string[] { const l = [...this.names.keys()].filter((f) => matches(this.typed, f, { ...this.words.get(f), tags: this.words.get(f)?.tags ?? [], title: this.names.get(f) })); return this.none && matches(this.typed, this.none) ? ['', ...l] : l; }
  private called(f: string) { return f ? this.names.get(f) ?? f : this.none; }
  private show(at = -1) { this.open = true; this.at = at; }
  private hide() { this.open = false; this.typed = ''; this.at = -1; this.reset(); }
  private reset() { this.box.value = this.many ? '' : this.called(this.value[0] ?? ''); }
  override updated(was: Map<string, unknown>) {
    if (!this.open && (was.has('value') || was.has('names'))) this.reset();
    if (was.has('at')) this.renderRoot.querySelector('.at')?.scrollIntoView({ block: 'nearest' });
  }
  private choose(f: string) { this.dispatchEvent(new CustomEvent('choose', { detail: f })); if (this.many) { this.box.select(); return; } this.value = f ? [f] : []; this.hide(); }
  private key = (e: KeyboardEvent) => {
    const n = this.list.length, act = (f: () => void) => { e.preventDefault(); f(); };
    if (e.key === 'ArrowDown') act(() => this.show(this.open && n ? (this.at + 1) % n : e.altKey ? -1 : 0));
    else if (e.key === 'ArrowUp') act(() => (e.altKey ? this.hide() : this.show(n ? (this.open && this.at > 0 ? this.at : n) - 1 : -1)));
    else if (e.key === 'Enter') { if (this.open) act(() => { const f = this.list[this.at >= 0 ? this.at : this.typed.trim() && n === 1 ? 0 : -1]; if (f !== undefined) this.choose(f); }); else act(() => this.show()); }
    else if (e.key === 'Escape' && (this.open || (this.many && this.box.value))) { e.stopPropagation(); act(() => this.hide()); }
    else if (e.key === 'Tab') this.hide();
  };
  override render() {
    const l = this.open ? this.list : [], count = (f: string) => this.value.filter((v) => v === f).length;
    return html`<label for="in">${this.label}</label><div class="field"><input id="in" type="text" role="combobox" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder=${this.many ? 'Type to search' : ''} aria-autocomplete="list" aria-expanded=${this.open} aria-controls="list" aria-activedescendant=${this.open && this.at >= 0 && l[this.at] !== undefined ? `o${this.at}` : nothing}
        @focus=${() => this.box.select()} @click=${() => this.open || this.show()} @blur=${() => this.hide()} @keydown=${this.key} @input=${() => { this.typed = this.box.value; this.show(this.typed.trim() ? 0 : -1); }}>
        <button type="button" class="down" tabindex="-1" aria-hidden="true" @mousedown=${(e: Event) => { e.preventDefault(); if (this.open) this.hide(); else { this.box.focus(); this.show(); } }}>▾</button></div>
      <ul id="list" role="listbox" aria-label=${this.label} ?hidden=${!this.open} @mousedown=${(e: Event) => e.preventDefault()}>${l.map((f, i) => html`<li id="o${i}" role="option" class=${i === this.at ? 'at' : ''} aria-selected=${count(f) || (!f && !this.value.length) ? 'true' : 'false'} @click=${() => this.choose(f)}><span>${this.called(f)}</span>${count(f) ? html`<small>${this.many ? (count(f) > 1 ? `in the list ${count(f)} times` : 'in the list') : '✓'}</small>` : nothing}</li>`)}
        ${this.open && !l.length ? html`<li role="option" aria-disabled="true" aria-selected="false" class="none">Nothing fits</li>` : nothing}</ul>
      <span class="heard" role="status">${this.open ? `${l.length} drawing${l.length === 1 ? '' : 's'} to choose from` : ''}</span>`;
  }
}
