// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';
import { nice } from '../core/drawing';
import type { ThrlApp } from '../ui/app';
import { sure } from '../ui/are-you-sure';
import { setupRuns } from '../ui/stop-bar';
import type { Tab } from '../ui/table-bar';
import { base } from '../ui/style';
import { Refused, TableLink } from './feed';
import type { LiveView } from './live-view';
import '../ui/app';
import '../ui/table-bar';
import './live-view';

/** The table's Editor tab: the editor, and next to it the table itself. Both stay as they are while the other is in view.
 *  /editor#NAME opens that drawing from the table. */
@customElement('thrl-live')
export class ThrlLive extends LitElement {
  @state() private live = false;
  @state() private setup = false;
  @state() private error = '';
  @query('thrl-app') private app!: ThrlApp;
  @query('live-view') private table!: LiveView;
  private timer = 0;
  static override styles = [base, css`
    .head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; padding: 12px 20px; background: var(--panel); border-bottom: 1px solid var(--line); } .head > div { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; } .what, .do { flex: 1; } .do { justify-content: flex-end; } h1 { font-size: 18px; margin: 0; overflow-wrap: anywhere; } .bad { color: var(--bad); margin: 10px 20px; }
    .head > .switch { flex-wrap: nowrap; gap: 0; background: var(--field); border: 1px solid var(--edge); border-radius: 24px; padding: 3px; } .switch button { flex: 1; min-height: 38px; padding: 4px 18px; border: 0; border-radius: 20px; } .switch button[aria-pressed=false] { background: none; color: var(--dim); } .switch button[aria-pressed=false]:hover { color: var(--text); } .switch button[aria-pressed=true] { font-weight: 600; }
    @media (max-width: 700px) { .head { padding: 10px; } .head > .switch { order: -1; flex: 1 0 100%; } } [hidden] { display: none !important; }`];

  override connectedCallback() { super.connectedCallback(); window.addEventListener('signed-out', this.away); void this.updateComplete.then(() => this.fromTable()); void this.look(); }
  override disconnectedCallback() { super.disconnectedCallback(); window.removeEventListener('signed-out', this.away); clearTimeout(this.timer); }
  private away = () => { location.href = '/'; };
  private look = async () => { if (!document.hidden) try { this.setup = await setupRuns(); } catch { /* the live view says when the table is out of reach */ } if (this.isConnected) this.timer = window.setTimeout(this.look, 3000); };
  private async fromTable() {
    const name = decodeURIComponent(location.hash.slice(1)); if (!/^[\w-]+\.thrl?$/.test(name)) return;
    try { await this.app.load(name, await new TableLink().file(name)); } catch (e) { if (e instanceof Refused && e.status === 401) this.away(); else this.error = `Couldn't read ${name} from the table: ${(e as Error).message}`; }
  }
  /** With nothing open, the editor takes what the table draws. Work of one's own stays. */
  private show(live: boolean) { this.live = live; if (!live && !this.app.current) this.edit(); }
  private edit = () => { const d = this.table.current; if (!d) return; this.live = false; this.error = ''; void this.app.load(d.name, d.bytes); };
  private go = (e: CustomEvent<Tab>) => {
    if (e.detail === 'editor') { e.preventDefault(); return; } if (!this.app.unsaved) return; e.preventDefault(); const to = (e.target as HTMLElement).shadowRoot!.activeElement as HTMLAnchorElement | null, href = to?.href ?? '/';
    void sure({ title: 'Leave the editor?', text: 'The light you have made here is not saved, and would be lost.', yes: 'Leave', no: 'Stay here', bad: true }).then((yes) => { if (yes) { this.app.forget(); location.href = href; } });
  };
  override render() {
    const mine = this.app?.current, theirs = this.table?.current;
    return html`<stop-bar .on=${this.setup}></stop-bar><table-bar here="editor" @go=${this.go}></table-bar>
      <div class="head"><div class="what">${this.live ? (theirs ? html`<h1>${nice(theirs.name)}</h1><button @click=${this.edit}>Edit this drawing</button>` : html`<h1>The table</h1>`) : html`<h1>${mine?.title ?? 'Sand and light'}</h1>`}</div>
        <div class="switch" role="group" aria-label="What to show"><button aria-pressed=${!this.live} @click=${() => this.show(false)}>Editor</button><button aria-pressed=${this.live} @click=${() => this.show(true)}>Live table</button></div><div class="do">${this.live ? nothing : this.app?.tools()}</div></div>
      ${this.error ? html`<p class="bad" role="alert">${this.error}</p>` : nothing}
      <live-view ?hidden=${!this.live} .open=${() => this.app?.current} @changed=${() => this.requestUpdate()}></live-view><thrl-app bare ?hidden=${this.live} @changed=${() => this.requestUpdate()}></thrl-app>`;
  }
}
