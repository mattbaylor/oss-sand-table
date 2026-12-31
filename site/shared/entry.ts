// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import type { Words } from '@thrl/core/drawing';
import type { Item } from '@thrl/ui/shelf';

/** mm/s, for the times shown */
export const SPEED = 6;
/** A shared drawing as the directory's index has it: what a table says of its own files, and what the file says of itself. `changed` is another number when the file is. */
export interface Shared extends Item, Words { changed: number; /** how long it takes at SPEED */ seconds: number }
