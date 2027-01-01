// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, property, query } from 'lit/decorators.js';
import { base } from './style';

interface Question { title: string; text?: string; /** the button that does it, in words that say what it does */ yes: string; no?: string; /** something is lost by it */ bad?: boolean }

/** The page's own "are you sure?", in place of the browser's box. Use `sure()`.
 *  The keyboard starts on the button that changes nothing. Escape, a click beside it and leaving the page are a no. */
@customElement('are-you-sure')
export class AreYouSure extends LitElement {
  @property({ attribute: false }) ask!: Question;
  @query('dialog') private box!: HTMLDialogElement;
  private answer = false;
  static override styles = [base, css`
    dialog { background: var(--panel); color: var(--text); border: 1px solid var(--edge); border-radius: 14px; padding: 22px 24px; width: min(420px, calc(100vw - 24px)); } dialog::backdrop { background: #000a; }
    h2 { font-size: 21px; line-height: 1.25; margin: 0; overflow-wrap: anywhere; } p { margin: 8px 0 0; overflow-wrap: anywhere; } div { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 10px; margin-top: 20px; } button { min-height: 44px; padding: 6px 16px; }
    button.bad, button.bad:hover:not(:disabled) { background: var(--bad); border-color: var(--bad); color: var(--panel); font-weight: 600; } button.bad:hover:not(:disabled) { filter: brightness(1.15); }`];
  override firstUpdated() { this.box.showModal(); }
  private close(yes: boolean) { this.answer = yes; this.box.close(); }
  override render() {
    const q = this.ask;
    return html`<dialog role="alertdialog" aria-labelledby="title" aria-describedby=${q.text ? 'text' : nothing} @close=${() => this.dispatchEvent(new CustomEvent('answer', { detail: this.answer }))} @click=${(e: Event) => { if (e.target === this.box) this.close(false); }}>
      <h2 id="title">${q.title}</h2>${q.text ? html`<p id="text">${q.text}</p>` : nothing}<div><button id="no" autofocus @click=${() => this.close(false)}>${q.no ?? 'Cancel'}</button><button id="yes" class=${q.bad ? 'bad' : 'main'} @click=${() => this.close(true)}>${q.yes}</button></div></dialog>`;
  }
}

/** Ask, and wait for the answer. Only one is open at a time: a second question is a no. */
export const sure = (ask: Question): Promise<boolean> => new Promise((done) => {
  if (document.querySelector('are-you-sure')) { done(false); return; }
  const el = document.createElement('are-you-sure'); el.ask = ask;
  el.addEventListener('answer', (e) => { el.remove(); done((e as CustomEvent<boolean>).detail); }); document.body.append(el);
});
declare global { interface HTMLElementTagNameMap { 'are-you-sure': AreYouSure } }
