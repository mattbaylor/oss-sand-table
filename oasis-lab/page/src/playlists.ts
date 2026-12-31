// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { titles, type Words, nice } from '@thrl/core/drawing';
import { recall } from '@thrl/ui/shelf';
import { base } from '@thrl/ui/style';
import { fresh, type List } from './playlist-form';
import './playlist-form';
import { ask, form, tell } from './table';

/** Drawings to run one after another: make, change, play. */
@customElement('table-playlists')
export class TablePlaylists extends LitElement {
  /** the table is drawing, so nothing else can start */
  @property({ type: Boolean }) busy = false;
  /** the drawings on the table now */
  @property({ attribute: false }) files: string[] = [];
  /** the list that plays now */
  @property() playing = '';
  @state() private lists: List[] = [];
  /** the one that is being changed, and its name before that */
  @state() private edit?: { list: List; was: string };
  @state() private error = '';
  @state() private words: ReadonlyMap<string, Words> = new Map();
  @query('header') private head!: HTMLElement;
  private names: ReadonlyMap<string, string> = new Map();

  static override styles = [base, form, css`
    header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; } ul { list-style: none; margin: 0; padding: 0; } li { display: flex; align-items: center; gap: 8px; padding: 8px 0; border-top: 1px solid var(--line); } li > span { flex: 1; min-width: 0; overflow-wrap: anywhere; } small { display: block; color: var(--dim); }
    playlist-form { display: block; border: 1px solid var(--line); border-radius: 10px; padding: 4px 14px 14px; }`];

  override connectedCallback() { super.connectedCallback(); void this.load(); void recall().then((l) => { this.words = new Map(l.map((k) => [k.name, k.words])); }); }
  override willUpdate(was: Map<string, unknown>) { if (was.has('files') || was.has('words')) this.names = titles(this.files, this.words); }
  /** The button that was pressed goes away with the list or the form, so the keyboard goes on from what took its place. */
  override updated(was: Map<string, unknown>) {
    if (!was.has('edit') || !!was.get('edit') === !!this.edit) return;
    if (this.edit) { const f = this.renderRoot.querySelector('playlist-form')!; void f.updateComplete.then(() => f.focus()); } else if (was.get('edit')) this.head.querySelector('button')?.focus();
  }
  private async load() { try { this.lists = (await ask<List[]>('/lists')).sort((a, b) => a.name.localeCompare(b.name)); } catch (e) { this.error = (e as Error).message; } }
  private async do(f: () => Promise<unknown>) { this.error = ''; try { await f(); } catch (e) { this.error = (e as Error).message; } }
  private open(l?: List) { this.error = ''; this.edit = { list: l ?? fresh(this.files), was: l?.name ?? '' }; }
  private shut = () => { this.edit = undefined; void this.load(); };
  private about(l: List) { return [`${l.drawings.length} drawing${l.drawings.length > 1 ? 's' : ''}`, l.shuffle && 'shuffled', l.repeat && 'repeats', l.wait_min && `${Math.round(l.wait_min)} min between`].filter(Boolean).join(', '); }

  override render() {
    const e = this.edit;
    return html`<header><h2>Playlists</h2>${e ? nothing : html`<button aria-label="New playlist" ?disabled=${!this.files.length} @click=${() => this.open()}>New</button>`}</header>${this.error ? html`<p class="bad" role="alert">${this.error}</p>` : nothing}
      ${e ? html`<playlist-form .list=${e.list} .was=${e.was} .names=${this.names} .words=${this.words} .taken=${this.lists.map((l) => l.name)} .playing=${this.playing} @saved=${this.shut} @removed=${this.shut} @cancel=${() => { this.edit = undefined; }}></playlist-form>`
        : this.lists.length ? html`<ul>${this.lists.map((l) => html`<li><span>${nice(l.name)}<small>${this.about(l)}</small></span><button ?disabled=${this.busy} aria-label="Play ${nice(l.name)}" @click=${() => this.do(() => tell(`/play?list=${l.name}`))}>Play</button><button class="plain" aria-label="Change ${nice(l.name)}" @click=${() => this.open(l)}>Change</button></li>`)}</ul>` : html`<p class="dim">Run several drawings one after another.</p>`}`;
  }
}
