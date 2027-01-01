// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { addTags, countTags, MOST_TAGS, suggest, type Used } from '../core/tags';
import { splitTags } from '../core/thrl1';
import { base } from './style';

const KEPT = 'thrl-tags';
const kept = (): Used[] => { try { const l = JSON.parse(localStorage.getItem(KEPT) ?? '[]'); return Array.isArray(l) ? l.filter((u) => typeof u?.tag === 'string' && typeof u.count === 'number') : []; } catch { return []; } };

/** The tags of a drawing, one at a time, with those the directory already has offered first. Another word is always possible.
 *  `value` is the text of a `tags` line; a change sends `change`. With `from`, the address of the directory's list, it reads that when it
 *  appears, and keeps the last one in the browser for when there is no way out. Without, it goes by the one that was kept. */
@customElement('tag-field')
export class TagField extends LitElement {
  @property() label = 'Tags';
  /** the label is on the page already, so this one is only for a screen reader */
  @property({ type: Boolean }) quiet = false;
  @property() value = '';
  @property() from = '';
  @state() private used: Used[] = kept();
  @state() private typed = '';
  @state() private open = false;
  @state() private at = 0;
  @state() private said = '';
  @state() private full = false;
  @query('input') private box!: HTMLInputElement;

  static override shadowRootOptions = { ...LitElement.shadowRootOptions, delegatesFocus: true };
  static override styles = [base, css`
    :host { display: block; position: relative; min-width: 0; } label { display: block; margin: 0 0 4px; }
    .field { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-height: 42px; padding: 5px 8px; background: var(--field); border: 1px solid var(--edge); border-radius: 6px; cursor: text; } .field:focus-within { outline: 2px solid var(--sand); outline-offset: 2px; }
    .field input { flex: 1 1 90px; width: 90px; min-height: 30px; padding: 0 2px; background: none; border: 0; outline: none; }
    .tag { min-height: 30px; padding: 2px 10px; border-radius: 15px; font-size: .9375em; max-width: 100%; overflow: hidden; text-overflow: ellipsis; } .tag span { color: var(--dim); margin-left: 5px; }
    .often { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; } small { color: var(--dim); } .bad { color: var(--bad); margin: 6px 0 0; }
    ul { list-style: none; margin: 4px 0 0; padding: 4px; position: absolute; z-index: 3; left: 0; right: 0; max-height: min(300px, 45vh); overflow: auto; background: var(--panel); border: 1px solid var(--edge); border-radius: 8px; box-shadow: 0 8px 24px #0006; }
    li { display: flex; gap: 10px; align-items: baseline; padding: 8px 10px; border-radius: 5px; border: 2px solid transparent; cursor: pointer; } li span { flex: 1; min-width: 0; overflow-wrap: anywhere; } li:hover { background: var(--button); } li.at { background: var(--button); border-color: var(--sand); }
    @media (pointer: coarse) { .tag { min-height: 36px; } li { padding: 11px 10px; } }`];

  /** A press on something else takes what was typed. Until the finger is up again nothing here changes size, or a button below would move away from under it. */
  private down = false; private still = false;
  private press = (e: Event) => { this.down = e.type === 'mousedown'; if (!this.down && this.still) setTimeout(() => { this.still = false; this.requestUpdate(); }); };
  private left = () => { this.still = this.down; this.take(); };
  override connectedCallback() { super.connectedCallback(); this.used = kept(); for (const t of ['mousedown', 'mouseup', 'dragend']) addEventListener(t, this.press, true); }
  override disconnectedCallback() { super.disconnectedCallback(); this.still = false; for (const t of ['mousedown', 'mouseup', 'dragend']) removeEventListener(t, this.press, true); }
  override shouldUpdate() { return !this.still; }
  override updated(was: PropertyValues<this>) { if (was.has('from') && this.from) void this.read(this.from); }
  private async read(from: string) {
    try {
      const r = await fetch(from, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10000) }); if (!r.ok) return;
      const l = countTags(await r.json()); if (!l.length) return;
      this.used = l; localStorage.setItem(KEPT, JSON.stringify(l));
    } catch { /* no way out, or a browser that keeps nothing: the last list does, or none */ }
  }
  private get tags() { return splitTags(this.value); }
  private set(tags: readonly string[]) { this.value = tags.join(', '); this.dispatchEvent(new Event('change')); }
  /** Take what is typed, as it is. Also for a page that is about to use `value`. */
  take(text = this.box?.value ?? '') {
    const was = this.tags, now = addTags(was, text, this.used); this.full = !now;
    if (!now) { this.typed = this.box.value = text; this.open = false; return; }
    this.typed = this.box.value = ''; this.open = false;
    if (now.length > was.length) { this.set(now); this.said = `Added ${now.slice(was.length).join(', ')}`; }
  }
  private drop(t: string) { this.full = false; this.set(this.tags.filter((x) => x !== t)); this.said = `Removed ${t}`; this.box.focus(); }
  private offers() {
    const { list, same } = suggest(this.typed, this.used, this.tags), t = this.typed.trim();
    const has = same || this.tags.some((x) => x.toLowerCase() === t.toLowerCase());
    return [...list.map((u) => ({ take: u.tag, count: u.count })), ...(t && !has ? [{ take: t, count: 0 }] : [])];
  }
  private type = () => {
    const v = this.box.value; this.full = false;
    if (v.includes(',')) { const i = v.lastIndexOf(','), rest = v.slice(i + 1).trimStart(); this.take(v.slice(0, i)); if (this.full) { this.typed = this.box.value = v.replaceAll(',', ' '); return; } this.box.value = rest; }
    this.typed = this.box.value; this.open = !!this.typed.trim(); this.at = 0;
  };
  private key = (e: KeyboardEvent) => {
    const l = this.open ? this.offers() : [], n = l.length, act = (f: () => void) => { e.preventDefault(); f(); };
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' && n) act(() => { this.at = (this.at + 1) % n; });
    else if (e.key === 'ArrowUp' && n) act(() => { this.at = (this.at + n - 1) % n; });
    else if (e.key === 'Enter' && this.typed.trim()) act(() => this.take(l[this.at]?.take ?? this.typed));
    else if (e.key === 'Escape' && this.open) { e.stopPropagation(); act(() => { this.open = false; }); }
    else if (e.key === 'Backspace' && !this.box.value && this.tags.length) act(() => this.drop(this.tags.at(-1)!));
  };
  override render() {
    const tags = this.tags, l = this.open ? this.offers() : [], often = this.typed.trim() ? [] : suggest('', this.used, tags).list, drawings = (n: number) => (n ? `${n} drawing${n === 1 ? '' : 's'}` : 'new');
    return html`<label for="in" class=${this.quiet ? 'heard' : ''}>${this.label}</label>
      <div class="field" @click=${(e: Event) => { if (e.target === e.currentTarget) this.box.focus(); }}>${tags.map((t) => html`<button type="button" class="tag" aria-label="${t}, remove this tag" @click=${() => this.drop(t)}>${t}<span aria-hidden="true">×</span></button>`)}
        <input id="in" type="text" role="combobox" autocomplete="off" autocapitalize="none" maxlength=${MOST_TAGS} placeholder=${tags.length ? 'Add a tag' : 'Type a tag, or pick one'} aria-autocomplete="list" aria-expanded=${l.length > 0} aria-controls="list" aria-activedescendant=${l[this.at] ? `o${this.at}` : nothing} aria-describedby=${this.full ? 'full' : nothing}
          @input=${this.type} @keydown=${this.key} @blur=${this.left}></div>
      <ul id="list" role="listbox" aria-label="Tags to pick from" ?hidden=${!l.length} @mousedown=${(e: Event) => e.preventDefault()}>${l.map((o, i) => html`<li id="o${i}" role="option" aria-selected=${i === this.at ? 'true' : 'false'} class=${i === this.at ? 'at' : ''} @click=${() => { this.take(o.take); this.box.focus(); }}><span>${o.count ? o.take : `Add “${o.take}” as a new tag`}</span><small>${drawings(o.count)}</small></li>`)}</ul>
      ${this.full ? html`<p id="full" class="bad" role="alert">There is no room for another tag. Remove one first.</p>` : nothing}
      ${often.length ? html`<div class="often" role="group" aria-label="Often used tags"><small aria-hidden="true">Often used:</small>${often.map((u) => html`<button type="button" class="tag" aria-label="${u.tag}, add this tag, ${drawings(u.count)}" @click=${() => { this.take(u.tag); this.box.focus(); }}>${u.tag}<span aria-hidden="true">${u.count}</span></button>`)}</div>` : nothing}
      <span class="heard" role="status">${l.length ? `${l.length} to pick from` : this.said}</span>`;
  }
}
declare global { interface HTMLElementTagNameMap { 'tag-field': TagField } }
