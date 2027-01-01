/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* First setup: where is the middle? No sensor tells, so a person does, by looking at circles in the sand.
 * This part only decides what to draw next. It moves nothing and needs no table, so test_setup.c can try it on thousands of
 * made-up tables and people. motion.c does the moving, and has its own guards.
 *
 * Places are elbow angles in motor steps, counted from where the setup began: 0 there, below 0 further in. Near the middle a step
 * is 0.03 mm of ball. The middle itself is at an unknown place, and the elbow's one-way catch lies 494 to 547 steps beyond it. */
#pragma once
#include <stdbool.h>

#define FIND_OUT 1180.0f        /* the ball begins at least halfway out, a person says. Halfway is 1707 steps. We count on no more than 35 mm */
#define FIND_PAIR 150.0f        /* the two circles to compare lie this far on either side of the supposed middle */

typedef enum { SAID_NONE, SAID_YES, SAID_NO, SAID_SMALLER, SAID_STILL, SAID_BIGGER, SAID_FIRST, SAID_SECOND, SAID_SAME, SAID_AGAIN } answer_t;
typedef enum {
    F_CIRCLE,                   /* go to .at, draw a circle there, ask: smaller than the one before, bigger, or did the ball stand still? */
    F_PAIR,                     /* draw a circle at .at + .half and one at .at - .half, ask which was bigger. .half changes its sign every time */
    F_STILL,                    /* go to .at, turn once, ask: did the ball stay where it was? */
    F_FOUND,                    /* .at is the middle */
    F_FAILED                    /* .why says why. Nothing may move any more */
} find_do_t;
typedef struct {
    float at, half;             /* half: FIND_PAIR, or less while .unsure; below 0 when the inner one comes first */
    const char *why;
    bool wrong;                 /* the table is at fault, not the answers: lock it */
    bool proven;                /* a circle came out smaller, so the elbow's motor turns the right way */
    bool unsure;                /* two circles on the way in, before the middle is near */
    /* the rest is its own business */
    float room, step, from, same, far, sum;
    int said, pairs, turn, edge, again, rounds, times;
    bool wide;
} find_t;

find_do_t find_begin(find_t *f);
find_do_t find_next(find_t *f, answer_t a);
