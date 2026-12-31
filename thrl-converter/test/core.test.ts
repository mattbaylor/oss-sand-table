// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join as pj } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixCentres } from '../src/core/centre';
import { parsePath } from '../src/core/path';
import { layOut, readSvg } from '../src/core/svg';
import { DRAWN, HOP } from '../src/core/join';
import { parse, Scene, step, writeThr, type Cue, type Item, type Point } from '../src/core/thrl';
import { Timeline } from '../src/core/timeline';
import { analyse, atSetting, COUPLE, CUSTOM, joints, STOCK } from '../src/core/arm';

const F = pj(__dirname, 'fixtures'), bytes = (s: string) => new TextEncoder().encode(s), file = (n: string) => new Uint8Array(readFileSync(pj(F, n)));
const pts = (items: Item[]) => items.flatMap((i) => (i.kind === 'point' ? [i.at] : []));
const len = (p: readonly Point[]) => p.slice(1).reduce((a, q, i) => a + step(p[i], q), 0);
const xy = ([t, r]: Point) => [r * Math.cos(t), r * Math.sin(t)];

describe('the light, against vectors.json from the reference reader', () => {
  for (const c of JSON.parse(readFileSync(pj(F, 'vectors.json'), 'utf8')) as { name: string; file: string; lights: { apply: number[]; read: number[][] }[] }[])
    it(c.name, () => {
      const L = parse(bytes(c.file)).items.filter((i) => i.kind === 'light'), sc = new Scene();
      expect(L.length).toBe(c.lights.length);
      c.lights.forEach(({ apply, read }, i) => {
        sc.apply(L[i].light, L[i].set, apply[0], apply[1], apply[2]);
        for (const [now, s, ball, x, ...rgb] of read) sc.at(x, now, s, ball).forEach((v, k) => expect(Math.abs(v - rgb[k])).toBeLessThan(2e-5));
      });
    });
});

describe('centre crossings', () => {
  const src = pts(parse(file('twin-arc-infinity.thr')).items);
  it('leaves clean crossings alone', () => { const r = fixCentres(src); expect(r.points).toEqual(src.map((p) => [...p])); expect(r.crossings).toBeGreaterThan(80); });
  it('takes out extra whole turns', () => {
    const r = fixCentres([[0, 1], [0, 0], [Math.PI * 7, 0], [Math.PI * 7, 1]]);
    expect(Math.abs(r.points[2][0] - r.points[1][0])).toBeCloseTo(Math.PI, 6); expect(r.unwound).toBe(1);
  });
  it('mends a centre written as theta 0', () => {
    const r = fixCentres([[2, 0.1], [2, 0.02], [0, 0], [2 + Math.PI, 0.02], [2 + Math.PI, 0.1]]);
    expect(r.points.map((p) => +p[0].toFixed(3))).toEqual([2, 2, 2, 5.142, 5.142, 5.142]);
  });
  it('keeps a spiral that starts at the centre', () => { const s: Point[] = [[0, 0], [31.4159, 0.5]]; expect(fixCentres(s).points).toEqual(s); });
  for (const e of [0.02, 0.05]) it(`eye ${e}: never nearer than the eye, never far from the drawing, no jump`, () => {
    const r = fixCentres(src, 'eye', e);
    r.points.slice(1, -1).forEach((p) => expect(p[1]).toBeGreaterThan(e * 0.8));
    const ends = [0, r.points.length - 1];
    r.points.forEach((p, i) => { if (i && !ends.includes(i) && i > 1) expect(step(r.points[i - 1], p)).toBeLessThan(0.16); });
    r.to.forEach((k, i) => { const a = xy(src[i]), b = xy(r.points[k]); expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(e * 1.01); });
    expect(Math.abs(len(r.points) - len(src))).toBeLessThan(len(src) * 0.02);
  });
});

describe('svg', () => {
  it('reads every path command', () => {
    const c = parsePath('m10 10 5 0h5v5l-1.5.5c0 0 1 1 2 2s3 3 4 4q1 1 2 0t2 0a5 5 0 01 5 5zM0 0L1 1z l3 3');
    expect(c.length).toBe(3); expect(c[0].closed).toBe(true); expect(c[2].from).toEqual([0, 0]);
  });
  const opt = { start: 'rim', end: 'stay', rim: true, size: 1, turn: 0 } as const;
  it('one line through every shape', () => {
    const art = readSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g transform="translate(50 50)"><rect x="-30" y="-30" width="20" height="20"/><circle cx="20" cy="20" r="10"/><path d="M0 0L30 -30M-30 30l5 5"/></g><text>hi</text></svg>');
    expect(art.strokes.length).toBe(4); expect(art.notes.length).toBe(1);
    const r = layOut(art, opt), drawn = r.points.reduce((a, p, i) => a + (i && r.how[i] === DRAWN ? step(r.points[i - 1], p) : 0), 0);
    const want = 80 + 20 * Math.PI + 30 * Math.SQRT2 + 5 * Math.SQRT2;
    expect(r.joined.hops).toBeLessThanOrEqual(4); expect(r.points[0][1]).toBeCloseTo(1, 5);
    const R = 30 * Math.SQRT2; // the rectangle's and the lines' far corners
    expect(Math.abs((drawn * R) / want - 1)).toBeLessThan(0.05);
  });
  for (const n of ['twin-arc', 'colorado-flag']) it(`${n}.svg becomes a track with every point in place`, () => {
    const t0 = performance.now(), r = layOut(readSvg(readFileSync(pj(F, `${n}.svg`), 'utf8')), opt), ms = performance.now() - t0;
    const c = fixCentres(r.points), text = writeThr(c.points, { title: n }), p = parse(bytes(text));
    console.log(n, { ms: Math.round(ms), points: c.points.length, crossings: c.crossings, length: len(c.points).toFixed(1), hops: r.joined.hops, hop: r.joined.hopLength.toFixed(3), retraced: r.joined.retraced.toFixed(2), tagged: r.how.filter((h) => h === HOP).length });
    expect(p.items.length).toBe(c.points.length);
  });
  it('300 scattered shapes', () => {
    let s = '';
    for (let i = 0; i < 300; i++) s += `<circle cx="${(i * 37) % 200}" cy="${(i * 91) % 199}" r="${2 + (i % 5)}"/>`;
    const t0 = performance.now(), r = layOut(readSvg(`<svg xmlns="http://www.w3.org/2000/svg">${s}</svg>`), opt);
    console.log('300 shapes', Math.round(performance.now() - t0), 'ms', r.joined.hops, 'hops', r.joined.hopLength.toFixed(2), 'retraced', r.joined.retraced.toFixed(1), 'pts', r.points.length);
  });
});

it('the timeline keeps places, waits and speed', () => {
  const t = new Timeline([[0, 0], [0, 1], [0, 0]], new Map<number, Cue[]>([[1, [{ kind: 'wait', n: 2 }, { kind: 'speed', n: 0.5 }, { kind: 'light', light: 'ring', set: { bright: 1 } }]]]), 0.5);
  expect(t.arrive).toEqual([0, 2, 8]); expect(t.leave[1]).toBe(4); expect(t.events[0]).toMatchObject({ t: 4, s: 1, place: 1 });
  expect(t.ball(6).rho).toBeCloseTo(0.5); expect(t.length).toBe(2);
});

describe('the arm', () => {
  const inf = fixCentres(pts(parse(file('twin-arc-infinity.thr')).items)).points;
  const brief = (r: ReturnType<typeof analyse>) => ({ min: +(r.total / 60).toFixed(1), free: +(r.free / 60).toFixed(1), still: +(r.still / 60).toFixed(1), spots: r.spots.length, kinds: [...new Set(r.spots.map((s) => s.kind))].join(), sh: r.shoulderReversals, el: r.elbowReversals, rim: r.rimReversals, corners: r.corners });
  it('finds every centre stall in Twin Arc Infinity on stock; both firmwares turn there', () => {
    const s = analyse(inf, STOCK), c = analyse(inf, CUSTOM);
    console.log('stock', brief(s), '\ncustom', brief(c));
    expect(s.spots.filter((x) => x.kind === 'turn').length).toBe(90); expect(Math.abs(s.total / 60 / 137 - 1)).toBeLessThan(0.05); expect(s.still / 90).toBeCloseTo(22, 0);
    expect(c.spots.filter((x) => x.kind === 'turn').length).toBe(90); expect(c.still / 90).toBeCloseTo(5120 / 200, 0);
  });
  it('turning the picture or drawing it backwards changes nothing; mirroring can', () => {
    const spiral: Point[] = [[0, 0.05], [60, 0.95]], t = (p: Point[]) => analyse(p, STOCK).total;
    for (const p of [inf, spiral]) {
      expect(t(p.map(([a, r]) => [a + 1.234, r]))).toBeCloseTo(t(p), 6);
      expect(t([...p].reverse())).toBeCloseTo(t(p), 3);
    }
    console.log('mirror: infinity', t(inf), t(inf.map(([a, r]) => [-a, r])), 'spiral', t(spiral), t(spiral.map(([a, r]) => [-a, r])));
  });
  it('is within 5% of the real table on Twin Arc Infinity Eye', () => expect(Math.abs(analyse(pts(parse(file('twin-arc-infinity-eye.thr')).items), STOCK).total / 60 / 136 - 1)).toBeLessThan(0.05));
  it('turns at the centre as long as the rule says at each speed setting', () => { for (const [n, sec] of [[500, 22], [400, 28], [300, 37], [200, 56]]) { const a = analyse(inf, atSetting(n)); console.log('setting', n, brief(a)); expect(a.still / 90).toBeCloseTo(sec, -0.5); } });
  it('eye on stock', () => { for (const e of [0.02, 0.04, 0.06, 0.1]) console.log('eye', e, brief(analyse(fixCentres(inf, 'eye', e).points, STOCK))); });
  it('never folds the elbow past the centre: a half turn there is the shoulder alone', () => {
    const [a0, a1] = joints(0, 0), [b0, b1] = joints(Math.PI, 0); expect(b0 - a0).toBeCloseTo(5120, 6); expect(b1 - a1).toBeCloseTo(COUPLE * 5120, 6);
    for (const [, r] of inf) expect(r).toBeGreaterThanOrEqual(0);
  });
});
