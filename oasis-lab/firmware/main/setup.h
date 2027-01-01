/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* First setup: where is the middle? No sensor tells, so a person does, by looking at the ball and at circles in the sand.
 * This part only decides what to do next. It moves nothing and needs no table, so test_setup.c can try it on thousands of
 * made-up tables and people. motion.c does the moving, and has its own guards.
 *
 * Places are elbow angles in motor steps, counted from where the setup began: 0 there, below 0 further in. Near the middle a step
 * is 0.03 mm of ball. The middle itself is at an unknown place, and the elbow's one-way catch lies 494 to 547 steps beyond it. */
#pragma once
#include <stdbool.h>

#define FIND_OUT 1180.0f        /* the ball begins at least halfway out, a person says. Halfway is 1707 steps. We count on no more than 35 mm */
#define FIND_CIRCLES 75         /* no more than this, with the first one that motion.c draws. One more comes at the very end. Usually about 24, about 33 after one wrong answer, and 3 when .fold is known */

typedef enum { SAID_NONE, SAID_YES, SAID_NO, SAID_YELLOW2, SAID_YELLOW, SAID_SAME, SAID_BLUE, SAID_BLUE2, SAID_THERE, SAID_AGAIN } answer_t;
typedef enum {
    F_ROLL,                     /* go to .at slowly. When the person says "there" on the way, stop, set .at to that place and pass SAID_THERE. Else SAID_NONE */
    F_SENSE,                    /* go further in until the elbow switches the sensor, however far. Set .at to that place and pass SAID_YES. Only where that is known to work. SAID_NO: the person wants to find the middle with circles */
    F_LOOK,                     /* go from .at .reach further in, for the place where the elbow switches the sensor, and back. SAID_YES: found it */
    F_CLOSER,                   /* ask: did the ball come closer to the middle? */
    F_DRAW,                     /* draw a circle at .at and ask nothing. Circles are yellow and blue in turn: see .blue */
    F_CIRCLE,                   /* draw a circle at .at, ask: which of the last two was bigger, and at least twice as big? */
    F_STILL,                    /* turn once at .at, ask: did the ball stay where it was? */
    F_FOUND,                    /* .at is the middle */
    F_FAILED                    /* .why says why. Nothing may move any more */
} find_do_t;
typedef struct {
    float at, reach;
    const char *why;
    bool wrong;                 /* the table is at fault, not the answers: lock it */
    bool proven;                /* the ball came closer, so the elbow's motor turns the right way */
    bool blue;                  /* the color of the circle at .at */
    int circles;
    enum { P_BEGIN, P_SENSE, P_ROLL, P_CHECK, P_HUNT, P_NEAR, P_OUT, P_BACK, P_AFRESH, P_LAST } part;
    /* the rest is its own business */
    float last, from, low, high, still, far, near, tried;
    float fold, sum;            /* fold: how far from the sensor's place the middle is, if this table is known to have one. Else 0 */
    int tries, rounds, again, side, times;
    bool unsure;
} find_t;

find_do_t find_begin(find_t *f, float fold);
find_do_t find_next(find_t *f, answer_t a);
