// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
// @vitest-environment happy-dom
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CUSTOM, STOCK } from '../src/core/arm';
import { read, write } from '../src/core/thrl1';
import { frames } from '../src/core/light';
import { EXAMPLES, finish, lit as bakeLook, openFile, places, rearrange, saveProject, STARTERS, type Doc } from '../src/ui/doc';
import { suggest, withNow } from '../src/ui/fixes';

const REF = join(__dirname, 'fixtures/thrl1/thrl1.py'), dir = mkdtempSync(join(tmpdir(), 'thrl-'));
const text = (d: Doc) => { const f = finish(d); return write(f.points, d.light, places(f.to).out, d.info, d.comments); };
const good = (d: Doc) => {
  const t = text(d); expect(read(new TextEncoder().encode(t)).problems).toEqual([]);
  writeFileSync(join(dir, 'x.thrl'), t); expect(execFileSync('python3', ['-I', '-B', REF, 'check', join(dir, 'x.thrl')], { encoding: 'utf8' })).toMatch(/: ok, /);
};
const files = [...['twin-arc-infinity.thr', 'twin-arc-infinity-eye.thr', 'twin-arc.svg', 'colorado-flag.svg', 'dawn-spiral.thrl'].map((n) => [n, new Uint8Array(readFileSync(join(__dirname, 'fixtures', n)))] as const),
  ...EXAMPLES.map((e) => [e.name, new TextEncoder().encode(e.text())] as const)];
describe.each(files)('%s', (name, data) => {
  it('every starter light and every suggestion saves a file the reference reader accepts', () => {
    const d = openFile(name, data); good(d);
    for (const s of STARTERS) {
      const lit = { ...d, light: bakeLook(d, s.make(d)) }; good(lit); expect(frames(lit.light)).toBeGreaterThan(0);
      const back = openFile('x.json', new TextEncoder().encode(saveProject(lit))); expect(back.light).toEqual(lit.light); expect(back.points).toEqual(lit.points); if (s === STARTERS[2]) console.log(name, 'follow:', frames(lit.light), 'keyframes');
      for (const m of [STOCK, CUSTOM]) for (const f of suggest(lit, m)) {
        good(f.doc); expect(['eye', 'shrink', 'mirror']).toContain(f.id); if (s === STARTERS[0]) console.log(name, m.id, f.id, `${(f.before.total / 60).toFixed(1)} -> ${(f.after.total / 60).toFixed(1)} min, still ${f.before.still.toFixed(0)} -> ${f.after.still.toFixed(0)} s;`, f.moved);
        expect(frames(withNow(f, lit).light)).toBe(frames(lit.light));
      }
    }
    if (d.svg) good(rearrange({ ...d, light: bakeLook(d, STARTERS[3].make(d)) }, { start: 'centre', end: 'rim', size: 0.7, turn: 20, rim: false }));
  }, 60000);
});
it('says what is wrong with a file it cannot use', () => {
  expect(() => openFile('x.thr', new TextEncoder().encode('hello'))).toThrow(/No drawing/);
  expect(() => openFile('x.svg', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><text>a</text></svg>'))).toThrow(/No lines/);
});
it('has nothing to warn about in a file with speeds, rests or timed fades', () => {
  const open = (head: string) => openFile('x.thrl', new TextEncoder().encode(`#@ thrl: 1\n#@ leds: 43\n#@ points: 3\n${head}0 0\n1 1\n2 0.5\n`)).notes, light = (cols: string, row: string) => `#@ light[1]{${cols}}:\n#@   ${row}\n`;
  expect(open('#@ ball[1]{point,rest}:\n#@   1,500\n')).toEqual([]); expect(open(light('point,leds,color,ms', '0,all,"#ffffff",500'))).toEqual([]); expect(open(light('point,leds,color', '0,all,"#ffffff"'))).toEqual([]);
});
it('keeps a warning in a saved file and in a project', () => {
  const line = '#@ warning: fast flashing light', d = openFile('x.thrl', new TextEncoder().encode(`#@ thrl: 1\n${line}\n0 0\n1 1\n`));
  expect(d.info.warning).toBe('fast flashing light'); expect(d.notes).toEqual([]); expect(text(d).split('\n')).toContain(line);
  expect(openFile('x.json', new TextEncoder().encode(saveProject(d))).info.warning).toBe('fast flashing light');
  expect(text({ ...d, info: { ...d.info, warning: '' } })).not.toContain('warning');
});
it('keeps tags, and writes them as one tidy line', () => {
  const open = (line: string) => openFile('x.thrl', new TextEncoder().encode(`#@ thrl: 1\n${line}\n0 0\n1 1\n`)), saved = (line: string) => text(open(line)).split('\n').filter((l) => l.startsWith('#@ tags'));
  expect(saved('#@ tags: spiral, calm, wipe')).toEqual(['#@ tags: spiral, calm, wipe']); expect(saved('#@ tags: "spiral, calm"')).toEqual(['#@ tags: spiral, calm']);
  expect(saved('#@ tags: Two Suns,calm ,, CALM, two suns,')).toEqual(['#@ tags: Two Suns, calm']); expect(saved('#@ tags: ,')).toEqual([]);
  const odd = saved('#@ tags: "a: b, \\"slow\\""'); expect(odd).toEqual(['#@ tags: "a: b, \\"slow\\""']); expect(saved(odd[0])).toEqual(odd);
  const full = '#@ tags: ' + Array.from({ length: 49 }, (_, k) => `t${100 + k}`).join(','); expect(full.length).toBe(253); expect(saved(full)).toEqual([full]);
  const long = text({ ...open('#@ by: me'), info: { tags: Array.from({ length: 60 }, (_, k) => `tag${100 + k}`).join(', ') } }).split('\n').find((l) => l.startsWith('#@ tags'))!; expect(long.length).toBeLessThanOrEqual(255); expect(long).toMatch(/,tag\d{3}$/);
  expect(openFile('x.json', new TextEncoder().encode(saveProject(open('#@ tags: spiral, calm')))).info.tags).toBe('spiral, calm');
});
