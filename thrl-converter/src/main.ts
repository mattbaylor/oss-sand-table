// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import type { ThrlApp } from './ui/app';
import './ui/app';
import { takeHanded } from './ui/handed';

takeHanded(document.querySelector<ThrlApp>('thrl-app')!);
