// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { base } from './style';
import './sand-wait';

/** as many tags as fit on one line of a card, and one at least */
const fit = (tags: readonly string[]) => { let room = 30, n = 0; while (n < tags.length && (!n || room >= tags[n].length)) room -= tags[n++].length + 4; return n; };

/** The list the cards stand in: `<ul class="cards" role="list"><li><drawing-card>…`. */
export const cards = css`.cards { list-style: none; margin: 14px 0 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 270px), 1fr)); gap: 14px; } .cards > li { min-width: 0; }`;

/** One drawing, as a square card: the sand when it is done, its title, a small line and its tags. Sends `open` for the picture and `tag` (detail: the tag) for a tag.
 *  A page puts its own buttons in the slots `left` and `right` (over the picture's corners) and `do` (beside the title). */
@customElement('drawing-card')
export class DrawingCard extends LitElement {
  /** what it is called */
  @property() name = '';
  /** the picture's address */
  @property() picture = '';
  /** said in place of the picture */
  @property() instead = '';
  /** the picture is still to come: a ball draws in the sand above what `instead` says */
  @property({ type: Boolean }) waiting = false;
  /** the small line, such as how long it takes */
  @property() line = '';
  /** a second small line, such as the file's name where two drawings are called the same */
  @property() file = '';
  /** what pressing the picture does, before the name: "About Two suns" */
  @property() verb = 'About';
  @property({ attribute: false }) tags: readonly string[] = [];
  @property({ type: Boolean, reflect: true }) picked = false;

  static override styles = [base, css`
    :host { aspect-ratio: 1; min-width: 0; display: flex; flex-direction: column; position: relative; background: var(--panel); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; } :host([picked]) { border-color: var(--sand); box-shadow: 0 0 0 2px var(--sand); } button { scroll-margin: 12px 0 110px; }
    .look { flex: 1; min-height: 0; width: 100%; padding: 8px; display: grid; place-items: center; background: var(--night); border: 0; border-radius: 0; color: #f3efff; white-space: normal; } .look:hover:not(:disabled) { background: #2a1a66; } .look:focus-visible { outline-color: #ffc61a; outline-offset: -4px; }
    sand-wait { width: min(46%, 130px); } .wait { display: grid; justify-items: center; gap: 10px; width: 100%; }
    img { display: block; width: 100%; height: 100%; min-height: 0; object-fit: contain; } .under { display: flex; gap: 8px; align-items: center; padding: 8px 10px 0 12px; } .under > div { flex: 1; min-width: 0; } h2, .tag, small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } h2 { font-size: 1.0625em; line-height: 1.3; margin: 0; color: var(--text); letter-spacing: normal; } small { display: block; color: var(--dim); }
    .tags { display: flex; gap: 5px; padding: 5px 12px 9px; min-height: 40px; align-items: center; } .tag { min-height: 26px; padding: 1px 9px; font-size: .8125em; border-radius: 13px; flex: none; max-width: calc(100% - 34px); } .more { flex: none; font-size: .8125em; color: var(--dim); }
    ::slotted([slot=left]), ::slotted([slot=right]) { position: absolute; top: 6px; /* the page's own button style would win */ min-width: 34px !important; min-height: 34px !important; line-height: 1 !important; border-radius: 17px !important; } ::slotted([slot=left]) { left: 6px; } ::slotted([slot=right]) { right: 6px; }`];

  private send(type: string, detail?: string) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  override render() {
    const n = fit(this.tags), more = this.tags.length - n;
    return html`<button class="look" aria-label="${this.verb} ${this.name}${this.picture || !this.instead ? '' : `, ${this.instead}`}" @click=${() => this.send('open')}>${this.picture ? html`<img src=${this.picture} alt="">` : this.waiting ? html`<span class="wait"><sand-wait></sand-wait>${this.instead}</span>` : this.instead}</button><slot name="left"></slot><slot name="right"></slot>
      <div class="under"><div><h2 title=${this.name}>${this.name}</h2><small>${this.line || '\u00a0'}</small>${this.file ? html`<small>${this.file}</small>` : nothing}</div><slot name="do"></slot></div>
      <div class="tags">${this.tags.slice(0, n).map((t) => html`<button class="tag" title=${t} aria-label="${t}, find this tag" @click=${() => this.send('tag', t)}>${t}</button>`)}${more > 0 ? html`<span class="more">+${more}<span class="heard"> more tags</span></span>` : nothing}</div>`;
  }
}
declare global { interface HTMLElementTagNameMap { 'drawing-card': DrawingCard } }
