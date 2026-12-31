// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { toHex, type Frame, type Light, type Ruler, lightAt } from './light';
import { toLinear, type RGB } from './thrl';

/**
 * Light from a project saved before THRL 1 was locked. Brightness was an amount of light then, and a fade ran evenly along
 * the travelled line; now it is how bright it looks, and a fade runs evenly by point number. Every keyframe stays where it
 * was with the same look, and long fades get a few more so they look the same on the way too.
 */
function before(f: readonly Frame[], at: number, r: Ruler): { color: string; bright: number; light: RGB } {
  const find = (ch: 'color' | 'bright') => { let i = f.length - 1; while (i >= 0 && (f[i].at > at + 1e-6 || f[i][ch] === undefined)) i--; let j = f.findIndex((x) => x.at > at + 1e-6); while (j >= 0 && j < f.length && f[j][ch] === undefined) j++; return [f[i], j < 0 ? undefined : f[j]] as const; };
  const [b0, b1] = find('bright'), [c0, c1] = find('color'), share = (a: number, b: number) => r.travel(a, b, at);
  const bright = b1?.fade ? (b0?.bright ?? 0) + (b1.bright! - (b0?.bright ?? 0)) * share(b0?.at ?? 0, b1.at) : (b0?.bright ?? 0);
  const a = toLinear(c0?.color ?? c1?.color ?? '#ffffff'), b = c0 && c1?.fade ? toLinear(c1.color!) : a, u = c0 && c1?.fade ? share(c0.at, c1.at) : 0, c = a.map((v, i) => v + (b[i] - v) * u) as RGB;
  return { color: toHex(c), bright, light: c.map((v) => v * bright) as RGB };
}
const level = (b: number) => Math.round(b ** (1 / 2.2) * 1e4) / 1e4;
export function carry(l: Light, r: Ruler): Light {
  return l.map((f) => {
    let out: Frame[] = f.map((x) => (x.bright === undefined ? x : { ...x, bright: level(x.bright) }));
    for (let round = 0; round < 7; round++) {
      const next: Frame[] = []; let more = false;
      out.forEach((x, i) => {
        const a = i ? out[i - 1].at : 0; let worst = 0.012, spot = -1;
        if (x.at - a > 0.01 && f.some((y) => y.fade && y.at >= x.at - 1e-6)) for (let q = 1; q < 8; q++) { const at = a + ((x.at - a) * q) / 8, was = before(f, at, r).light, now = lightAt(out, at, r); for (let c = 0; c < 3; c++) { const e = Math.abs(was[c] - now[c]); if (e > worst) { worst = e; spot = at; } } }
        if (spot >= 0) { const v = before(f, spot, r); next.push({ at: spot, fade: true, color: v.color, bright: level(v.bright) }); more = true; }
        next.push(x);
      });
      out = next; if (!more) break;
    }
    return out;
  });
}
