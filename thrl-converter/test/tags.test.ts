// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { expect, test } from 'vitest';
import { addTags, countTags, MOST_TAGS, suggest } from '../src/core/tags';

const used = countTags([{ tags: ['wipe', 'spiral'] }, { tags: ['Spiral', 'calm'] }, { tags: ['spiral', 'landscape'] }, { tags: ['wipe', 'été'] }]), names = (typed: string, have: string[] = []) => suggest(typed, used, have).list.map((u) => u.tag);
test('the most used tags come first, however they are written', () => {
  expect(used.map((u) => [u.tag, u.count])).toEqual([['spiral', 3], ['wipe', 2], ['calm', 1], ['été', 1], ['landscape', 1]]);
  expect(names('', ['wipe'])).toEqual(['spiral', 'calm', 'été', 'landscape']);
});
test('a list that is no list does no harm', () => {
  for (const x of [undefined, null, 'x', {}, [null, 1, {}, { tags: 'spiral' }, { tags: [1, null, 'a\nb', 'x'.repeat(61)] }]]) expect(countTags(x)).toEqual([]);
});
test('tags in use are offered for what was typed, also when it is spelled a little differently', () => {
  expect(names('sp')).toEqual(['spiral']); expect(names('SCAPE')).toEqual(['landscape']); expect(names('ete')).toEqual(['été']);
  expect(names('spirals')).toEqual(['spiral']); expect(names('sprial')).toEqual(['spiral']); expect(names('landscpae')).toEqual(['landscape']);
  expect(names('flower')).toEqual([]); expect(names('spiral', ['Spiral'])).toEqual([]);
  expect(suggest('Spiral ', used, []).same).toBe(true); expect(suggest('spirals', used, []).same).toBe(false);
});
test('a tag in use keeps its spelling, a new one is taken as it is, none comes twice', () => {
  expect(addTags(['calm'], 'SPIRAL, Snow, calm,, snow', used)).toEqual(['calm', 'spiral', 'Snow']);
  expect(addTags(['a'.repeat(MOST_TAGS - 3)], 'bc', used)).toBeUndefined(); expect(addTags(['a'.repeat(MOST_TAGS - 3)], 'b', used)).toHaveLength(2);
});
