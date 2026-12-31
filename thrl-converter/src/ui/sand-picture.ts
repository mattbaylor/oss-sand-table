// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import type { Point } from '../core/drawing';
import type { SandView } from './sand-view';
import './sand-view';
import { Track } from './track';

let maker: SandView | undefined, turn: Promise<unknown> = Promise.resolve();
/** A finished drawing in the sand, in even light: a square webp, `side` pixels wide. Drawn out of sight, one after another. */
export function pictureOf(track: readonly Point[], side = 640): Promise<Blob | undefined> {
  const mine = turn.then(async () => {
    if (!track.length) return undefined;
    if (!maker) { maker = document.createElement('sand-view'); maker.inert = true; maker.ariaHidden = 'true'; Object.assign(maker.style, { position: 'fixed', top: '0', left: '0', width: '1px', height: '1px', visibility: 'hidden' }); document.body.append(maker); }
    await maker.updateComplete; const t = new Track(track.map(([a, r]) => [a, r])); maker.setTrack(t); return maker.picture(t.size - 1, side);
  });
  turn = mine.catch(() => {}); return mine;
}
