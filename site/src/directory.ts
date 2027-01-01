// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import { matches, nice, runTime } from '@thrl/core/drawing';
import { cards } from '@thrl/ui/drawing-card';
import { pictureOf } from '@thrl/ui/sand-picture';
import { forget, keep, keyOf, know, recall } from '@thrl/ui/shelf';
import { base } from '@thrl/ui/style';
import { form } from '../../oasis-lab/page/src/table';
import { SPEED, type Shared } from '../shared/entry';
import { licenseOf, LICENSES } from '@thrl/core/licenses';
import './player';

const FILES = '../files/', EDITOR = '../editor/index.html';
interface Card extends Shared { url?: string; /** no picture could be made */ bare?: boolean }
const get = async (name: string) => { const r = await fetch(FILES + name); if (!r.ok) throw new Error(`${r.status}`); return r; };

/** The approved drawings, like the Drawings tab of a table: a card each, with the sand as it is when the drawing is done. */
@customElement('shared-drawings')
export class SharedDrawings extends LitElement {
  @state() private cards?: Card[];
  @state() private typed = '';
  @state() private failed = false;
  @state() private error = '';
  /** the card that is open */
  @state() private open = '';
  @query('dialog') private sheet!: HTMLDialogElement;
  private turn = 0; private inView = new Set<string>(); private eye?: IntersectionObserver; private wake?: () => void;

  static override styles = [base, form, cards, css`
    :host { display: block; } .bar label { margin-top: 0; font-weight: 700; } .bar { max-width: 640px; }
    .cards { gap: 18px; } .tags { display: flex; flex-wrap: wrap; gap: 5px; } .tag { min-height: 28px; padding: 1px 10px; font-size: 14px; border-radius: 14px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
    dialog { background: var(--panel); color: var(--text); border: 1px solid var(--edge); border-radius: 14px; padding: 18px; width: min(620px, calc(100vw - 24px)); max-height: calc(100vh - 24px); overflow: auto; } dialog::backdrop { background: #000a; } dialog h2 { font-size: 26px; white-space: normal; overflow-wrap: anywhere; margin-top: 14px; }
    .big { overflow: hidden; background: var(--night); border-radius: 10px; padding: 14px; color: #f3efff; --text: #f3efff; --button: #2a1a66; --hover: #3a268a; --edge: #9a86e0; --sand: #ffd21f; --sand-hover: #ffe680; --ink: #1b0a4a; } sand-player { width: min(100%, 50vh); margin: 0 auto; }
    dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 4px 14px; margin: 10px 0; } dt { color: var(--dim); } dd { margin: 0; overflow-wrap: anywhere; } a.button { display: inline-flex; align-items: center; text-decoration: none; } .plain-link { margin-left: auto; align-self: center; }`];

  override connectedCallback() {
    super.connectedCallback(); window.addEventListener('hashchange', this.follow);
    this.eye = new IntersectionObserver((l) => { l.forEach((e) => { const n = (e.target as HTMLElement).dataset.of!; if (e.isIntersecting) this.inView.add(n); else this.inView.delete(n); }); this.wake?.(); }, { rootMargin: '300px' }); void this.load();
  }
  override disconnectedCallback() { super.disconnectedCallback(); window.removeEventListener('hashchange', this.follow); this.turn++; this.wake?.(); this.eye?.disconnect(); this.cards?.forEach((c) => c.url && URL.revokeObjectURL(c.url)); }
  override updated() { this.renderRoot.querySelectorAll('li').forEach((l) => this.eye?.observe(l)); }

  private name(c: Card) { return c.title || nice(c.name); }
  private async load() {
    this.failed = false; const mine = ++this.turn;
    try {
      const items = await (await get('index.json')).json() as Shared[], had = new Map((await recall()).map((k) => [k.name, k])); if (mine !== this.turn) return;
      for (const n of had.keys()) if (!items.some((i) => i.name === n)) void forget(n);
      this.cards = items.map((i): Card => { const k = had.get(i.name); return k?.key === keyOf(i) && k.picture ? { ...i, url: URL.createObjectURL(k.picture) } : i; }).sort((a, b) => this.name(a).localeCompare(this.name(b)));
      this.follow(); void this.read(mine);
    } catch { if (mine === this.turn) this.failed = true; }
  }
  /** Fetches the files whose cards are on the screen, one at a time, and draws them. The rest wait until somebody scrolls to them. */
  private async read(mine: number) {
    await this.updateComplete;
    while (mine === this.turn) {
      const c = this.cards!.find((x) => !x.url && !x.bare && this.inView.has(x.name));
      if (!c) { await new Promise<void>((r) => { this.wake = r; }); continue; }
      let picture: Blob | undefined;
      try { const k = know(c, await (await get(c.name)).text()); picture = k.picture = await pictureOf(k.track); if (picture) void keep(k); } catch (e) { console.error(e); }
      if (mine !== this.turn) return;
      this.cards = this.cards!.map((x) => (x.name === c.name ? { ...x, ...(picture ? { url: URL.createObjectURL(picture) } : { bare: true }) } : x)); await new Promise((r) => setTimeout(r, 20));
    }
  }

  // ---- what a person can do ----
  /** An address that ends in #lace.thrl opens that drawing, so one can be linked to. */
  private follow = () => { const n = decodeURIComponent(location.hash.slice(1)); if (this.cards?.some((c) => c.name === n)) void this.show(n); else if (this.sheet?.open) this.sheet.close(); };
  private async show(name: string) { this.error = ''; this.open = name; if (location.hash !== `#${name}`) history.replaceState(null, '', `#${name}`); await this.updateComplete; if (!this.sheet.open) this.sheet.showModal(); }
  private closed = () => { this.open = ''; if (/\.thrl$/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search); };
  private find(tag: string) { this.sheet.close(); this.typed = tag; const f = this.renderRoot.querySelector<HTMLInputElement>('#find')!; f.value = tag; f.focus(); }
  /** The editor may not fetch anything, so this page hands it the file (thrl-converter, src/ui/handed.ts). */
  private edit(c: Card) {
    this.error = ''; const file = get(c.name).then((r) => r.arrayBuffer()), tab = window.open(EDITOR); file.catch(() => {});
    if (!tab) { this.error = 'The browser did not let the editor open. Allow this page to open a tab, or download the file and open it there.'; return; }
    const ready = async (e: MessageEvent) => {
      if (e.source !== tab || e.origin !== location.origin || e.data !== 'editor-ready') return; window.removeEventListener('message', ready);
      try { tab.postMessage({ name: c.name, bytes: await file }, location.origin); } catch { this.error = 'The file couldn’t be loaded. Try again in a moment.'; }
    };
    window.addEventListener('message', ready);
  }

  private tag(t: string) { return html`<button class="tag" title=${t} aria-label="${t}, find this tag" @click=${() => this.find(t)}>${t}</button>`; }
  private card(c: Card) {
    return html`<li data-of=${c.name}><drawing-card verb="Open" .name=${this.name(c)} .picture=${c.url ?? ''} .instead=${c.bare ? 'No picture' : 'Drawing…'} ?waiting=${!c.bare} .line=${`${c.by ? `by ${c.by}, ` : ''}${runTime(c.seconds)}`} .tags=${c.tags} @open=${() => this.show(c.name)} @tag=${(e: CustomEvent<string>) => this.find(e.detail)}></drawing-card></li>`;
  }
  private about(c?: Card) {
    if (!c) return nothing; const row = (k: string, v: unknown) => (v ? html`<dt>${k}</dt><dd>${v}</dd>` : nothing), l = licenseOf(c.license), name = this.name(c);
    return html`<div class="big"><sand-player src=${FILES + c.name} label=${name} seconds="45"></sand-player></div><h2 id="sheet" tabindex="-1" autofocus>${name}</h2>
      <dl>${row('By', c.by)}${row('About', c.about)}${row('Warning', c.warning)}${row('License', l ? html`<a href=${l.url}>${l.name}</a>` : c.license)}${row('Takes', `${runTime(c.seconds)} at ${SPEED} mm/s`)}${row('File', `${c.name}, ${Math.max(1, Math.round(c.size / 1000))} kB`)}${c.tags.length ? html`<dt>Tags</dt><dd class="tags">${c.tags.map((t) => this.tag(t))}</dd>` : nothing}</dl>
      ${this.error ? html`<p class="bad" role="alert">${this.error}</p>` : nothing}
      <div class="buttons"><button class="main" @click=${() => this.edit(c)}>Open in the editor</button><a class="button" href=${FILES + c.name} download=${c.name}>Download</a><button @click=${() => this.sheet.close()}>Close</button><a class="plain-link" href="${__DRAWINGS__}/issues/new?title=${encodeURIComponent(`Report: ${c.name}`)}">Report</a></div>`;
  }
  override render() {
    const all = this.cards, shown = all?.filter((c) => matches(this.typed, c.name, c)) ?? [];
    return html`<div class="bar"><label for="find">Find a drawing</label><input id="find" type="search" autocomplete="off" placeholder="Title, tag, name or words about it" @input=${(e: Event) => { this.typed = (e.target as HTMLInputElement).value; }}></div>
      <p class="dim" role="status">${all ? (this.typed.trim() ? `${shown.length} of ${all.length} drawings` : `${all.length} drawing${all.length === 1 ? '' : 's'}`) : this.failed ? '' : 'Loading…'}</p>
      ${this.failed ? html`<p class="bad" role="alert">The drawings couldn’t be loaded.</p><button @click=${() => this.load()}>Try again</button>` : nothing}
      <ul class="cards" role="list">${repeat(shown, (c) => c.name, (c) => this.card(c))}</ul>
      <dialog aria-labelledby="sheet" @close=${this.closed} @click=${(e: Event) => { if (e.target === this.sheet) this.sheet.close(); }}>${this.about(all?.find((c) => c.name === this.open))}</dialog>`;
  }
}

/** The licenses to choose from. The check uses the same list, so the two can't differ. */
@customElement('license-choice')
export class LicenseChoice extends LitElement {
  static override styles = css`dl { margin: 0; } dt { font-weight: 700; } dt:not(:first-child) { margin-top: 18px; } dd { margin: 0; max-width: 62ch; } a { color: var(--sand); }`;
  override render() { return html`<dl>${LICENSES.map((l) => html`<dt><a href=${l.url}>${l.name}</a></dt><dd>Pick it if: ${l.why[0].toLowerCase() + l.why.slice(1)}</dd>`)}</dl><p>In the file, write <code>${LICENSES.map((l) => l.id).join(', ').replace(/, ([^,]*)$/, ' or $1')}</code>.</p>`; }
}
