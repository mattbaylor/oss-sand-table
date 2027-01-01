/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* See setup.h. The one thing that must never happen: a person who answers wrongly, or just taps, on a table whose sensor doesn't
 * notice the elbow, folds the arm into its catch. Three things prevent it, and test_setup.c counts how often they fail:
 *  - big steps only while the ball can't have reached the middle yet, wherever it began;
 *  - after every third small step one circle further OUT, where the right answer is "bigger". Who says "smaller" gets both circles again, the smaller
 *    one first, so who always taps the first button never gets further in from there;
 *  - a cap on how far the comparing of circles may move the middle. */
#include "setup.h"
#include <math.h>
#include <string.h>
#define BIG 200.0f              /* 6 mm */
#define SMALL 100.0f            /* 3 mm: the least that everyone sees */
#define OUTER 150.0f            /* the circle further out: between two old lines in the sand, and not on one of them */
#define KEEP 180.0f             /* big steps end at least this far from the middle */
#define PAIRS 16
#define EDGE 14.0f              /* 0.4 mm: the difference between the two circles then changes by 0.8 */

static find_do_t failed(find_t *f, const char *why)
{
    f->why = why;
    return F_FAILED;
}

static find_do_t further_in(find_t *f)
{
    f->step = f->room - BIG >= KEEP ? BIG : SMALL;
    f->room -= f->step;
    f->at -= f->step;
    return F_CIRCLE;
}

static find_do_t compare(find_t *f, float middle, float step)
{
    f->at = f->from = middle;
    f->step = step;
    f->half = FIND_PAIR;
    f->unsure = false;
    f->pairs = f->turn = f->edge = 0;
    return F_PAIR;
}

find_do_t find_begin(find_t *f)
{
    memset(f, 0, sizeof *f);
    f->room = FIND_OUT;
    return further_in(f);
}

static find_do_t circle(find_t *f, answer_t a)
{
    if (f->back) {                      /* this one was drawn further out, on purpose */
        f->back = false;
        if (a == SAID_BIGGER) {
            f->at -= OUTER;
            return further_in(f);
        }
        /* A slip, or the middle already lies behind us: then the circle further out really is the smaller one. In the first version this ended the
         * setup, also for people who were right. So both again, to compare directly, and this time the inner one first. */
        f->unsure = true;
        f->at -= OUTER / 2;
        f->half = -OUTER / 2;
        return F_PAIR;
    }
    if (a == SAID_SMALLER) {
        f->proven = true;
        f->said += f->step == SMALL;
        if (f->said && f->said % 3 == 0 && f->step == SMALL) {
            f->back = true;
            f->at += OUTER;
            return F_CIRCLE;
        }
        return further_in(f);
    }
    if (!f->proven) {
        f->wrong = a == SAID_BIGGER;
        return failed(f, a == SAID_BIGGER ? "the outer arm's motor runs backwards, so this firmware doesn't suit this table"
                                       : "the first circle should have been smaller. Is the ball at least halfway out?");
    }
    /* The ball stood still, so this is about the middle. Or it got bigger: then the middle is about one step back out. */
    return compare(f, f->at + (a == SAID_BIGGER ? f->step : 0), f->step * 0.4f);
}

/* The whole comparing is done twice, and the middle is the mean, if the two agree. On a table whose elbow doesn't switch the sensor, the search for
 * it comes within 20 steps of the catch, so the middle has to be that exact. */
static find_do_t measured(find_t *f, float middle)
{
    if (f->once) {
        if (fabsf(middle - f->first) > 24) {
            return failed(f, "the circles pointed at two different middles. Smooth the sand and start over");
        }
        f->at = (middle + f->first) / 2;
        f->once = false;
        return F_STILL;
    }
    f->once = true;
    f->first = middle;
    return compare(f, middle, 16);
}

/* Two circles, one on either side of the supposed middle, are equal when it is the middle. First by halves towards a place where they look
 * equal. That can still be anywhere in the stretch where an eye sees no difference, so then to both ends of the stretch: halfway is the middle. */
static find_do_t pair(find_t *f, answer_t a)
{
    if (f->unsure) {
        if (a == SAID_SECOND) {         /* the outer one is bigger after all: go on from the inner one */
            f->unsure = false;
            f->at -= OUTER / 2;
            return further_in(f);
        }
        return compare(f, f->at + (a == SAID_FIRST ? OUTER / 2 : 0), SMALL * 0.4f);
    }
    if (++f->pairs > PAIRS) {
        return failed(f, "the circles don't agree on a middle. Smooth the sand and start over");
    }
    if (f->edge) {
        if (a == SAID_SAME) {
            if (fabsf(f->at - f->same) >= 5 * EDGE) {
                return failed(f, "those circles can't have looked the same. Look at each pair again and start over");
            }
            f->at += f->edge * EDGE;
            return F_PAIR;
        }
        if ((a == SAID_FIRST) != (f->edge > 0)) {
            return failed(f, "the circles don't agree on a middle. Smooth the sand and start over");
        }
        if (f->edge > 0) {              /* that was the outer end, now the inner one */
            f->far = f->at;
            f->edge = -1;
            f->at = f->same - EDGE;
            return F_PAIR;
        }
        return measured(f, (f->far + f->at) / 2);
    }
    if (a == SAID_SAME) {
        f->same = f->at;
        f->edge = 1;
        f->at += EDGE;
        return F_PAIR;
    }
    int turn = a == SAID_FIRST ? -1 : 1;   /* the outer circle was bigger: the middle lies further in */
    if (f->turn && turn != f->turn) {
        if (f->step <= 8) {
            return measured(f, f->at + turn * 4);   /* back and forth over a quarter of a millimetre: a sharper eye than we need */
        }
        f->step = fmaxf(8, f->step / 2);
    }
    f->turn = turn;
    f->at += turn * f->step;
    if (fabsf(f->at - f->from) > 160) {
        return failed(f, "the middle isn't where the circles pointed. Smooth the sand and start over");
    }
    return F_PAIR;
}

find_do_t find_next(find_t *f, answer_t a)
{
    if (a == SAID_SMALLER || a == SAID_BIGGER || a == SAID_STILL) {
        return circle(f, a);
    }
    if (a == SAID_FIRST || a == SAID_SECOND || a == SAID_SAME) {
        return pair(f, a);
    }
    if (a == SAID_YES) {
        return F_FOUND;
    }
    if (f->again++) {
        f->wrong = true;
        return failed(f, "the ball doesn't stand still in the middle. The arm may be loose, or this firmware doesn't suit this table");
    }
    return compare(f, f->at, 16);
}
