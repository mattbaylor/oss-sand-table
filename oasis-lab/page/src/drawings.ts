// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import { matches, nice, runTime, secondsLeft, titles } from '@thrl/core/drawing';
import { cards } from '@thrl/ui/drawing-card';
import '@thrl/ui/sand-wait';
import { sure } from '@thrl/ui/are-you-sure';
import { base } from '@thrl/ui/style';
import { pictureOf } from '@thrl/ui/sand-picture';
import { forget, keep, keyOf, knowOutline, recall, type Item, type Known } from '@thrl/ui/shelf';
import { fresh, MOST, type List } from './playlist-form';
import './playlist-form';
import './picker';
import './share-form';
import { ask, call, form, Refused, tableName, tell } from './table';

interface Doing { locked?: boolean; state: string; playing: string; speed: number; list?: { name: string } }
interface Card extends Item { known?: Known; url?: string; time?: number }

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
  @query('#about') private sheet!: HTMLDialogElement;
  @query('#lists') private desk!: HTMLDialogElement;
  @query('#share') private out!: HTMLDialogElement;
  /** being shared: no file yet while one is chosen */
  @state() private sharing?: { file: string; text?: string; error?: string };
  /** for a playlist, in the order they were picked */
  @state() private picked: readonly string[] = [];
  @state() private lists: List[] = [];
  @state() private making?: { list: List; was: string };
  @state() private saved = '';
  /** could not be read */
  private missed = new Set<string>();
  private timer = 0; private turn = 0; private inView = new Set<string>(); private eye?: IntersectionObserver;

  static override styles = [base, form, cards, css`
    :host { display: block; max-width: 1500px; margin: 0 auto; padding: 18px; } .bar { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; margin-bottom: 12px; } .bar > div { flex: 1; min-width: 200px; } .bar label { margin-top: 0; }
    .own { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 14px 18px; margin-bottom: 16px; } .own > div { flex: 1; min-width: 210px; } .own h2 { font-size: 19px; } .own p { margin: 2px 0 0; } [slot=do] { display: flex; gap: 6px; }
    .gone { padding: 0; font-size: 19px; } .take { padding: 0 6px; font-weight: 600; } li button { scroll-margin: 12px 0 110px; } .warn { color: var(--sand); } .tag { min-height: 26px; padding: 1px 9px; font-size: 13px; border-radius: 13px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    dialog { background: var(--panel); color: var(--text); border: 1px solid var(--edge); border-radius: 14px; padding: 18px; width: min(560px, calc(100vw - 24px)); max-height: calc(100vh - 24px); overflow: auto; } dialog::backdrop { background: #000a; } dialog .big { background: var(--night); border-radius: 10px; padding: 10px; aspect-ratio: 1; max-height: 52vh; width: 100%; margin-bottom: 12px; } dialog h2 { font-size: 22px; white-space: normal; overflow-wrap: anywhere; }
    dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 4px 14px; margin: 10px 0; } dt { color: var(--dim); } dd { margin: 0; overflow-wrap: anywhere; } .tags { display: flex; flex-wrap: wrap; gap: 5px; } dialog img { display: block; width: 100%; height: 100%; object-fit: contain; }
    .tray { position: sticky; bottom: 0; z-index: 2; margin-top: 14px; padding: 10px 14px; display: flex; flex-wrap: wrap; gap: 8px 10px; align-items: center; background: var(--panel); border: 1px solid var(--edge); border-radius: 12px 12px 0 0; } .tray strong { flex: 1; min-width: 130px; } .tray label { margin: 0; } .tray select { background: var(--field); border: 1px solid var(--edge); border-radius: 6px; min-height: 42px; max-width: 100%; }`];

  override connectedCallback() { super.connectedCallback(); this.eye = new IntersectionObserver((l) => l.forEach((e) => { const n = (e.target as HTMLElement).dataset.of!; if (e.isIntersecting) this.inView.add(n); else this.inView.delete(n); }), { rootMargin: '200px' }); void this.load(); this.timer = window.setInterval(this.look, 2000); this.look(); }
  override disconnectedCallback() { super.disconnectedCallback(); clearInterval(this.timer); this.turn++; this.eye?.disconnect(); this.cards?.forEach((c) => c.url && URL.revokeObjectURL(c.url)); }
  override updated() { this.renderRoot.querySelectorAll('li').forEach((l) => this.eye?.observe(l)); }

  private look = () => { if (!document.hidden) void ask<Doing>('/status').then((s) => { const was = this.doing?.speed; this.doing = s; if (was !== s.speed) this.cards = this.cards?.map((c) => ({ ...c, time: this.time(c.known) })); }, () => {}); };
  private time(k?: Known) { return k?.track.length && this.doing?.speed ? secondsLeft(k.track, 0, this.doing.speed, k.pace) : undefined; }
  private get busy() { const d = this.doing; return !d || !!d.playing || !!d.list?.name || d.state === 'homing' || !!d.locked; }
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
  /** The drawings this browser doesn't know yet: an outline of each, one at a time and what is on the screen first. The next one comes while this one's picture is made.
   *  While the table draws, it gets most of the time to itself. When it is busy with another file it is asked again. */
  private async read(mine: number) {
    const missed = this.missed = new Set<string>(), asked = new Set<string>(), tries = new Map<string, number>(), rest = (ms: number) => new Promise((r) => setTimeout(r, ms)); let drawn: Promise<unknown> = Promise.resolve(); await this.updateComplete;
    const finish = async (k: Known) => { k.picture = await pictureOf(k.track); if (mine !== this.turn) return; void keep(k); this.cards = this.cards!.map((x) => (x.name === k.name ? this.with(x, k) : x)); };
    for (;;) {
      const left = this.cards!.filter((c) => !c.known && !asked.has(c.name)), c = left.find((x) => this.inView.has(x.name)) ?? left[0]; if (!c) break;
      const began = performance.now(); asked.add(c.name);
      try {
        const k = knowOutline(c, await (await call('GET', `/files/${c.name}?outline`)).arrayBuffer()); await drawn; if (mine !== this.turn) return;
        drawn = finish(k).catch(() => { missed.add(c.name); this.requestUpdate(); });
      } catch (e) {
        if (mine !== this.turn) return; const n = (tries.get(c.name) ?? 0) + 1, busy = !(e instanceof Refused) || e.status === 503; tries.set(c.name, n);
        if (busy && n < 20) { asked.delete(c.name); await rest(Math.min(3000, 400 * n)); } else { missed.add(c.name); this.requestUpdate(); /* its card does without a picture */ }
      }
      if (this.doing?.playing) await rest(Math.max(300, 2 * (performance.now() - began))); while (document.hidden && mine === this.turn) await rest(500);
      if (mine !== this.turn) return;
    }
    await drawn;
    if (mine === this.turn) this.sort();      // titles are known now
  }

  // ---- what a person can do ----
  private async do(f: () => Promise<unknown>) { this.error = ''; try { await f(); return true; } catch (e) { this.error = (e as Error).message; return false; } finally { this.note = ''; } }
  private add = () => this.do(async () => {
    const files = [...this.pick.files ?? []]; this.pick.value = ''; this.warnings = [];
    try { for (const f of files) { const name = tableName(f.name); if (!name) throw new Error(`${f.name} isn't a .thr or .thrl file.`); this.note = `Sending ${f.name}…`; const r = await (await call('PUT', `/files/${name}`, f)).json() as { warning?: string }; await forget(name); if (r.warning) this.warnings = [...this.warnings, `${f.name} is on the table, but ${r.warning}.`]; } } finally { await this.load(); }
  });
  private async discard(c: Card) {
    if (!await sure({ title: `Remove ${this.name(c)}?`, text: 'It will be gone from the table. You can add it again from its file.', yes: 'Remove it', no: 'Keep it', bad: true })) return; this.sheet.close();
    void this.do(async () => { await call('DELETE', `/files/${c.name}`); await forget(c.name); this.picked = this.picked.filter((n) => n !== c.name); await this.load(); await this.updateComplete; this.renderRoot.querySelector<HTMLElement>('#find')?.focus(); });
  }
  private async draw(c: Card) { this.sheet.close(); if (await this.do(() => tell(`/play?file=${c.name}`))) this.dispatchEvent(new Event('drawn')); }
  private async show(c: Card) { this.open = c.name; await this.updateComplete; this.sheet.showModal(); }
  /** From a card, or from the top of the page: then the drawing is chosen first. */
  private async share(c?: Card) {
    this.sheet.close(); this.sharing = { file: c?.name ?? '' }; await this.updateComplete; if (!this.out.open) this.out.showModal();
    if (!c) { this.out.querySelector<HTMLElement>('drawing-picker')!.focus(); return; }
    let next: typeof this.sharing; try { next = { file: c.name, text: await (await call('GET', `/files/${c.name}`)).text() }; } catch (e) { next = { file: c.name, error: (e as Error).message }; }
    if (this.sharing?.file !== c.name) return; this.sharing = next; await this.updateComplete; this.out.querySelector<HTMLElement>('#what')!.focus();
  }
  private find(tag: string) { this.sheet.close(); this.typed = tag; const f = this.renderRoot.querySelector<HTMLInputElement>('#find')!; f.value = tag; f.focus(); }

  private why() { const d = this.doing; return !d || d.locked ? '' : d.playing || d.list?.name ? `The table is drawing${d.playing ? ` ${nice(d.playing)}` : ' a playlist'}. Stop it on the Table tab to start another.` : d.state === 'homing' ? 'The table is finding its center.' : ''; }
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
    const name = this.name(c), twin = this.cards!.some((x) => x !== c && this.name(x) === name), at = this.picked.indexOf(c.name) + 1;
    return html`<li data-of=${c.name}><drawing-card .name=${name} .picture=${c.url ?? ''} .instead=${c.known || this.missed.has(c.name) ? 'No picture' : 'Reading…'} ?waiting=${!c.known && !this.missed.has(c.name)} .line=${c.time ? runTime(c.time) : ''} .file=${twin ? c.name : ''} .tags=${c.known?.words.tags ?? []} ?picked=${at > 0} @open=${() => this.show(c)} @tag=${(e: CustomEvent<string>) => this.find(e.detail)}>
      <button slot="left" class="take" aria-pressed=${at > 0} aria-label=${at ? `${at}, ${name} is picked for a playlist` : `Pick ${name} for a playlist`} title="Pick for a playlist" @click=${() => this.take(c)}>${at || '+'}</button>
      <button slot="right" class="gone" aria-label="Remove ${name}" title="Remove" @click=${() => this.discard(c)}>×</button>
      <span slot="do"><a class="button" href="/editor#${c.name}" aria-label="Edit ${name}">Edit</a><button ?disabled=${this.busy} aria-label="Draw ${name}" @click=${() => this.draw(c)}>Draw</button></span></drawing-card></li>`;
  }
  private about(c?: Card) {
    if (!c) return nothing; const w = c.known?.words, row = (k: string, v?: string) => (v ? html`<dt>${k}</dt><dd>${v}</dd>` : nothing);
    return html`${c.url ? html`<div class="big"><img src=${c.url} alt="${this.name(c)}, drawn in sand"></div>` : nothing}<h2 id="sheet" tabindex="-1" autofocus>${this.name(c)}</h2>
      <dl>${row('By', w?.by)}${row('About', w?.about)}${row('Warning', w?.warning)}${row('License', w?.license)}${row('Takes', c.time ? `${runTime(c.time)} at ${this.doing?.speed} mm/s` : '')}${row('File', `${c.name}, ${Math.max(1, Math.round(c.size / 1000))} kB`)}${w?.tags.length ? html`<dt>Tags</dt><dd class="tags">${w.tags.map((t) => this.tag(t))}</dd>` : nothing}</dl>
      <div class="buttons"><button class="main" ?disabled=${this.busy} @click=${() => this.draw(c)}>Draw</button><a class="button" href="/editor#${c.name}">Edit</a><button aria-haspopup="dialog" @click=${() => this.share(c)}>Share</button><button @click=${() => this.sheet.close()}>Close</button><button class="plain" @click=${() => this.discard(c)}>Remove</button></div>`;
  }
  private shareSheet() {
    const s = this.sharing; if (!s) return nothing; const c = this.cards?.find((x) => x.name === s.file), names = titles(this.cards?.map((x) => x.name) ?? [], this.known);
    return html`<h2 id="what" tabindex="-1">${c ? `Share ${this.name(c)}` : 'Share a drawing'}</h2>${c ? (s.text !== undefined ? html`<share-form .file=${s.file} .text=${s.text} @cancel=${() => this.out.close()}></share-form>` : s.error ? html`<p class="bad" role="alert">${s.error}</p><div class="buttons"><button @click=${() => this.out.close()}>Close</button></div>` : html`<p class="wait" role="status"><sand-wait></sand-wait>Reading it from the table…</p>`)
      : html`<p>It goes to the directory on thrl.ing, for other people's tables.</p><drawing-picker label="Which one?" .names=${names} .words=${this.known} @choose=${(e: CustomEvent<string>) => { void this.share(this.cards!.find((x) => x.name === e.detail)); }}></drawing-picker><div class="buttons" style="margin-top:min(320px, 40vh)"><button @click=${() => this.out.close()}>Cancel</button></div>`}`;
  }
  override render() {
    const all = this.cards, shown = all?.filter((c) => matches(this.typed, c.name, c.known?.words)) ?? [], why = this.why();
    return html`<h1 class="heard">Drawings</h1><section class="own" aria-labelledby="own"><div><h2 id="own">Make your own</h2><p class="dim">Open an SVG or a drawing, see it in sand, and set its light.</p></div><a class="button main" href="/editor">Open the editor</a></section><div class="bar"><div><label for="find">Find a drawing</label><input id="find" type="search" autocomplete="off" placeholder="Title, tag or words about it" @input=${(e: Event) => { this.typed = (e.target as HTMLInputElement).value; }}></div>
        <button aria-haspopup="dialog" ?disabled=${!all?.length} @click=${() => this.share()}>Share a drawing</button><button @click=${() => this.pick.click()}>Add drawings</button><input type="file" accept=".thr,.thrl" multiple hidden @change=${this.add}></div>
      <div class="dim" role="status">${this.note ? html`<p class="wait"><sand-wait></sand-wait>${this.note}</p>` : !all && !this.error ? html`<p class="wait"><sand-wait></sand-wait>Asking the table…</p>` : nothing}${!this.note && all?.length ? (this.typed.trim() ? `${shown.length} of ${all.length} drawings` : `${all.length} drawing${all.length > 1 ? 's' : ''}`) : ''}${why ? html`<p>${why}</p>` : nothing}${this.saved ? html`<p>${this.saved}</p>` : nothing}</div>
      ${this.error ? html`<p class="bad" role="alert">${this.error}</p>` : nothing}${this.warnings.map((w) => html`<p class="warn" role="status">${w}</p>`)}
      ${all?.length === 0 ? html`<p>No drawings yet. Add a .thr or .thrl file.</p>` : nothing}
      <ul class="cards" role="list">${repeat(shown, (c) => c.name, (c) => this.card(c))}</ul>
      ${this.picked.length ? html`<section class="tray" aria-label="Picked for a playlist"><strong role="status">${this.picked.length} picked</strong>${this.lists.length ? html`<label>Put them in <select id="into"><option value="">a new playlist</option>${this.lists.map((l) => html`<option value=${l.name}>${nice(l.name)}</option>`)}</select></label>` : nothing}
        <button class="main" @click=${() => this.make(this.lists.find((l) => l.name === this.renderRoot.querySelector<HTMLSelectElement>('#into')?.value))}>${this.lists.length ? 'Continue' : 'Make a playlist'}</button><button class="plain" @click=${() => { this.picked = []; this.renderRoot.querySelector<HTMLElement>('#find')!.focus(); }}>Clear</button></section>` : nothing}
      <dialog id="lists" aria-labelledby="which" @close=${() => { this.making = undefined; }}><h2 id="which">${this.making?.was ? `Add to ${nice(this.making.was)}` : 'New playlist'}</h2>${this.making ? html`<playlist-form .list=${this.making.list} .was=${this.making.was} .names=${titles(all?.map((c) => c.name) ?? [], this.known)} .words=${this.known} .taken=${this.lists.map((l) => l.name)} .playing=${this.doing?.list?.name ?? ''} @saved=${(e: CustomEvent<string>) => this.done(e.detail)} @removed=${() => this.desk.close()} @cancel=${() => this.desk.close()}></playlist-form>` : nothing}</dialog>
      <dialog id="share" aria-labelledby="what" @close=${() => { this.sharing = undefined; }}>${this.shareSheet()}</dialog>
      <dialog id="about" aria-labelledby="sheet" @close=${() => { this.open = ''; }} @click=${(e: Event) => { if (e.target === this.sheet) this.sheet.close(); }}>${this.about(all?.find((c) => c.name === this.open))}</dialog>`;
  }
}
