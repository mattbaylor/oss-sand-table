// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { base } from './style';

/** While the arm's setup runs, Stop is at the very top of every page, the editor included, and never moves. Nothing else may look like it or come where it is.
 *  The page says with `on` that the setup runs. */
@customElement('stop-bar')
export class StopBar extends LitElement {
  @property({ type: Boolean }) on = false;
  @state() private halt: '' | 'sent' | 'lost' = '';
  static override styles = [base, css`
    :host([on]) { display: block; position: sticky; top: 0; z-index: 5; } section { height: 72px; display: flex; align-items: center; gap: 14px; padding: 0 18px; background: #a3122e; color: #fff; border-bottom: 2px solid #fff; } p { flex: 1; margin: 0; line-height: 1.25; } @media (max-width: 520px) { section { padding: 0 10px; } span { display: none; } }
    button { flex: none; display: flex; align-items: center; gap: 10px; min-height: 52px; padding: 6px 18px; background: #fff; color: #a3122e; border: 3px solid #1b0a4a; border-radius: 26px; font-size: 18px; font-weight: 800; } button:hover:not(:disabled) { background: #ffe3e8; } svg { width: 28px; } button:focus-visible { outline: 3px solid #fff; }`];
  override willUpdate(was: Map<string, unknown>) { if (was.has('on')) { this.halt = ''; this.toggleAttribute('on', this.on); } }
  /** Stop is what protects the arm. So one press is enough, it asks nothing, waits for nothing else, and tries again if the table doesn't hear it. */
  private async stop() {
    this.halt = 'sent';
    for (let i = 0; i < 4; i++) try { const r = await fetch('/bench/stop', { method: 'POST', signal: AbortSignal.timeout(2500) }); if (r.ok) return; if (r.status === 401) { window.dispatchEvent(new Event('signed-out')); return; } } catch { /* again */ }
    if (this.on) this.halt = 'lost';
  }
  override render() {
    return this.on ? html`<section aria-label="The arm's setup is running"><p role="status">${this.halt === 'lost' ? html`<strong>The table didn't hear it.</strong> Press again, or unplug the table.` : this.halt ? 'Stopping…' : html`<strong>The arm's setup is running.</strong> <span>If anything looks wrong, stop it.</span>`}</p>
      <button id="stop-setup" @click=${this.stop}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 1h9L23 7.5v9L16.5 23h-9L1 16.5v-9z" fill="currentColor"/><path d="M8 8h8v8H8z" fill="#fff"/></svg>Stop the setup</button></section>` : nothing;
  }
}
/** The setup runs: from the table's /status, and /bench where that can't be told from it. */
export async function setupRuns(): Promise<boolean> {
  const get = async (path: string) => { const r = await fetch(path, { signal: AbortSignal.timeout(6000) }); if (r.status === 401) window.dispatchEvent(new Event('signed-out')); return r.json(); }, s = await get('/status'); if (!s.locked && s.state !== 'homing') return false;
  const b = await get('/bench'); return !!b.busy && b.step > 0;
}
declare global { interface HTMLElementTagNameMap { 'stop-bar': StopBar } }
