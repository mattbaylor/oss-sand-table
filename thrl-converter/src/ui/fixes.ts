// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { analyse, TABLE_MM, type ArmReport, type Machine } from '../core/arm';
import { shares } from '../core/timeline';
import { mirror } from '../core/light';
import { finish, type Doc, type Laid } from './doc';

export interface Fix { id: string; name: string; what: string; doc: Doc; before: ArmReport; after: ArmReport; moved: string }
export function measure(d: Doc, m: Machine) { const out = finish(d); return { out, arm: analyse(out.points, m, shares(out.points.length, out.cues)) }; }

/** Said in the SVG's settings too, so that laying it out again keeps the change. */
const laid = (d: Doc, change: (o: Laid) => Partial<Laid>): Partial<Doc> => (d.svg ? { svg: { ...d.svg, opt: { ...d.svg.opt, ...change(d.svg.opt) } } } : {});
const mm = (r: number) => `The line moves by up to ${(r * TABLE_MM).toFixed(r * TABLE_MM < 3 ? 1 : 0)} mm`;
/** Changes that would make the drawing easier on this arm. Nothing here touches the drawing: each comes with its own copy. */
export function suggest(d: Doc, m: Machine): Fix[] {
  const { arm: before, out } = measure(d, m), list: Fix[] = [];
  const offer = (id: string, name: string, what: string, moved: string, doc: Doc) => {
    const after = measure(doc, m).arm, saved = before.total - after.total;
    if ((saved > 10 && saved > before.total * 0.02) || (before.still - after.still > 20 && saved > -5)) list.push({ id, name, what, doc, before, after, moved });
  };
  if (d.crossing === 'through' && before.spots.some((s) => s.kind === 'turn')) {
    let e = 0.1;
    for (const x of [0.02, 0.04, 0.06, 0.08]) if (measure({ ...d, crossing: 'eye', eye: x }, m).arm.still < before.still * 0.05) { e = x; break; }
    offer('eye', 'Leave a small eye at the center', 'Each line slides past the center instead of stopping there to turn, so the ball keeps moving and stops churning the middle.', mm(e), { ...d, crossing: 'eye', eye: e });
  }
  if (out.points.some((p) => p[1] > 0.985)) offer('shrink', 'Keep off the last bit of the rim', 'With the arm almost straight, the elbow has to turn a lot to move the ball a little. The drawing is made 4% smaller.', mm(0.04),
    { ...d, ...laid(d, (o) => ({ within: o.within * 0.96 })), points: d.points.map((p) => [p[0], p[1] * 0.96] as const) });
  offer('mirror', 'Mirror the drawing', 'The elbow bends one way, so a curve is easier in one hand than the other. The light is mirrored too.', 'The picture is flipped', { ...d, ...laid(d, (o) => ({ flip: !o.flip, turn: 0 - o.turn })), points: d.points.map((p) => [-p[0], p[1]] as const) });
  return list;
}
/** The drawing a suggestion gives, with the light, title and notes as they are now: those can change while it is on offer. */
export const withNow = (f: Fix, d: Doc): Doc => ({ ...f.doc, info: d.info, ring: d.ring, light: f.id === 'mirror' ? mirror(d.light, d.ring) : d.light });
