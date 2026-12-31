// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { expect, test } from 'vitest';
import { matches, titles, words } from '../src/core/drawing';
import { keyOf, know } from '../src/ui/shelf';

const file = (...head: string[]) => ['#@ thrl: 1', ...head, '0 0', '1 1'].join('\n');
test('a file says what it is in its first lines', () => {
  expect(words(file('#@ title: Two suns', '#@ by: "Ann \\"A\\" \\\\ Example"', '# a note', '#@ light[1]{point,leds}:', '#@   0,all', '#@ warning: bright'))).toEqual({ title: 'Two suns', by: 'Ann "A" \\ Example', warning: 'bright', tags: [] });
  expect(words(file('#@ tags: Two Suns,calm ,, CALM,  été,Été, two suns,')).tags).toEqual(['Two Suns', 'calm', 'été', 'Été']);
  expect(words(file('#@ tags: "wipe, a \\"b\\""')).tags).toEqual(['wipe', 'a "b"']);
});
test('what does not count', () => {
  expect(words('0 0\n1 1')).toEqual({ tags: [] });
  expect(words('# old\n#@ thrl: 1\n#@ title: No')).toEqual({ tags: [] });
  expect(words(file('#@ title: first', '#@ title: second', '#@ by: "open', `#@ about: ${'x'.repeat(260)}`, '#@ other: y'))).toEqual({ title: 'first', tags: [] });
  expect(words(`${file()}\n#@ title: too late`)).toEqual({ tags: [] });
  expect(words(file('#@ title: Windows').replaceAll('\n', '\r\n')).title).toBe('Windows');
});
test('search takes every word, in any order, without accents or capitals', () => {
  const w = words(file('#@ title: Été calme', '#@ tags: spiral, wipe'));
  expect(matches('SPIRAL ete', 'x.thrl', w)).toBe(true); expect(matches('spiral flag', 'x.thrl', w)).toBe(false);
  expect(matches('comet wipe', 'comet-wipe.thr')).toBe(true); expect(matches(' ', 'x.thr')).toBe(true);
});
test('a changed file is read again', () => {
  const i = { name: 'a.thr', size: 9, changed: 1 }; expect(know(i, '0 0\n1 1')).toMatchObject({ key: keyOf(i), track: [[0, 0], [1, 1]] }); expect(keyOf({ ...i, changed: 2 })).not.toBe(keyOf(i));
});
test('two drawings with one title can be told apart', () => {
  const t = titles(['a.thrl', 'b.thrl', 'comet-wipe.thr'], new Map(['a.thrl', 'b.thrl'].map((f) => [f, { title: 'Suns', tags: [] }])));
  expect([...t.values()]).toEqual(['Suns (a.thrl)', 'Suns (b.thrl)', 'Comet wipe']);
});
