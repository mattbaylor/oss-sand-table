/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * The elbow's place, kept while it moves. See place.c. Only the motor task uses it, and motion_init() before that task runs. */
#pragma once
#include <stdbool.h>
bool place_load(float *at, bool *cut);  /* false: not known. cut: the power went while the next record was written, so this one is older than usual */
bool place_put(float at);       /* in steps from folded */
void place_lost(void);          /* from here on it isn't known */
bool place_full(void);          /* stand still soon, and call place_room(): it erases, which takes half a second */
void place_room(void);
extern unsigned place_us;
