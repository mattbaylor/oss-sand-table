/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* See setup.h. The one thing that must never happen: a person who answers wrongly, or just taps, on a table whose sensor doesn't
 * notice the elbow, folds the arm into its catch. Three things prevent it, and test_setup.c counts how often they fail:
 *  - big steps only while the ball can't have reached the middle yet, wherever it began;
 *  - after every third small step two circles to compare directly. No answer is wrong: each one only says where to go on. Two circles swap their
 *    order every time, so one button doesn't always mean "further in";
 *  - a cap on how far the comparing of circles may move the middle. */
#include "setup.h"
#include <math.h>
#include <string.h>
#define BIG 200.0f              /* 6 mm */
#define SMALL 100.0f            /* 3 mm: the least that everyone sees */
#define OUTER 150.0f            /* how far apart those two are: the outer one lies between two old lines in the sand, and not on one of them */
#define KEEP 180.0f             /* big steps end at least this far from the middle */
#define PAIRS 16
#define ROUNDS 3
#define EDGE 14.0f              /* 0.4 mm: the difference between the two circles then changes by 0.8 */
#define WIDE (3.5f * EDGE)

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

/* Two circles on the way in: the inner one at .at, the other one further out. */
static find_do_t two(find_t *f, float apart)
{
    f->unsure = true;
    f->at += apart / 2;
    f->half = -apart / 2;
    return F_PAIR;
}

static find_do_t pairs_at(find_t *f, float middle, float step)
{
    f->at = middle;
    f->step = step;
    f->half = FIND_PAIR;
    f->unsure = false;
    f->pairs = f->turn = f->edge = 0;
    return F_PAIR;
}

static find_do_t compare(find_t *f, float middle, float step)
{
    f->from = middle;
    return pairs_at(f, middle, step);
}

/* The answers don't fit together. Near the middle the two circles differ by less than a millimetre, so that happens to everyone. Compare once more
 * from the best guess, and only after some rounds say that it doesn't work. .from stays, so the rounds can't wander off. */
static find_do_t once_more(find_t *f, float guess)
{
    if (f->rounds++ >= ROUNDS) {
        return failed(f, "the circles don't agree on a middle. Smooth the sand and start over");
    }
    return pairs_at(f, guess, 16);
}

find_do_t find_begin(find_t *f)
{
    memset(f, 0, sizeof *f);
    f->room = FIND_OUT;
    return further_in(f);
}

static find_do_t circle(find_t *f, answer_t a)
{
    if (a == SAID_SMALLER) {
        f->proven = true;
        f->said += f->step == SMALL;
        if (f->said && f->said % 3 == 0 && f->step == SMALL) {
            return two(f, OUTER);
        }
        return further_in(f);
    }
    if (!f->proven) {
        return two(f, f->step);         /* the first circle should be smaller. Before anything is said about the table, both again */
    }
    /* The ball stood still, so this is about the middle. Or it got bigger: then the middle is about one step back out. */
    return compare(f, f->at + (a == SAID_BIGGER ? f->step : 0), f->step * 0.4f);
}

/* The whole comparing is done twice, and the middle is the mean, if the two agree. Who sees no difference over a wide stretch gets a third time,
 * because then each one is less exact. On a table whose elbow doesn't switch the sensor, the search for it comes within 20 steps of the catch, so
 * the middle has to be that exact. */
static find_do_t measured(find_t *f, float middle, float stretch)
{
    if (stretch > WIDE) {
        f->wide = true;
    }
    if (f->times && fabsf(middle - f->sum / f->times) > 24) {
        f->sum = middle;            /* two different middles: believe the newer one, and check that */
        f->times = 1;
        return once_more(f, middle);
    }
    f->sum += middle;
    if (++f->times < (f->wide ? 3 : 2)) {
        return compare(f, middle, 16);
    }
    f->at = f->sum / f->times;
    f->sum = f->times = 0;
    return F_STILL;
}

/* Two circles, one on either side of the supposed middle, are equal when it is the middle. First by halves towards a place where they look
 * equal. That can still be anywhere in the stretch where an eye sees no difference, so then to both ends of the stretch: halfway is the middle. */
static find_do_t pair(find_t *f, answer_t a)
{
    bool outer = a != SAID_SAME && (a == SAID_FIRST) == (f->half > 0);     /* the outer one was bigger: the middle lies further in */
    bool inner = a != SAID_SAME && !outer;
    f->half = -f->half;                 /* the next two the other way round, so that one button doesn't always mean the same way */
    if (f->unsure) {
        if (outer) {                    /* go on from the inner one */
            f->unsure = false;
            f->proven = true;
            f->at -= fabsf(f->half);
            return further_in(f);
        }
        if (!f->proven) {
            f->wrong = inner;
            return failed(f, inner ? "the outer arm's motor runs backwards, so this firmware doesn't suit this table"
                                             : "the first circle should have been smaller. Is the ball at least halfway out?");
        }
        return compare(f, inner ? f->at + fabsf(f->half) : f->at, SMALL * 0.4f);
    }
    if (++f->pairs > PAIRS) {
        return once_more(f, f->edge ? f->same : f->at);
    }
    if (f->edge) {
        if (a == SAID_SAME) {
            if (fabsf(f->at - f->same) >= 5 * EDGE) {
                return once_more(f, f->same);
            }
            f->at += f->edge * EDGE;
            return F_PAIR;
        }
        if (outer != (f->edge > 0)) {
            return once_more(f, f->same);
        }
        if (f->edge > 0) {              /* that was the outer end, now the inner one */
            f->far = f->at;
            f->edge = -1;
            f->at = f->same - EDGE;
            return F_PAIR;
        }
        return measured(f, (f->far + f->at) / 2, f->far - f->at);
    }
    if (a == SAID_SAME) {
        f->same = f->at;
        f->edge = 1;
        f->at += EDGE;
        return F_PAIR;
    }
    int turn = outer ? -1 : 1;
    if (f->turn && turn != f->turn) {
        if (f->step <= 8) {
            return measured(f, f->at + turn * 4, 0);   /* back and forth over a quarter of a millimetre: a sharper eye than we need */
        }
        f->step = fmaxf(8, f->step / 2);
    }
    f->turn = turn;
    f->at += turn * f->step;
    if (f->at - f->from < -160 && !f->times && f->rounds++ < ROUNDS) {
        f->unsure = false;              /* the outer one is bigger every time, so the middle is still far: go on with smaller circles */
        f->room -= f->from - f->at;
        return further_in(f);
    }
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
