// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { readdirSync, readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { compare, look } from '../../site/shared/check';
import { licenseOf } from '../../site/shared/licenses';
import { takeHanded } from '../src/ui/handed';

const file = (...head: string[]) => new TextEncoder().encode(['#@ thrl: 1', ...head, '0 0', '1 1'].join('\n'));
const good = ['#@ title: Two suns', '#@ by: Ann', '#@ tags: calm', '#@ license: CC-BY-4.0'];
test('the drawings on the site may be shared', () => {
  const dir = new URL('../../site/public/drawings/', import.meta.url), all = readdirSync(dir).map((n) => look(n, readFileSync(new URL(n, dir)))); compare(all);
  expect(all.length).toBeGreaterThan(5); expect(all.flatMap((l) => l.problems)).toEqual([]);
});
test('what keeps a drawing out', () => {
  const why = (name: string, bytes: Uint8Array) => look(name, bytes).problems.join('\n'); expect(why('two-suns.thrl', file(...good))).toBe('');
  for (const [i, word] of ['title', 'who made it', 'tags', 'license'].entries()) expect(why('a.thrl', file(...good.filter((_, k) => k !== i)))).toContain(word);
  expect(why('a.thrl', file(...good.slice(0, 3), '#@ license: CC-BY-ND-4.0'))).toContain('isn’t one of the three');
  for (const name of ['a.thr', 'a b.thrl', '../a.thrl', `${'x'.repeat(23)}.thrl`, '.thrl']) expect(why(name, file(...good))).toContain('the name');
  expect(why('a.thrl', file(...good, '#@ about: a\u202eb'))).toContain('can’t be seen'); expect(why('a.thrl', new TextEncoder().encode('#!/bin/sh\nrm -rf x\n'))).toContain('first line');
  expect(why('a.thrl', new Uint8Array([0x4d, 0x5a, 0, 1, 2, 255]))).toContain('can’t be seen'); expect(why('a.thrl', file(...good, 'x'.repeat(1_000_001)))).toContain('MB');
});
test('beside the others', () => {
  const a = look('a.thrl', file(...good)), b = look('b.thrl', file(...good)), c = look('A.thrl', file(...good, '#@ about: other')); compare([a, b, c]);
  expect(b.problems.join()).toContain('same file as a.thrl'); expect(c.problems.join()).toContain('capitals'); expect(c.notes.join()).toContain('same line as b.thrl');
});
test('a license is known however it is spelled', () => { expect([' cc by-sa 4.0 ', 'CC0', 'cc0-1.0', 'CC BY 4.0', 'CC BY-NC 4.0', undefined].map((l) => licenseOf(l)?.id)).toEqual(['CC-BY-SA-4.0', 'CC0-1.0', 'CC0-1.0', 'CC-BY-4.0', undefined, undefined]); });
test('the editor takes a file only from the page that opened it', () => {
  const heard: ((e: unknown) => void)[] = [], from = { postMessage: vi.fn() }, load = vi.fn();
  vi.stubGlobal('window', { opener: from, addEventListener: (_: string, f: (e: unknown) => void) => heard.push(f), removeEventListener: () => heard.pop() }); vi.stubGlobal('location', { protocol: 'https:', origin: 'https://thrl.ing' });
  takeHanded({ load } as never); expect(from.postMessage).toHaveBeenCalledWith('editor-ready', 'https://thrl.ing');
  const data = { name: 'a.thrl', bytes: new ArrayBuffer(2) }, say = (e: object) => heard[0]?.({ source: from, origin: 'https://thrl.ing', data, ...e });
  say({ source: {} }); say({ origin: 'https://example.com' }); say({ data: { name: 'a.thrl', bytes: 'text' } }); say({ data: null }); expect(load).not.toHaveBeenCalled();
  say({}); expect(load).toHaveBeenCalledWith('a.thrl', new Uint8Array(2)); say({}); expect(load).toHaveBeenCalledTimes(1); vi.unstubAllGlobals();
});
