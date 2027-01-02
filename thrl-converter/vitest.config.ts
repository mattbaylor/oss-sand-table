// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
/** The table's own page borrows from here, so its tests are here too. */
export default defineConfig({ resolve: { alias: { '@thrl': at('src'), lit: at('node_modules/lit'), 'compare-versions': at('node_modules/compare-versions') } } });
