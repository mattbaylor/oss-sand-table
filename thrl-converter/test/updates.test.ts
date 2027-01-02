// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
// @vitest-environment happy-dom
import { beforeEach, expect, test, vi } from 'vitest';
import { daily, file, later, look, newer, notes, plain, release, state, turn } from '../../oasis-lab/page/src/updates';

const ANSWER = { tag_name: 'v1.1', published_at: '2027-01-15T17:00:00Z', draft: false, prerelease: false, assets: [{ name: 'table-update.bin' }, { name: 'table-matter-update.bin' }, { name: 'table.bin' }] };
const DAY = 86400000, NOW = Date.parse('2027-01-16T12:00:00Z'); let asked: string[] = [], answer: () => Response = () => Response.json(ANSWER);
beforeEach(() => { localStorage.clear(); asked = []; answer = () => Response.json(ANSWER); vi.stubGlobal('fetch', async (u: string) => { asked.push(u); return answer(); }); vi.useFakeTimers({ now: NOW, toFake: ['Date'] }); });

test('what counts as newer', () => {
  for (const [out, runs, want] of [['1.1', '1.0.2', true], ['1.0.10', '1.0.9', true], ['1.1', '1.1', false], ['1.1', '1.1.0', false], ['1.0.2', '1.1', false], ['1.1', '1.1-daily.20270102', true], ['1.0.2', '1.1-daily.20270102', false], ['1.1', '1.1-daily.20270102.2', true],
    ['1.0.2', '1.0.2-rc4', true], ['1.0.3', '1.0.3-try.01021430', true], ['1.0.2', '1.0.2-25-g66ba8e6', false], ['1.1', '1.0.2-25-g66ba8e6-dirty', true], ['1.0.2', '1.0.2-dirty', false]] as const) expect(newer(out, runs), `${out} over ${runs}`).toBe(want);
  for (const v of ['66ba8e6', '1234567', 'unversioned', '', undefined, '1.x']) { expect(plain(v)).toBeUndefined(); expect(newer('1.1', v)).toBeUndefined(); }
});
test('only a finished release with a number counts', () => {
  expect(release(ANSWER)).toEqual({ version: '1.1', published: '2027-01-15T17:00:00Z', files: ['table-update.bin', 'table-matter-update.bin', 'table.bin'] });
  for (const bad of [{ draft: true }, { prerelease: true }, { tag_name: 'v1.1-rc1' }, { tag_name: 'nightly' }, { tag_name: 'v1.1/../../x' }, { tag_name: 7 }]) expect(release({ ...ANSWER, ...bad })).toBeUndefined();
  for (const bad of [undefined, null, 'x', [], {}]) expect(release(bad)).toBeUndefined();
  expect(release({ tag_name: 'v2.0', published_at: 'soon', assets: [{}, null, { name: '../x y' }] })).toEqual({ version: '2.0', published: '', files: [] });
});
test('each build gets its own file, and nobody a guess', () => {
  const r = release(ANSWER)!; expect(notes(r)).toBe('https://github.com/mattbaylor/oss-sand-table/releases/tag/v1.1');
  expect(file(r, 'table')).toEqual({ name: 'table-update.bin', url: 'https://github.com/mattbaylor/oss-sand-table/releases/download/v1.1/table-update.bin' }); expect(file(r, 'matter')!.name).toBe('table-matter-update.bin');
  expect(file(r, 'emulator')).toBeUndefined(); expect(file(r, undefined)).toBeUndefined(); expect(file({ ...r, files: [] }, 'table')).toBeUndefined();
});
test('once a day, and kept in between', async () => {
  await daily(); await daily(); expect(asked).toEqual(['https://api.github.com/repos/mattbaylor/oss-sand-table/releases/latest']); expect(state()).toMatchObject({ on: true, answered: NOW, newest: { version: '1.1' } });
  await daily(NOW + DAY - 1); expect(asked.length).toBe(1); await daily(NOW + DAY); expect(asked.length).toBe(2);
});
test('two at once ask once', async () => { await Promise.all([look(), look(), daily()]); expect(asked.length).toBe(1); });
test('after a failure it waits an hour, and keeps what it knew', async () => {
  await look(); answer = () => { throw new TypeError('offline'); }; await expect(look()).rejects.toThrow('reach GitHub'); expect(state().newest?.version).toBe('1.1');
  localStorage.clear(); asked = []; await daily(); await daily(NOW + 60000); expect(asked.length).toBe(1); await daily(NOW + 3600000); expect(asked.length).toBe(2);
  answer = () => new Response('', { status: 403 }); await expect(look()).rejects.toThrow('too many'); answer = () => new Response('<p>', { status: 200 }); await expect(look()).rejects.toThrow('understands');
});
test('switched off it asks nobody', async () => { turn(false); await daily(); expect(asked).toEqual([]); expect(state().on).toBe(false); turn(true); await daily(); expect(asked.length).toBe(1); });
test('a clock that was once ahead does not stop it', async () => { localStorage.setItem('new-versions', JSON.stringify({ asked: NOW + 900 * DAY, answered: NOW + 900 * DAY })); await daily(); expect(asked.length).toBe(1); });
test('"Not now" is for one version', async () => { await look(); later('1.1'); expect(state().later).toBe('1.1'); await look(); expect(state().later).toBe('1.1'); });
test('storage that is broken or forbidden does no harm', async () => { localStorage.setItem('new-versions', '{'); await daily(); expect(asked.length).toBe(1); });
