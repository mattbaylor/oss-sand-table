// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import type { SandView } from '@thrl/ui/sand-view';
import { base } from '@thrl/ui/style';
import { Track } from '@thrl/ui/track';
import '@thrl/ui/sand-view';
import { fresh, MOST, type List } from './playlist-form';
import './playlist-form';
import { forget, keep, keyOf, know, matches, recall, titles, type Item, type Known } from './shelf';
import { ask, call, form, nice, runTime, secondsLeft, tableName, tell } from './table';

interface Doing { state: string; playing: string; speed: number; list?: { name: string } }
interface Card extends Item { known?: Known; url?: string; time?: number }
/** as many tags as fit on one line of a card, and one at least */
const fit = (tags: readonly string[]) => { let room = 30, n = 0; while (n < tags.length && (!n || room >= tags[n].length)) room -= tags[n++].length + 4; return n; };

/** Every drawing on the table: a card each, with the sand as it is when the drawing is done. */
@customElement('table-drawings')
export class TableDrawings extends LitElement {
  @state() private cards?: Card[];
  @state() private doing?: Doing;
  @state() private typed = '';
  @state() private note = '';
  @state() private error = '';
  @state() private warnings: string[] = [];
  /** the card that is open */
  @state() private open = '';
  @query('input[type=file]') private pick!: HTMLInputElement;
  @query('sand-view') private sand!: SandView;
  @query('#about') private sheet!: HTMLDialogElement;
  @query('#lists') private desk!: HTMLDialogElement;
  /** for a playlist, in the order they were picked */
  @state() private picked: readonly string[] = [];
  @state() private lists: List[] = [];
  @state() private making?: { list: List; was: string };
  @state() private saved = '';
  private timer = 0; private turn = 0; private inView = new Set<string>(); private eye?: IntersectionObserver;

  static override styles = [base, form, css`
    :host { display: block; max-width: 1500px; margin: 0 auto; padding: 18px; } .bar { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; margin-bottom: 12px; } .bar > div { flex: 1; min-width: 200px; } .bar label { margin-top: 0; }
    ul { list-style: none; margin: 14px 0 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 270px), 1fr)); gap: 14px; }
    li { aspect-ratio: 1; min-width: 0; display: flex; flex-direction: column; position: relative; background: var(--panel); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
    .look { flex: 1; min-height: 0; width: 100%; padding: 8px; display: grid; place-items: center; background: var(--night); border: 0; border-radius: 0; color: #f3efff; white-space: normal; } .look:hover:not(:disabled) { background: #2a1a66; } .look:focus-visible { outline-color: #e3c48f; outline-offset: -4px; }
    img { display: block; width: 100%; height: 100%; min-height: 0; object-fit: contain; } .under { display: flex; gap: 8px; align-items: center; padding: 8px 10px 0 12px; } .under > div { flex: 1; min-width: 0; } h2, .tag { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } h2 { line-height: 1.3; } .under small { display: block; color: var(--dim); }
    .tags { display: flex; gap: 5px; padding: 5px 12px 9px; min-height: 40px; align-items: center; } .tag { min-height: 26px; padding: 1px 9px; font-size: 13px; border-radius: 13px; flex: none; max-width: calc(100% - 34px); } .more { flex: none; font-size: 13px; color: var(--dim); }
    .gone { position: absolute; top: 6px; right: 6px; width: 34px; min-height: 34px; padding: 0; border-radius: 50%; font-size: 19px; line-height: 1; } .warn { color: var(--sand); }
    dialog { background: var(--panel); color: var(--text); border: 1px solid var(--edge); border-radius: 14px; padding: 18px; width: min(560px, calc(100vw - 24px)); max-height: calc(100vh - 24px); overflow: auto; } dialog::backdrop { background: #000a; } dialog .big { background: var(--night); border-radius: 10px; padding: 10px; aspect-ratio: 1; max-height: 52vh; width: 100%; margin-bottom: 12px; } dialog h2 { font-size: 22px; white-space: normal; overflow-wrap: anywhere; }
    dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 4px 14px; margin: 10px 0; } dt { color: var(--dim); } dd { margin: 0; overflow-wrap: anywhere; } dialog .tags { flex-wrap: wrap; padding: 0; min-height: 0; } dialog .tag { max-width: 100%; }
    .take { position: absolute; top: 6px; left: 6px; min-width: 34px; min-height: 34px; padding: 0 6px; border-radius: 17px; line-height: 1; font-weight: 600; } li.on { border-color: var(--sand); box-shadow: 0 0 0 2px var(--sand); } li button { scroll-margin: 12px 0 110px; }
    .tray { position: sticky; bottom: 0; z-index: 2; margin-top: 14px; padding: 10px 14px; display: flex; flex-wrap: wrap; gap: 8px 10px; align-items: center; background: var(--panel); border: 1px solid var(--edge); border-radius: 12px 12px 0 0; } .tray strong { flex: 1; min-width: 130px; } .tray label { margin: 0; } .tray select { background: var(--field); border: 1px solid var(--edge); border-radius: 6px; min-height: 42px; max-width: 100%; }
    /* makes the pictures, out of sight */ sand-view { position: absolute; width: 1px; height: 1px; visibility: hidden; }`];

  override connectedCallback() { super.connectedCallback(); this.eye = new IntersectionObserver((l) => l.forEach((e) => { const n = (e.target as HTMLElement).dataset.of!; if (e.isIntersecting) this.inView.add(n); else this.inView.delete(n); }), { rootMargin: '200px' }); void this.load(); this.timer = window.setInterval(this.look, 2000); this.look(); }
  override disconnectedCallback() { super.disconnectedCallback(); clearInterval(this.timer); this.turn++; this.eye?.disconnect(); this.cards?.forEach((c) => c.url && URL.revokeObjectURL(c.url)); }
  override updated() { this.renderRoot.querySelectorAll('li').forEach((l) => this.eye?.observe(l)); }

  private look = () => { if (!document.hidden) void ask<Doing>('/status').then((s) => { const was = this.doing?.speed; this.doing = s; if (was !== s.speed) this.cards = this.cards?.map((c) => ({ ...c, time: this.time(c.known) })); }, () => {}); };
  private time(k?: Known) { return k?.track.length && this.doing?.speed ? secondsLeft(k.track, 0, this.doing.speed, k.pace) : undefined; }
  private get busy() { const d = this.doing; return !d || !!d.playing || !!d.list?.name || d.state === 'homing'; }
  private name(c: Card) { return c.known?.words.title || nice(c.name); }

  private async load() {
    try {
      const mine = ++this.turn, items = await ask<Item[]>('/files'), had = new Map((await recall()).map((k) => [k.name, k])); if (mine !== this.turn) return;
      for (const n of had.keys()) if (!items.some((i) => i.name === n)) void forget(n);
      this.cards?.forEach((c) => c.url && URL.revokeObjectURL(c.url));
      this.cards = items.map((i) => { const k = had.get(i.name); return k?.key === keyOf(i) ? this.with(i, k) : i; }); this.sort(); void this.read(mine);
    } catch (e) { this.error = (e as Error).message; }
  }
  private with(i: Item, known: Known): Card { return { ...i, known, url: known.picture && URL.createObjectURL(known.picture), time: this.time(known) }; }
  private sort() { this.cards = [...this.cards!].sort((a, b) => this.name(a).localeCompare(this.name(b))); }
  /** The files this browser doesn't know yet, one at a time and what is on the screen first. While the table draws, it gets most of the time to itself. */
  private async read(mine: number) {
    const missed = new Set<string>(); await this.updateComplete; await this.sand.updateComplete;
    for (;;) {
      const left = this.cards!.filter((c) => !c.known && !missed.has(c.name)), c = left.find((x) => this.inView.has(x.name)) ?? left[0]; if (!c) break;
      const began = performance.now();
      try {
        const text = await (await call('GET', `/files/${c.name}`)).text(); if (mine !== this.turn) return;
        const k = know(c, text); k.picture = await this.picture(k); if (mine !== this.turn) return;
        void keep(k); this.cards = this.cards!.map((x) => (x.name === c.name ? this.with(x, k) : x));
      } catch { missed.add(c.name); /* its card does without a picture */ }
      const took = performance.now() - began; await new Promise((r) => setTimeout(r, this.doing?.playing ? Math.max(1000, 3 * took) : 20)); while (document.hidden && mine === this.turn) await new Promise((r) => setTimeout(r, 500));
      if (mine !== this.turn) return;
    }
    if (mine === this.turn) this.sort();      // titles are known now
  }
  private async picture(k: Known): Promise<Blob | undefined> { if (!k.track.length) return undefined; const t = new Track(k.track); this.sand.setTrack(t); return this.sand.picture(t.size - 1, 640); }

  // ---- what a person can do ----
  private async do(f: () => Promise<unknown>) { this.error = ''; try { await f(); return true; } catch (e) { this.error = (e as Error).message; return false; } finally { this.note = ''; } }
  private add = () => this.do(async () => {
    const files = [...this.pick.files ?? []]; this.pick.value = ''; this.warnings = [];
    try { for (const f of files) { const name = tableName(f.name); if (!name) throw new Error(`${f.name} isn't a .thr or .thrl file.`); this.note = `Sending ${f.name}…`; const r = await (await call('PUT', `/files/${name}`, f)).json() as { warning?: string }; await forget(name); if (r.warning) this.warnings = [...this.warnings, `${f.name} is on the table, but ${r.warning}.`]; } } finally { await this.load(); }
  });
  private discard(c: Card) {
    if (!confirm(`Remove ${this.name(c)} from the table?`)) return; this.sheet.close();
    void this.do(async () => { await call('DELETE', `/files/${c.name}`); await forget(c.name); this.picked = this.picked.filter((n) => n !== c.name); await this.load(); await this.updateComplete; this.renderRoot.querySelector<HTMLElement>('#find')?.focus(); });
  }
  private async draw(c: Card) { this.sheet.close(); if (await this.do(() => tell(`/play?file=${c.name}`))) this.dispatchEvent(new Event('drawn')); }
  private async show(c: Card) { this.open = c.name; await this.updateComplete; this.sheet.showModal(); }
  private find(tag: string) { this.sheet.close(); this.typed = tag; const f = this.renderRoot.querySelector<HTMLInputElement>('#find')!; f.value = tag; f.focus(); }

  private why() { const d = this.doing; return !d ? '' : d.playing || d.list?.name ? `The table is drawing${d.playing ? ` ${nice(d.playing)}` : ' a playlist'}. Stop it on the Table tab to start another.` : d.state === 'homing' ? 'The table is finding its center.' : ''; }
  // ---- playlists ----
  private take(c: Card) {
    this.saved = ''; this.error = ''; const on = this.picked.includes(c.name);
    if (!on && this.picked.length >= MOST) { this.error = `A playlist holds ${MOST} drawings at most.`; return; }
    this.picked = on ? this.picked.filter((n) => n !== c.name) : [...this.picked, c.name]; if (this.picked.length === 1 && !on) void ask<List[]>('/lists').then((l) => { this.lists = l.sort((a, b) => a.name.localeCompare(b.name)); }, () => {});
  }
  /** Into a new one, or behind what a list has now. Nothing is kept until it is saved. */
  private async make(to?: List) {
    const files = this.cards!.map((c) => c.name); this.making = to ? { list: { ...to, drawings: [...to.drawings, ...this.picked] }, was: to.name } : { list: fresh(files, [...this.picked]), was: '' };
    await this.updateComplete; this.desk.showModal(); const f = this.desk.querySelector('playlist-form')!; await f.updateComplete; f.focus();
  }
  private async done(name: string) { this.picked = []; this.desk.close(); this.saved = `The playlist ${nice(name)} is saved. Play it on the Table tab.`; await this.updateComplete; this.renderRoot.querySelector<HTMLElement>('#find')?.focus(); }
  private get known() { return new Map(this.cards?.flatMap((c) => (c.known ? [[c.name, c.known.words] as const] : []))); }

  private tag(t: string) { return html`<button class="tag" title=${t} aria-label="${t}, find this tag" @click=${() => this.find(t)}>${t}</button>`; }
  private card(c: Card) {
    const w = c.known?.words, tags = w?.tags ?? [], n = fit(tags), name = this.name(c), twin = this.cards!.some((x) => x !== c && this.name(x) === name);
    const at = this.picked.indexOf(c.name) + 1;
    return html`<li data-of=${c.name} class=${at ? 'on' : ''}><button class="look" aria-label="About ${name}" @click=${() => this.show(c)}>${c.url ? html`<img src=${c.url} alt="">` : c.known ? 'No picture' : 'Reading…'}</button>
      <button class="take" aria-pressed=${at > 0} aria-label=${at ? `${at}, ${name} is picked for a playlist` : `Pick ${name} for a playlist`} title="Pick for a playlist" @click=${() => this.take(c)}>${at || '+'}</button>
      <button class="gone" aria-label="Remove ${name}" title="Remove" @click=${() => this.discard(c)}>×</button>
      <div class="under"><div><h2 title=${name}>${name}</h2><small>${c.time ? runTime(c.time) : '\u00a0'}${twin ? html`<br>${c.name}` : nothing}</small></div><button ?disabled=${this.busy} aria-label="Draw ${name}" @click=${() => this.draw(c)}>Draw</button></div>
      <div class="tags">${tags.slice(0, n).map((t) => this.tag(t))}${tags.length > n ? html`<span class="more">+${tags.length - n}<span class="heard"> more tags</span></span>` : nothing}</div></li>`;
  }
  private about(c?: Card) {
    if (!c) return nothing; const w = c.known?.words, row = (k: string, v?: string) => (v ? html`<dt>${k}</dt><dd>${v}</dd>` : nothing);
    return html`${c.url ? html`<div class="big"><img src=${c.url} alt="${this.name(c)}, drawn in sand"></div>` : nothing}<h2 id="sheet" tabindex="-1" autofocus>${this.name(c)}</h2>
      <dl>${row('By', w?.by)}${row('About', w?.about)}${row('Warning', w?.warning)}${row('License', w?.license)}${row('Takes', c.time ? `${runTime(c.time)} at ${this.doing?.speed} mm/s` : '')}${row('File', `${c.name}, ${Math.max(1, Math.round(c.size / 1000))} kB`)}${w?.tags.length ? html`<dt>Tags</dt><dd class="tags">${w.tags.map((t) => this.tag(t))}</dd>` : nothing}</dl>
      <div class="buttons"><button class="main" ?disabled=${this.busy} @click=${() => this.draw(c)}>Draw</button><button @click=${() => this.sheet.close()}>Close</button><button class="plain" @click=${() => this.discard(c)}>Remove</button></div>`;
  }
  override render() {
    const all = this.cards, shown = all?.filter((c) => matches(this.typed, c.name, c.known?.words)) ?? [], why = this.why();
    return html`<h1 class="heard">Drawings</h1><div class="bar"><div><label for="find">Find a drawing</label><input id="find" type="search" autocomplete="off" placeholder="Title, tag or words about it" @input=${(e: Event) => { this.typed = (e.target as HTMLInputElement).value; }}></div>
        <button @click=${() => this.pick.click()}>Add drawings</button><input type="file" accept=".thr,.thrl" multiple hidden @change=${this.add}></div>
      <div class="dim" role="status">${this.note || (all?.length ? (this.typed.trim() ? `${shown.length} of ${all.length} drawings` : `${all.length} drawing${all.length > 1 ? 's' : ''}`) : '')}${why ? html`<p>${why}</p>` : nothing}${this.saved ? html`<p>${this.saved}</p>` : nothing}</div>
      ${this.error ? html`<p class="bad" role="alert">${this.error}</p>` : nothing}${this.warnings.map((w) => html`<p class="warn" role="status">${w}</p>`)}
      ${all?.length === 0 ? html`<p>No drawings yet. Add a .thr or .thrl file.</p>` : nothing}
      <ul role="list">${repeat(shown, (c) => c.name, (c) => this.card(c))}</ul>
      ${this.picked.length ? html`<section class="tray" aria-label="Picked for a playlist"><strong role="status">${this.picked.length} picked</strong>${this.lists.length ? html`<label>Put them in <select id="into"><option value="">a new playlist</option>${this.lists.map((l) => html`<option value=${l.name}>${nice(l.name)}</option>`)}</select></label>` : nothing}
        <button class="main" @click=${() => this.make(this.lists.find((l) => l.name === this.renderRoot.querySelector<HTMLSelectElement>('#into')?.value))}>${this.lists.length ? 'Continue' : 'Make a playlist'}</button><button class="plain" @click=${() => { this.picked = []; this.renderRoot.querySelector<HTMLElement>('#find')!.focus(); }}>Clear</button></section>` : nothing}
      <dialog id="lists" aria-labelledby="which" @close=${() => { this.making = undefined; }}><h2 id="which">${this.making?.was ? `Add to ${nice(this.making.was)}` : 'New playlist'}</h2>${this.making ? html`<playlist-form .list=${this.making.list} .was=${this.making.was} .names=${titles(all?.map((c) => c.name) ?? [], this.known)} .words=${this.known} .taken=${this.lists.map((l) => l.name)} .playing=${this.doing?.list?.name ?? ''} @saved=${(e: CustomEvent<string>) => this.done(e.detail)} @removed=${() => this.desk.close()} @cancel=${() => this.desk.close()}></playlist-form>` : nothing}</dialog>
      <dialog id="about" aria-labelledby="sheet" @close=${() => { this.open = ''; }} @click=${(e: Event) => { if (e.target === this.sheet) this.sheet.close(); }}>${this.about(all?.find((c) => c.name === this.open))}</dialog><sand-view aria-hidden="true" inert></sand-view>`;
  }
}
