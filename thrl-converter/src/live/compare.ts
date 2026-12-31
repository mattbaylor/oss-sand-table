// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { CUSTOM, TABLE_MM } from '../core/arm';
import { lightAt, Ruler } from '../core/light';
import type { RGB } from '../core/thrl';
import { onTable } from '../core/thrl1';
import { Timeline } from '../core/timeline';
import { along, places, type Doc } from '../ui/doc';
import { measure } from '../ui/fixes';
import { Track } from '../ui/track';

/** What the page needs to know about the table before it can say what the table should do. */
export interface Table {
  leds: number; /** where LED 0 of `Now.leds` sits, in degrees */ zero: number; clockwise: boolean;
  /** the owner's dimmer, 0 to 1 */ dimmer: number;
  /** the most current the ring may draw, in mA; the whole ring is dimmed alike to stay under it. 0: no limit */ limit: number;
  /** ball speed, mm/s */ speed: number;
}
/** What the table is doing at one moment. */
export interface Now {
  /** the table's own clock, s */ t: number; state: string; file: string;
  /** THRL 1's place: 12.25 is a quarter of the way from point 12 to point 13 */ place: number;
  x: number; y: number; /** the light each LED gives, linear, 1 is full */ leds: readonly RGB[];
}
/** mA per colour at full, as the firmware counts it */
const LED_MA = 20;

/** What the file says the table should do, at any place in the track. */
export class Expected {
  readonly track: Track; readonly line: Timeline; readonly points: Doc['points'];
  private readonly ruler: Ruler;
  constructor(readonly doc: Doc, readonly table: Table) {
    // The crossing is left alone: the table plays the points as they are.
    const { out, arm } = measure({ ...doc, crossing: 'through' }, { ...CUSTOM, pace: table.speed || CUSTOM.pace }), at = places(out.to);
    this.points = doc.points; this.track = new Track(doc.points); this.line = new Timeline(out.points, out.cues, 0.3, arm.dur); this.out = at.out; this.ruler = new Ruler(doc.points, undefined, (q) => this.line.reach(at.out(q)) * 1000); this.far = along(doc.points);
  }
  private readonly out: (own: number) => number; private readonly far: number[];
  private clamp(place: number) { return Math.min(this.points.length - 1, Math.max(0, place)); }
  ball(place: number): [number, number] {
    const p = this.clamp(place), i = Math.min(this.points.length - 2, Math.floor(p)), a = this.points[i], b = this.points[i + 1], u = p - i, th = a[0] + (b[0] - a[0]) * u, r = a[1] + (b[1] - a[1]) * u;
    return [r * Math.cos(th), r * Math.sin(th)];
  }
  /** seconds from the first point */
  time(place: number) { return this.line.timeAt(this.out(this.clamp(place))); }
  /** distance along the line, for drawing the sand */
  along(place: number) { const p = this.clamp(place), i = Math.floor(p), a = this.far[i]; return a + ((this.far[i + 1] ?? a) - a) * (p - i); }
  /** LED by LED in the table's own order, after its dimmer and current limit */
  leds(place: number): RGB[] {
    const p = this.clamp(place), full = onTable(this.doc.light.map((f) => lightAt(f, p, this.ruler)), this.table.leds, this.table.zero, this.table.clockwise), d = this.table.dimmer;
    const ma = full.reduce((n, c) => n + c[0] + c[1] + c[2], 0) * d * LED_MA, k = d * (this.table.limit > 0 ? Math.min(1, this.table.limit / Math.max(1, ma)) : 1);
    return full.map((c) => c.map((v) => v * k) as RGB);
  }
}

export interface Gap { /** mm between the ball and where the file puts it */ ball: number; /** the LED furthest off, and how far, in steps of 255 */ led: number; steps: number }
export function gap(e: Expected, now: Now): Gap {
  const [x, y] = e.ball(now.place), want = e.leds(now.place); let led = 0, steps = 0;
  now.leds.forEach((c, k) => c.forEach((v, i) => { const d = Math.abs(v - (want[k]?.[i] ?? 0)) * 255; if (d > steps) { steps = d; led = k; } }));
  return { ball: Math.hypot(now.x - x, now.y - y) * TABLE_MM, led, steps };
}

/** Drawing time by the table's clock against the time the editor would expect, from where the page started to watch. */
export class Pace {
  real = 0; private from = 0; private last?: Now;
  constructor(private readonly e: Expected) {}
  add(now: Now, running: boolean) {
    const was = this.last; this.last = now;
    if (!was || now.place < was.place - 1e-6) { this.real = 0; this.from = now.place; return; }
    if (running && now.t > was.t && now.t - was.t < 5) this.real += now.t - was.t; else if (now.t - was.t >= 5) { this.real = 0; this.from = now.place; } // away too long to know
  }
  get expected() { return this.last ? this.e.time(this.last.place) - this.e.time(this.from) : 0; }
}
