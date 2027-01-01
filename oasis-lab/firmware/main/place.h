/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * The elbow's place, kept while it moves. See place.c. Only the motor task calls it, and motion_init() before that task runs. */
#pragma once
#include <stdbool.h>
bool place_load(float *at, bool *cut);  /* false: not known. cut: the power went while the next record was written, so this one is older than usual */
void place_put(float at);       /* in steps from folded. Returns at once; a task of its own writes it */
void place_wait(void);          /* until it is written. Only while the arm stands still, and before place_room() */
void place_lost(void);          /* from here on it isn't known */
bool place_full(void);          /* stand still soon, and call place_room(): it erases, which takes half a second */
void place_room(void);
/* In any block that saves, renames or deletes a file: it says so until the end of the block. */
#define SAVING __attribute__((cleanup(place_saved), unused)) int saving_ = place_saving()
int place_saving(void);
void place_saved(int *unused);
extern unsigned place_us;
extern int place_behind;
