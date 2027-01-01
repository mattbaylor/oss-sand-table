// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css, html, LitElement, nothing, svg } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { live } from 'lit/directives/live.js';
import { atSetting, CUSTOM, STOCK, type ArmReport, type Machine, type Spot } from '../core/arm';
import { alter, angles, clear, copy, count, frames, lightAt, MAX_LEDS, OASIS_MINI, nearest, paste, picks, put, relayout, remove, Ruler, SAME, slide, thin, valueAt, type Channel, type Clip, type Light, type Picked, type Ring, type Value } from '../core/light';
import { INFO, writeThr, type Cue, type Info } from '../core/thrl';
import { read, write } from '../core/thrl1';
import { Timeline } from '../core/timeline';
import { EXAMPLES, lit, openFile, places, rearrange, saveProject, STARTERS, type Doc, type Laid } from './doc';
import { measure, suggest, withNow, type Fix } from './fixes';
import type { LightTimeline } from './light-timeline';
import type { Mark, SandView } from './sand-view';
import { Track } from './track';
import { sure } from './are-you-sure';
import { base } from './style';
import { sun } from './theme';
import './sand-view';
import './light-panel';
import './light-timeline';

type Tab = 'arm' | 'light' | 'save';
const time = (s: number) => { s = Math.round(s); return s < 90 ? `${s} s` : s < 600 ? `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}` : s < 3570 ? `${Math.round(s / 60)} min` : `${Math.floor(Math.round(s / 60) / 60)} h ${Math.round(s / 60) % 60} min`; };
const clock = (s: number) => { s = Math.floor(s); const m = Math.floor(s / 60) % 60, h = Math.floor(s / 3600), two = (n: number) => String(n).padStart(2, '0'); return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`; };
const SPOTS: Record<Spot['kind'], [one: string, more: string]> = {
  turn: ['stop at the center, while the arm turns half way round', 'stops at the center, while the arm turns half way round'],
  centre: ['slow stretch near the center, where the shoulder has to swing fast', 'slow stretches near the center, where the shoulder has to swing fast'],
  rim: ['slow stretch at the rim, where the arm is almost straight', 'slow stretches at the rim, where the arm is almost straight'],
  swing: ['slow stretch where a joint has far to turn', 'slow stretches where a joint has far to turn'],
};

@customElement('thrl-app')
export class ThrlApp extends LitElement {
  @state() private doc?: Doc;
  @state() private trial?: Fix;
  @state() private tab: Tab = 'arm';
  @state() private error = '';
  @state() private machine: Machine = STOCK;
  @state() private t = 0;
  @state() private playing = false;
  @state() private rate = 0; // times real speed; 0 = whole drawing in 30 seconds
  @state() private leds: ReadonlySet<number> = new Set();
  @state() private picked: Picked = new Map();
  @state() private fadeNew = false;
  @state() private only = false;
  @state() private clip: readonly Clip[] = [];
  @state() private said = '';
  @state() private passes = '';
  @state() private room = 0.55;
  @state() private showLine = false;
  @state() private showArm = false;
  @state() private showJoins = false;
  @state() private over = false;
  /** K, comma and full stop do something by themselves. Speech input can set those off, so they can be turned off. */
  @state() private letters = (() => { try { return localStorage.getItem('letters') !== 'off'; } catch { return true; } })();
  @query('sand-view') private view?: SandView;
  @query('light-timeline') private lanes?: LightTimeline;
  private past: Doc[] = []; private next: Doc[] = []; private saved?: Doc; private anchor = 0; private lastKey = ''; private lastAt = 0;
  private made?: { doc: Doc; machine: Machine; out: ReturnType<typeof measure>['out']; arm: ArmReport; line: Timeline; track: Track; ruler: Ruler; places: ReturnType<typeof places> };
  private wrote?: { made: unknown; doc: Doc; text: string; bytes: number; rows: number; problems: string[] };
  /** a control being held while the ball moves: what it changes, and how far that has been recorded */
  private touch?: { ch: Channel; from: number; last: number; when: number; value: Value; leds: readonly number[] };
  private held = false; private slid?: { light: Light; picked: Picked };
  /** the page around it has the header */
  @property({ type: Boolean, reflect: true }) bare = false;
  private head = '';
  private tick = 0; private spot = -1; private ghosted = false;

  static override styles = [base, sun, css`
    :host { display: grid; grid-template-rows: auto 1fr; min-height: 100vh; }
    :host([bare]) { --head: 134px; grid-template-rows: 1fr; min-height: calc(100vh - 134px); } header.bar { display: flex; align-items: center; gap: 10px; padding: 10px 18px; border-bottom: 1px solid var(--line); flex-wrap: wrap; } h1 { font-size: 17px; margin: 0; font-weight: 600; flex: 1; min-width: 180px; } h1 span { color: var(--dim); font-weight: 400; }
    main { display: grid; grid-template-columns: minmax(0, 1fr) 400px; } .stage { padding: 14px 20px; display: grid; align-content: start; justify-items: center; }
    .stage > * { width: min(100%, calc(100vh - 158px - var(--head, 57px))); min-width: min(100%, 300px); } aside { border-left: 1px solid var(--line); background: var(--panel); padding: 0 18px 30px; overflow: auto; scroll-padding-top: 70px; max-height: calc(100vh - var(--head, 57px)); }
    @media (max-width: 900px) { main { grid-template-columns: minmax(0, 1fr); } aside { border-left: 0; border-top: 1px solid var(--line); max-height: none; } .stage { padding: 8px 12px; } .stage > * { width: 100%; } }
    .play { display: grid; grid-template-columns: 82px 1fr auto; gap: 4px 12px; align-items: center; margin-top: 10px; } .scrub { position: relative; } .scrub input { width: 100%; display: block; } .scrub rect { fill: var(--live); } .scrub svg { display: block; width: 100%; height: 12px; overflow: visible; }
    .play output { min-width: 118px; text-align: right; } .opts { display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: center; margin-top: 8px; color: var(--dim); font-size: 14px; } .opts label { display: flex; gap: 6px; align-items: center; }
    .jump { display: flex; gap: 4px; align-items: center; } .jump button { padding: 2px 8px; font-size: 13px; }
    nav { display: flex; gap: 4px; position: sticky; top: 0; background: var(--panel); padding: 12px 0 10px; z-index: 1; } nav button { flex: 1; background: none; border-color: transparent; color: var(--dim); } nav button[aria-current] { background: var(--button); color: var(--text); border-color: var(--edge); box-shadow: inset 0 -3px var(--sand); } .room { height: 20px; }
    h2 { font-size: 16px; margin: 20px 0 6px; } h2:first-child { margin-top: 6px; } p { margin: 6px 0; } .dim, small { color: var(--dim); } .big { font-size: 27px; font-weight: 600; line-height: 1.2; margin: 4px 0; }
    .grid { display: grid; grid-template-columns: 110px 1fr; gap: 8px 10px; align-items: center; margin: 8px 0; } .grid input[type=text], .grid textarea { width: 100%; } .grid textarea { resize: vertical; }
    .stack { display: grid; gap: 10px; } .card { border: 1px solid var(--line); border-radius: 10px; padding: 11px 13px; background: var(--card); } .card h3 { margin: 0 0 4px; font-size: 15px; } .card p { margin: 4px 0; font-size: 14px; }
    .buttons { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px; } .trial { border-color: var(--pink); margin-bottom: 14px; } table { border-collapse: collapse; width: 100%; font-size: 14px; font-variant-numeric: tabular-nums; margin: 6px 0; } td, th { text-align: right; padding: 3px 0 3px 10px; font-weight: 400; } td:first-child { text-align: left; padding-left: 0; } th { color: var(--dim); }
    .spots { list-style: none; padding: 0; margin: 8px 0; } .spots li { display: grid; grid-template-columns: 1fr auto; gap: 10px; align-items: start; padding: 8px 0; border-top: 1px solid var(--line); font-size: 14px; }
    main.lit { grid-template-rows: auto auto; } main.lit .stage > * { width: min(100%, max(300px, calc(100vh - 400px))); } main.lit aside { max-height: max(330px, calc(100vh - 372px)); } .lanes { grid-column: 1 / -1; border-top: 1px solid var(--line); padding: 8px 14px 10px; background: var(--panel); min-width: 0; }
    .tools { display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: center; margin-bottom: 8px; font-size: 14px; } .tools button, .tools select { padding: 4px 9px; } .tools label { display: flex; gap: 5px; align-items: center; color: var(--dim); } .tools output { min-width: 196px; } .tools label { white-space: nowrap; } .tools .gap { flex: 1; } .seg { display: inline-flex; } .seg button { border-radius: 0; } .seg button:first-child { border-radius: 7px 0 0 7px; } .seg button:last-child { border-radius: 0 7px 7px 0; border-left: 0; } .live { color: var(--live); }
    .small { display: flex; flex-wrap: wrap; gap: 5px; margin: 6px 0; } .small button { padding: 3px 9px; font-size: 13px; } details { margin-top: 18px; border-top: 1px solid var(--line); padding-top: 10px; } summary { cursor: pointer; font-weight: 600; } kbd { font: inherit; font-size: 12px; border: 1px solid var(--line); border-radius: 4px; padding: 0 5px; } .keys { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; font-size: 13px; color: var(--dim); margin: 8px 0; }
    @media (max-width: 900px) { main.lit { grid-template-rows: none; } main.lit .stage > * { width: 100%; } main.lit aside { max-height: none; order: 3; } }
    .places { display: grid; gap: 4px; margin: 6px 0; } .places button { display: flex; gap: 10px; align-items: center; text-align: left; width: 100%; } .places button.on { border-color: var(--sand); } .places i { width: 14px; height: 14px; border-radius: 50%; border: 1px solid #0008; flex: none; margin-left: -8px; } .places i:first-of-type { margin-left: auto; }
    .empty { grid-column: 1 / -1; display: grid; place-items: center; padding: 24px; } .drop { border: 2px dashed var(--edge); border-radius: 50%; width: min(86vw, 74vh, 620px); aspect-ratio: 1; display: grid; place-content: center; justify-items: center; text-align: center; gap: 12px; padding: 12%; } .drop.over { border-color: var(--sand); background: color-mix(in srgb, var(--sand) 9%, transparent); } .drop p { margin: 0; max-width: 36ch; } .drop .big { max-width: none; }
      .bad { color: var(--bad); } input[type=file] { display: none; }`];

  // ---- the drawing and everything worked out from it ----
  private get shown() { return this.trial?.doc ?? this.doc; }
  private get all() {
    const doc = this.shown!, m = this.machine, was = this.made?.doc;
    // The light has no say in where the line goes or how long it takes, so changing it leaves all of this alone.
    if (!was || this.made!.machine !== m || (['points', 'cues', 'ball', 'crossing', 'eye', 'how'] as const).some((k) => was[k] !== doc[k])) {
      const { out, arm } = measure(doc, m), at = places(out.to), line = new Timeline(out.points, out.cues, 0.3, arm.dur);
      this.made = { doc, machine: m, out, arm, line, track: this.made?.out.points === out.points ? this.made.track : new Track(out.points, out.how), ruler: new Ruler(out.points, at, (q) => line.reach(q) * 1000), places: at };
    }
    return this.made!;
  }
  private get file() {
    const made = this.all, d = this.doc!, was = this.wrote;
    if (was?.made !== made || (['info', 'light', 'comments'] as const).some((k) => was.doc[k] !== d[k])) { const text = write(made.out.points, d.light, made.places.out, d.info, d.comments, d.ball), data = new TextEncoder().encode(text), f = read(data); this.wrote = { made, doc: d, text, bytes: data.length, rows: f.rows.length, problems: f.problems }; }
    return this.wrote!;
  }
  private fixes?: { doc: Doc; machine: Machine; list: Fix[] };
  private get suggestions() {
    const was = this.fixes?.doc, d = this.doc!;
    if (!was || (['points', 'cues', 'ball', 'crossing', 'eye'] as const).some((k) => was[k] !== d[k]) || this.fixes?.machine !== this.machine) this.fixes = { doc: this.doc!, machine: this.machine, list: suggest(this.doc!, this.machine) };
    return this.fixes!.list;
  }
  private change(doc: Doc, key = '') {
    const now = performance.now();
    if (this.doc && (!key || key !== this.lastKey || now - this.lastAt > 1200)) this.keep();
    this.lastKey = key; this.lastAt = now;
    // Keep the ball at the same share of the way along when the timing changes.
    const share = this.doc ? this.t / (this.all.line.end || 1) : 1;
    this.doc = doc; this.trial = undefined; this.t = share * this.all.line.end;
  }
  private keep() { this.past.push(this.doc!); if (this.past.length > 200) this.past.shift(); this.next = []; }
  private step(from: Doc[], to: Doc[]) {
    const d = from.pop(); if (!d) return; to.push(this.doc!);
    const share = this.t / (this.all.line.end || 1); this.doc = d; this.trial = undefined; this.lastKey = ''; this.touch = undefined; this.held = false; this.slid = undefined; this.picked = new Map(); this.leds = new Set([...this.leds].filter((k) => k < d.ring.count)); this.t = share * this.all.line.end; this.requestUpdate();
  }
  private undo() { this.step(this.past, this.next); }
  private redo() { this.step(this.next, this.past); }
  private withDoc(f: () => void) { const share = this.t / (this.all.line.end || 1); f(); this.t = share * this.all.line.end; }

  // ---- files ----
  private async take(file?: File) { if (file) { if (file.size > 40e6) { this.error = 'That file is over 40 MB, too large for a drawing.'; return; } this.load(file.name, new Uint8Array(await file.arrayBuffer())); } }
  async load(name: string, data: Uint8Array) {
    try {
      const doc = openFile(name, data);
      if (this.unsaved && !await sure({ title: 'Open another drawing?', text: 'The light you have made here is not saved, and would be lost.', yes: 'Open it', no: 'Stay here', bad: true })) return;
      this.past = []; this.next = []; this.doc = this.saved = doc; this.trial = undefined; this.leds = new Set(); this.picked = new Map(); this.touch = undefined; this.said = ''; this.error = ''; this.playing = false; this.spot = -1; const has = frames(doc.light) > 0; this.tab = has ? 'light' : 'arm'; if (has && this.room > 0.3) this.room = 0.25;
      this.machine = has || doc.cues.size || doc.ball.length ? CUSTOM : STOCK; this.t = this.all.line.end;
    } catch (e) { this.error = (e as Error).message; }
  }
  /** the open drawing as a .thrl file */
  get current() { return this.doc && { title: this.doc.info.title || this.doc.file, text: this.file.text, problems: this.file.problems }; }
  /** the page goes, and the person knows what is lost */
  forget() { this.saved = this.doc; }
  get unsaved() { return !!this.doc && this.doc.light !== this.saved?.light && frames(this.doc.light) > 0; }
  private save(kind: 'thrl' | 'thr' | 'json') {
    const d = this.doc!, text = kind === 'thrl' ? this.file.text : kind === 'thr' ? writeThr(this.all.out.points, d.info) : saveProject(d), link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: kind === 'json' ? 'application/json' : 'text/plain' })); if (kind === 'json' || (kind === 'thrl' && !d.cues.size)) { this.saved = d; this.requestUpdate(); }
    link.download = `${(d.info.title || d.file).replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'drawing'}.${kind}`; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  }

  // ---- playing ----
  override connectedCallback() {
    super.connectedCallback();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - this.tick) / 1000); this.tick = now;
      if (this.playing && this.doc) { const end = this.all.line.end; this.t = Math.min(end, this.t + dt * (this.rate || Math.max(1, end / 30))); if (this.touch) this.sweep(); if (this.t >= end) { this.finishTouch(); this.playing = false; } }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    addEventListener('beforeunload', (e) => { if (this.unsaved) e.preventDefault(); });
    addEventListener('keydown', this.keys); addEventListener('dragover', this.drag); addEventListener('dragleave', this.drag); addEventListener('drop', this.drag);
  }
  private keys = (e: KeyboardEvent) => {
    const el = e.composedPath()[0] as HTMLInputElement, tag = el.tagName ?? '', typing = /^(SELECT|TEXTAREA)$/.test(tag) || (tag === 'INPUT' && !/^(range|checkbox|color)$/.test(el.type)), cmd = e.metaKey || e.ctrlKey, key = e.key.toLowerCase();
    if (!this.doc || typing || this.hidden) return;
    const lit = this.tab === 'light' && !this.trial, act = (f: () => void) => { e.preventDefault(); f(); };
    if (key === ' ' && !/^(BUTTON|LABEL|SUMMARY)$/.test(tag)) act(() => this.toggle());
    else if (cmd && key === 'z') act(() => (e.shiftKey ? this.redo() : this.undo()));
    else if (!lit) return;
    else if (cmd && key === 'c' && count(this.picked)) act(() => this.copyKeys());
    else if (cmd && key === 'x' && count(this.picked)) act(() => { this.copyKeys(); this.deleteKeys(); });
    else if (cmd && key === 'v' && this.clip.length) act(() => this.pasteKeys());
    else if (cmd && key === 'a') act(() => { this.leds = new Set(this.doc!.light.keys()); });
    else if (cmd) return;
    else if ((key === 'delete' || key === 'backspace') && count(this.picked)) act(() => this.deleteKeys());
    else if (key === 'escape') { if (count(this.picked)) this.picked = new Map(); else this.leds = new Set(); }
    else if (key === 'k' && this.letters) this.holdHere();
    else if ((key === ',' || key === '.') && this.letters) this.jumpKey(key === '.' ? 1 : -1);
    else if ((key === 'arrowleft' || key === 'arrowright') && el.type !== 'range') act(() => this.seek(Math.min(this.all.line.end, Math.max(0, this.t + (key === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 0.01 : 0.001) * this.all.line.end)), true));
  };
  private drag = (e: DragEvent) => { e.preventDefault(); this.over = e.type === 'dragover'; if (e.type === 'drop') void this.take(e.dataTransfer?.files[0]); };
  private toggle() { this.finishTouch(); this.picked = new Map(); this.said = ''; if (!this.playing && this.t >= this.all.line.end - 1e-6) this.t = 0; this.playing = !this.playing; }
  private seek(t: number, keep = false) { this.finishTouch(); this.playing = false; if (!keep) this.picked = new Map(); this.passes = ''; this.t = t; }

  override updated() {
    const head = `${this.doc?.info.title || this.doc?.file} ${!!this.past.length} ${!!this.next.length}`; if (head !== this.head) { this.head = head; this.dispatchEvent(new Event('changed')); }
    if (!this.doc || !this.view) return;
    const { track, line, out, arm, ruler, places: at0 } = this.all, v = this.view, d = this.shown!;
    if (!v.hasUpdated) { void v.updateComplete.then(() => this.requestUpdate()); return; }
    if (this.drawnOn !== v) { this.drawnOn = v; this.track = undefined; }
    if (this.track !== track) { this.track = track; v.setTrack(track); }
    if (this.trial && !this.ghosted) { const o = measure(this.doc, this.machine).out; v.setGhost(new Track(o.points)); this.ghosted = true; } else if (!this.trial && this.ghosted) { v.setGhost(); this.ghosted = false; }
    const b = line.ball(this.t), place = at0.own(line.placeAt(this.t)), marks: Mark[] = [];
    const at = (i: number, color: string, on: boolean) => { const [t, r] = out.points[Math.max(0, i)]; marks.push({ x: r * Math.cos(t), y: r * Math.sin(t), color, on }); };
    if (this.tab === 'light') {
      const seen = new Map<number, string>(), on = new Set([...this.picked.values()].flatMap((x) => [...x]));
      if (!this.playing) for (const k of this.leds) for (const f of d.light[k] ?? []) if (seen.size < 300 || on.has(f.at)) seen.set(f.at, on.has(f.at) ? '#ffd84d' : (f.color ?? '#f4f1ea'));
      for (const [q, color] of seen) { const s = ruler.at(q), i = line.ball(line.timeAt(at0.out(q))); if (s >= 0) marks.push({ x: i.rho * Math.cos(i.theta), y: i.rho * Math.sin(i.theta), color, on: on.has(q) }); }
    } else if (this.tab === 'arm') arm.spots.slice(0, 400).forEach((s, i) => at(s.at, '#ff8f6b', i === this.spot));
    let elbow: [number, number] | undefined;
    if (this.showArm) { const a = b.theta - Math.acos(Math.max(-1, Math.min(1, b.rho))); elbow = [Math.cos(a) / 2, Math.sin(a) / 2]; }
    v.draw({ s: b.s, bx: b.rho * Math.cos(b.theta), by: b.rho * Math.sin(b.theta), leds: d.light.map((f) => lightAt(f, place, ruler, this.t * 1000)), angles: angles(d.ring), chosen: this.tab === 'light' && !this.trial ? this.leds : undefined, room: this.room ** 2, marks, line: this.showLine ? 1 : 0, joins: this.showJoins, arm: elbow });
  }
  private track?: Track; private drawnOn?: SandView;

  // ---- light ----
  private get place() { const { line, places: p } = this.all; return p.own(line.placeAt(this.t)); }
  private goTo(place: number, keep = false) { const { line, places: p } = this.all; this.seek(line.timeAt(p.out(place)), keep); }
  private pick(e: CustomEvent<{ sample: number; pass: number; passes: number }>) {
    const { track, line } = this.all, i = track.seg[e.detail.sample], s = track.s[e.detail.sample], d = e.detail;
    this.seek(i ? line.leave[i - 1] + (line.arrive[i] - line.leave[i - 1]) * ((s - line.s[i - 1]) / (line.s[i] - line.s[i - 1] || 1)) : 0);
    this.passes = d.passes > 1 ? `The line passes here ${d.passes} times. This is pass ${d.pass}; click again for the next.` : '';
  }
  private nearest(): number { const { line, out } = this.all; let i = line.indexAt(this.t); if (this.t <= line.start) return -1; while (i > 0 && out.from[i] < 0) i--; return Math.max(0, out.from[i]); }
  private setCues(k: number, list: readonly Cue[], key = '') { const cues = new Map(this.doc!.cues); if (list.length) cues.set(k, list); else cues.delete(k); this.change({ ...this.doc!, cues }, key); }

  /** Choose LEDs: a click takes one, a drag paints over more, Shift takes the run from the last one, Cmd or Ctrl adds or drops. */
  private led(e: CustomEvent<{ k: number; start: boolean; add: boolean; range: boolean }>) {
    const { k, start, add, range } = e.detail, n = this.doc!.ring.count, now = new Set(this.leds);
    this.finishTouch(); this.picked = new Map();
    if (!start) now.add(k);
    else if (range && this.leds.size) { const up = (k - this.anchor + n) % n, down = (this.anchor - k + n) % n; for (let q = 0; q <= Math.min(up, down); q++) now.add((this.anchor + (up <= down ? q : -q) + n) % n); }
    else if (add) { if (now.has(k)) now.delete(k); else now.add(k); } else { now.clear(); now.add(k); }
    if (start && !range) this.anchor = k;
    this.leds = now;
  }
  private setLight(light: Light) { this.doc = { ...this.doc!, light }; }

  /**
   * A control moved. Picked keyframes change where they are; otherwise the chosen LEDs change where the ball is. While the
   * ball moves this records: the held control takes over from whatever was there until it is let go.
   */
  private value(e: CustomEvent<{ v: Value; done: boolean }>) {
    const { done } = e.detail, d = this.doc!; let v = e.detail.v;
    const ch: Channel = v.color === undefined ? 'bright' : 'color', n = count(this.picked);
    if (!n && !this.leds.size) return;
    if (!this.held) { this.keep(); this.held = true; this.lastKey = ''; }
    if (n && !this.playing) this.setLight(alter(d.light, this.picked, v));
    else {
      const leds = this.touch?.leds ?? [...this.leds], at = this.place, r = this.all.ruler;
      // Choosing a color for an LED that is dark all the way so far should show something.
      if (ch === 'color') { const off = leds.filter((k) => !d.light[k].some((f) => f.bright !== undefined && f.at <= at + SAME) && lightAt(d.light[k], at, r).every((x) => x === 0)); if (off.length) this.setLight(put(this.doc!.light, off, at, { bright: 1 }, false)); }
      if (this.playing) {
        const now = performance.now(), t = this.touch; let l = this.doc!.light;
        if (t && t.ch !== ch) this.finishTouch(false);
        if (!this.touch) { l = put(this.doc!.light, leds, at, v, this.fadeNew); this.touch = { ch, from: at, last: at, when: now, value: v, leds }; }
        else {
          l = clear(l, leds, ch, this.touch.last, at);
          if (now - this.touch.when > 150 && at - this.touch.last > 4e-3) l = put(l, leds, at - 1e-3, this.touch.value, true);
          if (at > this.touch.last + SAME) l = put(l, leds, at, v, true); else l = put(l, leds, this.touch.last, v, true);
          this.touch.last = Math.max(at, this.touch.last); this.touch.when = now; this.touch.value = v;
        }
        this.setLight(l);
      } else this.setLight(put(this.doc!.light, leds, at, v, this.fadeNew));
    }
    if (done) { this.finishTouch(); this.held = false; }
  }
  /** While a control is held still, older keyframes the ball passes give way to it. */
  private sweep() { const t = this.touch!, l = clear(this.doc!.light, t.leds, t.ch, t.last, this.place); if (l.some((f, k) => f !== this.doc!.light[k])) this.setLight(l); }
  private finishTouch(end = true) {
    const t = this.touch; if (!t) return; this.touch = undefined; if (end) this.held = false;
    const l = clear(this.doc!.light, t.leds, t.ch, t.last, this.place); this.setLight(thin(l, t.leds, t.ch, t.from, t.last, this.all.ruler));
  }

  private get allPicked() { return [...this.picked].flatMap(([k, s]) => [...s].map((at) => [k, at] as const)); }
  private choose(e: CustomEvent<{ picked: Picked; place?: number }>) {
    const { picked, place } = e.detail; if (place !== undefined) this.goTo(place); else this.finishTouch();
    this.playing = false; this.picked = picked; if (picked.size) this.leds = new Set(picked.keys());
  }
  private move(e: CustomEvent<{ by: number; done: boolean }>) {
    this.playing = false; const { by, done } = e.detail;
    if (!this.slid) { this.keep(); this.slid = { light: this.doc!.light, picked: this.picked }; }
    const r = slide(this.slid.light, this.slid.picked, by, this.all.ruler); this.setLight(r.light); this.picked = r.picked; if (done) this.slid = undefined;
  }
  private edit(light: Light, picked: Picked = new Map()) { this.finishTouch(); this.playing = false; this.change({ ...this.doc!, light }); this.picked = picked; }
  private copyKeys() { this.clip = copy(this.doc!.light, this.picked, this.all.ruler); this.said = `${this.clip.length} copied`; }
  private pasteKeys() { const r = paste(this.doc!.light, this.clip.filter((c) => c.led < this.doc!.ring.count), this.place, [...this.leds], this.all.ruler); this.edit(r.light, r.picked); this.said = `${count(r.picked)} pasted`; if (r.picked.size) this.leds = new Set(r.picked.keys()); }
  private deleteKeys() { this.edit(remove(this.doc!.light, this.picked)); }
  /** Pin the values the chosen LEDs have here, so a later fade starts from this place. */
  private holdHere() {
    if (!this.leds.size) return; const at = this.place, { light } = this.doc!, r = this.all.ruler; let l = light;
    for (const k of this.leds) l = put(l, [k], at, valueAt(light[k], at, r), this.fadeNew);
    if (this.playing) { this.keep(); this.setLight(l); } else this.edit(l, picks([...this.leds].map((k) => [k, l[k].find((f) => Math.abs(f.at - at) <= SAME)!.at] as const)));
  }
  /** Without a pointer: the keyframes where the ball is. */
  private pickHere() {
    const at = this.place, { light } = this.doc!, on = this.leds.size ? [...this.leds] : [...light.keys()], list = on.flatMap((k) => light[k].filter((f) => Math.abs(f.at - at) <= 1e-4).map((f) => [k, f.at] as const));
    this.finishTouch(); this.playing = false; this.picked = picks(list); this.said = list.length ? '' : 'No keyframe here'; if (list.length) this.leds = new Set(this.picked.keys());
  }
  /** "7-11, 20" as LEDs */
  private typed = (e: Event) => {
    const n = this.doc!.ring.count, to = new Set<number>(), i = e.target as HTMLInputElement;
    for (const m of i.value.matchAll(/(\d+)(?:\s*(?:-|–|to)\s*(\d+))?/g)) for (let k = Number(m[1]), z = Math.min(n - 1, Number(m[2] ?? m[1])); k <= z; k++) to.add(k);
    i.value = ''; this.finishTouch(); this.picked = new Map(); this.leds = to;
  };
  private jumpKey(dir: 1 | -1) {
    const at = this.place, l = this.doc!.light, list = (this.leds.size ? [...this.leds] : [...l.keys()]).flatMap((k) => l[k].map((f) => f.at)), eps = 1e-5;
    const to = dir > 0 ? Math.min(...list.filter((x) => x > at + eps)) : Math.max(...list.filter((x) => x < at - eps)); if (Number.isFinite(to)) this.goTo(to);
  }

  // ---- what you see ----
  /** Undo, Redo and Open another. A page that has its own header puts them there, and draws it again on `changed`. */
  tools() {
    return this.doc ? html`<button @click=${() => this.undo()} ?disabled=${!this.past.length}>Undo</button><button @click=${() => this.redo()} ?disabled=${!this.next.length}>Redo</button><button @click=${(e: Event) => ((e.currentTarget as HTMLElement).nextElementSibling as HTMLInputElement).click()}>Open another</button><input type="file" hidden accept=".thr,.thrl,.svg,.txt,.json" @change=${this.chosen}>` : nothing;
  }
  override render() {
    const d = this.doc;
    return html`${this.bare ? nothing : html`<header class="bar sun"><h1>${d ? html`${d.info.title || d.file}` : html`Sand and light <span>.thr and .svg to .thrl</span>`}</h1>
        ${this.tools()}</header>`}
      <main class=${d && this.tab === 'light' && !this.trial ? 'lit' : ''}>${d ? html`<section class="stage">${this.error ? html`<p class="bad" role="alert">${this.error}</p>` : nothing}<sand-view @pick=${this.pick} @led=${this.led}></sand-view>${this.tab === 'light' && !this.trial ? nothing : this.controls()}</section><aside>${this.trial ? this.trying(this.trial) : html`
        <nav aria-label="Parts of the editor">${([['arm', 'Drawing'], ['light', 'Light'], ['save', 'Save']] as const).map(([k, l]) => html`<button aria-current=${this.tab === k ? 'true' : nothing} @click=${() => { this.finishTouch(); this.tab = k; if (k === 'light' && this.room > 0.3) this.room = 0.25; }}>${l}</button>`)}</nav>
        ${this.tab === 'arm' ? this.armTab() : this.tab === 'light' ? this.lightTab() : this.saveTab()}`}</aside>${this.tab === 'light' && !this.trial ? this.lanePart(d) : nothing}` : this.empty()}</main>`;
  }
  private chosen = (e: Event) => { const i = e.target as HTMLInputElement; void this.take(i.files?.[0]); i.value = ''; };
  private empty() {
    return html`<div class="empty"><div class="drop ${this.over ? 'over' : ''}">
      <p class="big">Drop a drawing here</p><p class="dim">.thr, .thrl or .svg. Watch it draw, see where the arm will struggle, and add light.</p>
      ${this.error ? html`<p class="bad" role="alert">${this.error}</p>` : nothing}
      <button class="main" @click=${(e: Event) => (e.currentTarget as HTMLElement).parentElement!.querySelector('input')!.click()}>Choose a file</button><input type="file" accept=".thr,.thrl,.svg,.txt,.json" @change=${this.chosen}>
      <p class="dim">or try ${EXAMPLES.map((x, i) => html`${i ? ' ' : ''}<button @click=${() => this.load(x.name, new TextEncoder().encode(x.text()))}>${x.label}</button>`)}</p>
      <p><small>Files stay on this computer. Nothing is uploaded.</small></p></div></div>`;
  }
  private controls() {
    const { line, arm } = this.all, end = line.end || 1, X = (i: number) => (line.leave[i] / end) * 1000;
    const check = (label: string, on: boolean, f: (v: boolean) => void) => html`<label><input type="checkbox" .checked=${on} @change=${(e: Event) => f((e.target as HTMLInputElement).checked)}>${label}</label>`;
    return html`<div class="play"><button class="main" @click=${this.toggle}>${this.playing ? 'Pause' : 'Play'}</button>
        <div class="scrub"><input type="range" min="0" max="1" step="0.0005" .value=${String(this.t / end)} aria-label="Place in the drawing" aria-valuetext=${`${Math.round((this.t / end) * 100)}%`} @input=${(e: Event) => this.seek((e.target as HTMLInputElement).valueAsNumber * end)}>
          <svg viewBox="0 0 1000 12" preserveAspectRatio="none" aria-hidden="true">${arm.spots.map((s) => svg`<rect x=${X(s.from)} y="2" width=${Math.max(2, X(s.to) - X(s.from))} height="8"/>`)}</svg></div>
        <output>${clock(this.t)} of ${clock(end)}</output></div>
      <div class="opts"><label>Speed <select @change=${(e: Event) => { this.rate = Number((e.target as HTMLSelectElement).value); }}>${[[0, 'All in 30 seconds'], [1, 'Real time'], [10, '10×'], [60, '60×'], [200, '200×'], [600, '600×']].map(([v, l]) => html`<option value=${v} ?selected=${this.rate === v}>${l}</option>`)}</select></label>
        <span class="jump">Look at ${[10, 25, 50, 75, 100].map((p) => html`<button @click=${() => this.seek((end * p) / 100)}>${p}%</button>`)}</span>
        <label>Room light <input type="range" min="0" max="1" step="0.01" style="width:90px" .value=${String(this.room)} @input=${(e: Event) => { this.room = (e.target as HTMLInputElement).valueAsNumber; }}></label>
        ${check('Whole line', this.showLine, (v) => { this.showLine = v; })}${check('Arm', this.showArm, (v) => { this.showArm = v; })}${this.shown!.svg && !this.trial ? check('Joins', this.showJoins, (v) => { this.showJoins = v; }) : nothing}</div>`;
  }

  private armTab() {
    const d = this.doc!, { arm, out } = this.all, m = this.machine, stock = m.id === 'stock', fixes = this.suggestions;
    const groups = (['turn', 'centre', 'rim', 'swing'] as const).map((k) => ({ k, list: arm.spots.filter((s) => s.kind === k) })).filter((g) => g.list.length);
    const next = (k: Spot['kind']) => { const n = arm.spots.length; let i = this.spot; do i = (i + 1) % n; while (arm.spots[i].kind !== k); this.seek(this.all.line.leave[arm.spots[i].from]); this.spot = i; };
    return html`${d.notes.length ? html`<div class="card">${d.notes.map((n) => html`<p>${n}</p>`)}</div>` : nothing}
      <h2>Time to draw</h2><p class="big">About ${time(arm.total)}</p>
      <div class="grid"><label for="m">Table</label><select id="m" @change=${(e: Event) => this.withDoc(() => { this.machine = (e.target as HTMLSelectElement).value === 'stock' ? STOCK : CUSTOM; this.spot = -1; })}><option value="stock" ?selected=${stock}>Stock Oasis Mini</option><option value="custom" ?selected=${!stock}>Custom firmware (.thrl)</option></select>
        <label for="s">${stock ? 'Speed setting' : 'Ball speed'}</label><span><input id="s" type="number" style="width:84px" min=${stock ? 200 : 1} max=${stock ? 500 : 20} step=${stock ? 50 : 1} .value=${String(stock ? m.setting : m.pace)} @change=${(e: Event) => { const i = e.target as HTMLInputElement, v = i.valueAsNumber; if (!(v >= 1)) { i.value = String(stock ? m.setting : m.pace); return; } const n = stock ? Math.min(500, Math.max(200, v)) : Math.min(20, v); i.value = String(n); this.withDoc(() => { this.machine = stock ? atSetting(n) : { ...m, pace: n }; }); }}> ${stock ? '200 to 500' : 'mm/s'}</span></div>
      <p><small>${!stock ? 'A rough guess from the limits in the firmware: 6 mm/s for the ball and 200 steps/s for each motor.' : m.setting === 500 ? 'An estimate, within 3% of two whole drawings timed on one real table at speed setting 500.' : 'A rougher estimate. Only setting 500 has been timed on a real table.'}</small></p>
      <h2>Where the arm struggles</h2>
      ${groups.length ? html`<ul class="spots">${groups.map(({ k, list }) => { const sum = list.reduce((a, s) => a + s.extra, 0); return html`<li><span>${list.length} ${SPOTS[k][list.length > 1 ? 1 : 0]}. <span class="dim">Costs ${time(sum)}${list.length > 1 ? ', about ' + time(sum / list.length) + ' each' : ''}.</span></span><button @click=${() => next(k)}>${list.length > 1 ? 'Show next' : 'Show'}</button></li>`; })}</ul>` : html`<p>No slow spots.</p>`}
      <p class="dim"><small>Also from the geometry: the shoulder changes direction ${arm.shoulderReversals} times, ${arm.rimReversals} of them in the outer part of the table, where slack in its gears would show most. ${arm.corners ? `${arm.corners} corners ask a joint for a sudden change of speed.` : ''} How much slack there is, and which corners matter, has to be measured on a real table.</small></p>
      <h2>Suggestions</h2>
      <div class="stack">${fixes.map((f) => html`<div class="card"><h3>${f.name}</h3><p>${f.what}</p>${this.compare(f)}<div class="buttons"><button @click=${() => this.try(f)}>Preview</button></div></div>`)}</div>
      ${fixes.length ? nothing : html`<p>No change tried here would save the arm much.</p>`}
      <p><small>Turning the picture or drawing it backwards never helps: the joints make the same moves.</small></p>
      ${d.crossing === 'eye' ? html`<div class="card"><h3>Small eye at the center</h3><div class="grid"><label for="e">Size</label><span><input id="e" type="range" min="0.01" max="0.12" step="0.005" .value=${String(d.eye)} @input=${(e: Event) => this.change({ ...d, eye: (e.target as HTMLInputElement).valueAsNumber }, 'eye')}> ${(d.eye * 98.4).toFixed(1)} mm</span></div><button @click=${() => this.change({ ...d, crossing: 'through' })}>Close the eye</button></div>` : nothing}
      ${out.unwound || out.repaired ? html`<p><small>Tidied at the center without moving the line: ${[out.unwound ? `${out.unwound} needless full ${out.unwound === 1 ? 'turn' : 'turns'} taken out` : '', out.repaired ? `${out.repaired} wrong ${out.repaired === 1 ? 'angle' : 'angles'} put right` : ''].filter(Boolean).join(', ')}.</small></p>` : nothing}
      ${d.svg ? this.svgPart(d) : nothing}`;
  }
  private compare(f: Fix) {
    const row = (l: string, a: number, b: number) => html`<tr><td>${l}</td><td>${time(a)}</td><td>${time(b)}</td></tr>`;
    return html`<table><tr><td></td><th>Now</th><th>After</th></tr>${row('Time to draw', f.before.total, f.after.total)}${f.before.still > 5 ? row('Ball standing still', f.before.still, f.after.still) : nothing}</table><p>${f.moved}.</p>`;
  }
  private try(f: Fix) { this.withDoc(() => { this.trial = { ...f, doc: withNow(f, this.doc!) }; }); this.showLine = true; void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>('.trial h3')?.focus()); }
  private trying(f: Fix) {
    return html`<div class="room"></div><div class="card trial"><h3 tabindex="-1">Previewing: ${f.name}</h3><p>${f.what}</p>${this.compare(f)}<p>Pink shows where your line runs now, wherever the two differ. Your file hasn't changed.</p>
      <div class="buttons"><button class="main" @click=${() => { this.showLine = false; this.change(withNow(f, this.doc!)); }}>Use this</button><button @click=${() => { this.showLine = false; this.withDoc(() => { this.trial = undefined; }); }}>Keep mine</button></div></div>`;
  }
  private svgPart(d: Doc) {
    const { opt, joins, art } = d.svg!, size = opt.size * opt.within, set = (c: Partial<Laid>, key: string) => this.change(rearrange(d, c), key), val = (e: Event) => (e.target as HTMLSelectElement).value;
    return html`<h2>From the SVG</h2><p>${art.strokes.length === 1 ? 'One line, so nothing had to be joined.' : html`${art.strokes.length} shapes in one line. ${joins.hops ? html`${joins.hops} visible ${joins.hops === 1 ? 'join' : 'joins'}, ${(joins.hop * 98.4).toFixed(0)} mm in all.` : 'No visible joins.'}`} ${joins.hops ? html`<button class="plain" @click=${() => { this.showJoins = !this.showJoins; }}>${this.showJoins ? 'Hide joins' : 'Show joins'}</button>` : nothing}</p>
      <div class="grid"><label for="st">Start</label><select id="st" @change=${(e: Event) => set({ start: val(e) as Laid['start'] }, '')}>${[['rim', 'At the rim'], ['centre', 'At the center'], ['drawing', 'On the first shape']].map(([v, l]) => html`<option value=${v} ?selected=${opt.start === v}>${l}</option>`)}</select>
        <label for="en">Finish</label><select id="en" @change=${(e: Event) => set({ end: val(e) as Laid['end'] }, '')}>${[['stay', 'Where the line ends'], ['rim', 'At the rim'], ['centre', 'At the center']].map(([v, l]) => html`<option value=${v} ?selected=${opt.end === v}>${l}</option>`)}</select>
        <label for="sz">Size</label><span><input id="sz" type="range" min="0.3" max="1" step="0.01" .value=${live(size.toFixed(2))} @change=${(e: Event) => { const v = Number(val(e)), within = v > opt.within + 1e-6 ? 1 : opt.within; set({ size: v / within, within }, 'size'); }}> ${Math.round(size * 100)}%</span>
        <label for="tu">Turn</label><span><input id="tu" type="range" min="-180" max="180" step="5" .value=${String(opt.turn)} @change=${(e: Event) => set({ turn: Number(val(e)) }, 'turn')}> ${opt.turn}°</span>
        <span></span><label><input type="checkbox" .checked=${opt.rim} @change=${(e: Event) => set({ rim: (e.target as HTMLInputElement).checked }, '')}> May run along the rim</label></div>
      <p><small>Changing these lays the shapes out again and keeps accepted suggestions.${opt.within < 1 ? ` A size over ${Math.round(opt.within * 100)}% takes the drawing back to the rim.` : ''} Light keyframes stay the same share of the way along.</small></p>`;
  }

  private speedPick() { return html`<label><select aria-label="Playing speed" @change=${(e: Event) => { this.rate = Number((e.target as HTMLSelectElement).value); }}>${[[0, 'All in 30 seconds'], [1, 'Real time'], [10, '10×'], [60, '60×'], [200, '200×'], [600, '600×']].map(([v, l]) => html`<option value=${v} ?selected=${this.rate === v}>${l}</option>`)}</select></label>`; }
  /** Across the bottom of the Light tab: playing, the keyframe tools, and a row for every LED. */
  private lanePart(d: Doc) {
    const { line, ruler } = this.all, n = count(this.picked), at = this.place, kinds = new Set(this.allPicked.map(([k, p]) => { const f = d.light[k].find((x) => x.at === p); return f?.run ? 'timed' : f?.fade; }));
    const seg = (fade: boolean) => (n ? kinds.size === 1 && kinds.has(fade) : this.fadeNew === fade), set = (fade: boolean) => { if (n) this.edit(alter(d.light, this.picked, { fade }), this.picked); else this.fadeNew = fade; };
    return html`<section class="lanes"><div class="tools"><button class="main" @click=${this.toggle}>${this.playing ? 'Pause' : 'Play'}</button>${this.speedPick()}
        <output>${((ruler.at(at) / (ruler.length || 1)) * 100).toFixed(1)}% along, ${clock(this.t)} of ${clock(line.end)}</output>
        <button title="Previous keyframe (,)" aria-label="Previous keyframe" @click=${() => this.jumpKey(-1)}>◀</button><button title="Pin the current values here (K)" ?disabled=${!this.leds.size} @click=${this.holdHere}>Add keyframe</button><button title="Next keyframe (.)" aria-label="Next keyframe" @click=${() => this.jumpKey(1)}>▶</button>
        <span class="seg" role="group" aria-label=${n ? 'How the picked keyframes arrive' : 'How new keyframes arrive'}><button aria-pressed=${seg(false)} title="Change at once when the ball gets there" @click=${() => set(false)}>■ Jump</button><button aria-pressed=${seg(true)} title="Fade in from the keyframe before" @click=${() => set(true)}>◆ Fade</button></span>
        <button title="Pick the keyframes at the ball's place, of the chosen LEDs or of all" @click=${this.pickHere}>Pick here</button><button ?disabled=${!n} @click=${this.copyKeys}>Copy</button><button ?disabled=${!this.clip.length} @click=${this.pasteKeys}>Paste here</button><button ?disabled=${!n} @click=${this.deleteKeys}>Delete</button>
        <span class="dim" role="status">${n ? `${n} picked` : this.said || `${frames(d.light).toLocaleString()} keyframes`}</span><span class="gap"></span>
        <label><input type="checkbox" .checked=${this.only} @change=${(e: Event) => { this.only = (e.target as HTMLInputElement).checked; }}>Chosen only</label>
        <button aria-label="Zoom out" @click=${() => this.lanes?.zoom(2)}>−</button><button aria-label="Zoom in" @click=${() => this.lanes?.zoom(0.5)}>+</button><button @click=${() => this.lanes?.fit()}>Fit</button></div>
      <light-timeline .light=${d.light} .ruler=${ruler} .place=${at} .leds=${this.leds} .picked=${this.picked} .only=${this.only} .stops=${this.stops(d)} @seek=${(e: CustomEvent<{ place: number }>) => this.goTo(e.detail.place)} @led=${this.led} @picked=${this.choose} @slide=${this.move}></light-timeline></section>`;
  }
  private stopsFor?: Doc['cues']; private stopList: number[] = [];
  private stops(d: Doc) { if (this.stopsFor !== d.cues) { this.stopsFor = d.cues; this.stopList = [...d.cues.keys()].map((k) => Math.max(0, k)); } return this.stopList; }

  private lightTab() {
    const d = this.doc!, { ruler } = this.all, n = d.ring.count, chosen = [...this.leds].sort((a, b) => a - b), at = this.place, picked = this.allPicked;
    const values = (picked.length && !this.playing ? picked.slice(0, 200) : chosen.map((k) => [k, at] as const)).map(([k, p]) => valueAt(d.light[k], p, ruler)), one = values[0];
    const names = () => { const out: string[] = []; for (let i = 0; i < chosen.length; i++) { let j = i; while (chosen[j + 1] === chosen[j] + 1) j++; out.push(j > i + 1 ? `${chosen[i]} to ${chosen[j]}` : j > i ? `${chosen[i]}, ${chosen[j]}` : `${chosen[i]}`); i = j; } return out.join(', '); };
    const turn = (by: number) => { this.picked = new Map(); this.leds = new Set(chosen.map((k) => (k + by + n) % n)); }, ring = (r: Partial<Ring>) => this.relay({ ...d.ring, ...r });
    const pick = (list: Iterable<number>) => { this.finishTouch(); this.picked = new Map(); this.leds = new Set(list); }, all = [...d.light.keys()], num = (e: Event) => (e.target as HTMLInputElement).valueAsNumber;
    return html`<h2 aria-live="polite">${!chosen.length ? 'No LED chosen' : chosen.length === n ? `All ${n} LEDs` : `LED ${names()}`}</h2>
      <div class="small"><button @click=${() => pick(all)}>All</button><button @click=${() => pick([])}>None</button><button @click=${() => pick(all.filter((k) => !this.leds.has(k)))}>Invert</button><button @click=${() => pick(all.filter((k) => k % 2 === (chosen[0] ?? 0) % 2))}>Every other</button>
        <button @click=${() => { const deg = (this.all.line.ball(this.t).theta * 180) / Math.PI, k = nearest(d.ring, deg), w = Math.max(1, Math.round(n / 18)); pick(Array.from({ length: 2 * w + 1 }, (_, i) => (k - w + i + n) % n)); }}>By the ball</button><button ?disabled=${!chosen.length} @click=${() => turn(Math.round(n / 2))}>Opposite</button><button aria-label="−1, move the choice down one LED" ?disabled=${!chosen.length} @click=${() => turn(-1)}>−1</button><button aria-label="+1, move the choice up one LED" ?disabled=${!chosen.length} @click=${() => turn(1)}>+1</button></div>
      <div class="grid"><label for="which">LED numbers</label><input id="which" type="text" placeholder="such as 7-11, 20" @change=${this.typed}></div>
      ${one ? html`<light-panel .value=${one} .mixedColor=${values.some((v) => v.color !== one.color)} .mixedBright=${values.some((v) => Math.abs(v.bright - one.bright) > 0.004)} .used=${this.used(d.light)} @value=${this.value}></light-panel>
          <p class=${this.playing ? 'live' : 'dim'}><small>${this.playing ? 'Recording. Changes are written where the ball is.' : picked.length ? `Changes go to ${picked.length === 1 ? 'this keyframe' : `the ${picked.length} picked keyframes`}.${this.timing(d)}` : `Changes go to ${chosen.length === 1 ? 'this LED' : 'these LEDs'} from here on, ${((ruler.at(at) / (ruler.length || 1)) * 100).toFixed(1)}% along.`}</small></p>`
        : html`<p class="dim">Click an LED on the ring, drag over several, or type their numbers. Then set its light here, or press Play and change it while the ball moves.</p>`}
      ${this.passes ? html`<p class="dim" role="status"><small>${this.passes}</small></p>` : nothing}
      <div class="grid"><label for="rl">Room light</label><input id="rl" type="range" min="0" max="1" step="0.01" .value=${String(this.room)} @input=${(e: Event) => { this.room = num(e); }}></div>
      <details ?open=${!frames(d.light)}><summary>Start from a look</summary><p class="dim"><small>Each one becomes keyframes you can change. It replaces the light you have; Undo brings that back.</small></p><div class="stack">${STARTERS.map((s) => html`<button style="text-align:left;white-space:normal" @click=${() => { this.edit(lit(d, s.make(d))); this.said = ''; }}>${s.name}<br><small>${s.about}</small></button>`)}</div>
        ${frames(d.light) ? html`<div class="buttons"><button class="plain" @click=${() => this.edit(d.light.map(() => []))}>Remove all light</button></div>` : nothing}</details>
      <details><summary>Ball speed and rests</summary>${this.ballPart(d)}</details>
      <details><summary>LEDs on the table</summary><div class="grid"><label for="lc">How many</label><input id="lc" type="number" min="1" max=${MAX_LEDS} .value=${String(n)} @change=${(e: Event) => { const v = Math.round(num(e)); if (v >= 1) ring({ count: Math.min(MAX_LEDS, v) }); }}></div>
        <p class="dim"><small>An Oasis Mini has ${OASIS_MINI.count}. LED 0 is on the right, at angle 0, and the numbers go counterclockwise. The .thrl format fixes that, and each table translates it to its own wiring. When you change how many, each LED takes the light of the nearest old one.</small></p></details>
      <details><summary>Keys</summary><label><input type="checkbox" .checked=${this.letters} @change=${(e: Event) => { this.letters = (e.target as HTMLInputElement).checked; try { localStorage.setItem('letters', this.letters ? 'on' : 'off'); } catch { /* for this visit only */ } }}> Use K, comma and full stop as keys</label><div class="keys">${[['Space', 'play or pause'], ['Shift, Cmd or Ctrl click', 'choose a run, or add one'], ['K', 'add a keyframe with the values here'], [', and .', 'previous and next keyframe'], ['← →', 'step along the track; Shift for bigger steps'], ['Cmd or Ctrl C, X, V', 'copy, cut and paste picked keyframes'], ['Delete', 'delete picked keyframes'], ['Cmd or Ctrl Z', 'undo; add Shift to redo'], ['Cmd or Ctrl scroll', 'zoom the timeline; scroll sideways to move']].map(([k, v]) => html`<span><kbd>${k}</kbd></span><span>${v}</span>`)}</div></details>`;
  }
  private relay(to: Ring) { const d = this.doc!; this.finishTouch(); this.picked = new Map(); this.leds = new Set(); this.change({ ...d, ring: to, light: relayout(d.light, d.ring, to) }); }
  private usedFor?: Light; private usedList: string[] = [];
  /** the colors this light uses most, for the palette */
  private used(l: Light) {
    if (this.usedFor === l || this.held) return this.usedList;
    const n = new Map<string, number>(); for (const f of l) for (const x of f) if (x.color) n.set(x.color, (n.get(x.color) ?? 0) + 1);
    const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), list: string[] = [];
    for (const [c] of [...n].sort((a, b) => b[1] - a[1])) { if (list.length === 10) break; if (list.every((x) => { const p = rgb(x), q = rgb(c); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 45; })) list.push(c); }
    this.usedFor = l; return (this.usedList = list);
  }
  /** says so when a picked keyframe came from the file with a time of its own */
  private timing(d: Doc) {
    const ms = [...new Set(this.allPicked.flatMap(([k, p]) => { const r = d.light[k].find((x) => x.at === p)?.run; return [r?.color?.ms, r?.bright?.ms].filter((v) => v !== undefined); }))];
    return ms.length ? ` The change starts here and takes ${ms.length === 1 ? `${+(ms[0] / 1000).toFixed(3)} s` : 'a time'} set in the file. Jump or Fade would replace that.` : '';
  }
  private ballPart(d: Doc) {
    const k = this.nearest(), list = d.cues.get(k) ?? [], num = (e: Event) => (e.target as HTMLInputElement).valueAsNumber, { ruler } = this.all, where = (q: number) => `${((ruler.at(Math.max(0, q)) / (ruler.length || 1)) * 100).toFixed(1)}%`;
    const speed = list.find((c) => c.kind === 'speed'), wait = list.find((c) => c.kind === 'wait'), other = (c: Extract<Cue, { kind: 'speed' | 'wait' }>, on: boolean) => { const at = this.place; this.setCues(k, [...(c.kind === 'speed' && on ? [c] : []), ...list.filter((x) => x.kind !== c.kind), ...(c.kind === 'wait' && on ? [c] : [])], c.kind); this.goTo(at, true); };
    const speeds = d.ball.filter((b) => b.speed !== undefined).length, rests = d.ball.filter((b) => b.rest).length;
    return html`${d.ball.length ? html`<p>This file came with ${speeds} speed ${speeds === 1 ? 'change' : 'changes'} and ${rests} ${rests === 1 ? 'rest' : 'rests'}. They stay as they are when you save.</p>` : nothing}<p class="dim"><small>These act on the drawing's nearest point, at ${where(k)}.</small></p><div class="grid"><label for="sp">Speed</label><span><input id="sp" type="range" min="10" max="100" step="5" .value=${String((speed?.kind === 'speed' ? speed.n : 1) * 100)} @change=${(e: Event) => other({ kind: 'speed', n: num(e) / 100 }, true)}> ${speed?.kind === 'speed' ? `${Math.round(speed.n * 100)}%` : 'no change'}</span>
      <label for="wa">Rest here</label><span><input id="wa" type="number" min="0" max="60" style="width:84px" .value=${String(wait?.kind === 'wait' ? wait.n : 0)} @change=${(e: Event) => { const v = Math.min(60, Math.max(0, num(e) || 0)); other({ kind: 'wait', n: v }, v > 0); }}> seconds</span></div>
      ${d.cues.size ? html`<div class="places">${[...d.cues].sort((a, b) => a[0] - b[0]).map(([q, c]) => html`<button @click=${() => this.goTo(Math.max(0, q))}><span>${where(q)}: ${c.map((x) => (x.kind === 'speed' ? `speed ${Math.round(x.n * 100)}%` : x.kind === 'wait' ? `rest ${x.n} s` : '')).join(', ')}</span></button>`)}</div>${list.length ? html`<button class="plain" @click=${() => this.setCues(k, [])}>Remove the change at ${where(k)}</button>` : nothing}` : nothing}`;
  }

  private saveTab() {
    const d = this.doc!, a = this.all, f = this.file, n = frames(d.light), names: Record<(typeof INFO)[number], string> = { title: 'Title', by: 'By', about: 'About', license: 'License', warning: 'Warning', tags: 'Tags' };
    const set = (k: keyof Info, v: string) => this.change({ ...d, info: { ...d.info, [k]: v } }, k);
    return html`<h2>About this drawing</h2><div class="grid">${INFO.map((k) => html`<label for=${k}>${names[k]}</label><input id=${k} type="text" maxlength="180" .value=${d.info[k] ?? ''} placeholder=${k === 'license' ? 'such as CC-BY-4.0' : k === 'warning' ? 'such as fast flashing light' : k === 'tags' ? 'such as spiral, calm, wipe' : ''} @input=${(e: Event) => set(k, (e.target as HTMLInputElement).value)}>`)}</div><p class="dim"><small>The warning is optional. If something in the drawing could bother somebody, such as fast flashing light, a few words here might help them. It never changes how the drawing plays. Tags are words to find the drawing by, with commas between them.</small></p>
      <h2>Save</h2><div class="stack">${f.problems.length ? html`<div class="card bad"><p>This can't be saved as .thrl:</p>${f.problems.slice(0, 5).map((p) => html`<p>${p}</p>`)}</div>` : nothing}
        <button class="main" ?disabled=${f.problems.length > 0} @click=${() => this.save('thrl')}>Save .thrl</button><p class="dim">${f.rows ? html`The line and its light, for a table that reads THRL: ${n.toLocaleString()} keyframes in ${f.rows.toLocaleString()} light rows, ${f.bytes < 1e6 ? `${Math.ceil(f.bytes / 1e3)} kB` : `${(f.bytes / 1e6).toFixed(1)} MB`}. It opens here again too.` : 'The line. It has no light yet, so the table keeps the light it has.'}${d.cues.size ? html` <span class="bad">Ball speeds and rests set on this page are left out of a .thrl file. Save the project to keep them.</span>` : ''}</p>
        <button @click=${() => this.save('json')}>Save project</button><p class="dim">Everything as it is here, to carry on later. ${this.unsaved ? 'Your light is not saved yet.' : ''}</p>
        <button @click=${() => this.save('thr')}>Save .thr</button><p class="dim">The line only, for any sand table.${a.arm.spots.some((s) => s.kind === 'turn') && this.machine.id === 'stock' ? ' It still stops at the center. The Drawing tab has a suggestion for that.' : ''}</p></div>`;
  }
}
