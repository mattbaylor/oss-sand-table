/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* See setup.h. Three parts: smaller circles until the ball is near the middle, then a few places around it until the ball stands still, and last
 * a little further out and in, until it just begins to move. Halfway between those two is the middle.
 *
 * The one thing that must never happen: a person who answers wrongly, or just taps, on a table whose sensor doesn't notice the elbow, folds the
 * arm into its catch. Three things prevent it, and test_setup.c counts how often they fail:
 *  - big steps only while the ball can't have reached the middle yet, wherever it began;
 *  - after every third small step two circles to compare directly. No answer is wrong: each one only says where to go on. The inner one
 *    comes first, so "further in" is the first button for one circle and the last one for two, and nobody gets there with one button;
 *  - a cap on how far the last two parts may move the middle, and on how often they begin again. */
#include "setup.h"
#include <math.h>
#include <string.h>
#define BIG 200.0f              /* 6 mm */
#define SMALL 100.0f            /* 3 mm: the least that everyone sees */
#define OUTER 150.0f            /* how far apart two circles to compare are: the outer one lies between two old lines in the sand, and not on one of them */
#define KEEP 180.0f             /* big steps end at least this far from the middle */
#define NEAR 30.0f              /* 0.9 mm: from place to place in search of one where the ball stands still */
#define EDGE 14.0f              /* 0.4 mm: from place to place until the ball begins to move */
#define EDGES 7
#define ROUNDS 3
#define AGREE 16.0f             /* 0.5 mm */
#define WIDE 70.0f              /* who sees the ball stand still over more than this, 2 mm, measures less exactly: a third time */
#define NARROW 50.0f            /* still in only two places: also a third time, in case one was a slip */
#define LEAST 40.0f             /* the ball has to stand still in two places next to each other. One could be a slip */

static find_do_t failed(find_t *f, const char *why)
{
    f->why = why;
    return F_FAILED;
}

static find_do_t further_in(find_t *f)
{
    f->part = P_IN;
    f->step = f->room - BIG >= KEEP ? BIG : SMALL;
    f->room -= f->step;
    f->at -= f->step;
    return F_CIRCLE;
}

/* Two circles on the way in: the inner one at .at, the other one further out. */
static find_do_t two(find_t *f, float apart)
{
    f->part = P_TWO;
    f->at += apart / 2;
    f->half = -apart / 2;
    return F_PAIR;
}

/* The middle is within half a small step of here. */
static find_do_t near(find_t *f, float middle)
{
    f->part = P_NEAR;
    f->from = f->at = middle;
    f->tries = 0;
    return F_STILL;
}

static find_do_t edges(find_t *f)
{
    f->part = P_OUT;
    f->still = f->at;
    f->at += EDGE;
    return F_STILL;
}

/* The answers don't fit together: a slip somewhere. Begin again a little further out, and only after some rounds say that it doesn't work. */
static find_do_t once_more(find_t *f)
{
    if (f->rounds++ >= ROUNDS) {
        return failed(f, "the ball doesn't stand still anywhere near the middle. Smooth the sand and start over");
    }
    f->said = 0;
    f->at = f->from;
    return two(f, OUTER);
}

find_do_t find_begin(find_t *f)
{
    memset(f, 0, sizeof *f);
    f->room = FIND_OUT;
    return further_in(f);
}

static find_do_t going_in(find_t *f, answer_t a)
{
    if (a == SAID_STILL && f->proven) {
        f->from = f->at;
        return edges(f);
    }
    if (a == SAID_SMALLER) {
        f->proven = true;
        f->said += f->step == SMALL;
        return f->said && f->said % 3 == 0 && f->step == SMALL ? two(f, OUTER) : further_in(f);
    }
    if (!f->proven) {
        return two(f, f->step);         /* the first circle should be smaller. Before anything is said about the table, both again */
    }
    return near(f, f->at + f->step);    /* it got bigger, so the middle is about one step back out */
}

static find_do_t which(find_t *f, answer_t a)
{
    bool outer = a != SAID_SAME && (a == SAID_FIRST) == (f->half > 0);     /* the outer one was bigger: the middle lies further in */
    bool inner = a != SAID_SAME && !outer;
    float half = fabsf(f->half);
    if (outer) {
        f->proven = true;
        f->at -= half;
        return further_in(f);
    }
    if (!f->proven) {
        f->wrong = inner;
        return failed(f, inner ? "the outer arm's motor runs backwards, so this firmware doesn't suit this table"
                               : "the first circle should have been smaller. Is the ball at least halfway out?");
    }
    return near(f, f->at + (inner ? half : 0));
}

static find_do_t nearby(find_t *f, bool still)
{
    static const float places[] = { 0, NEAR, -NEAR, 2 * NEAR, -2 * NEAR };
    if (still) {
        return edges(f);
    }
    if (++f->tries >= (int)(sizeof places / sizeof *places)) {
        return once_more(f);
    }
    f->at = f->from + places[f->tries];
    return F_STILL;
}

static find_do_t edge(find_t *f, bool still)
{
    if (still) {
        f->at += f->part == P_OUT ? EDGE : -EDGE;
        return fabsf(f->at - f->still) > EDGES * EDGE ? once_more(f) : F_STILL;
    }
    if (f->part == P_OUT) {
        f->far = f->at;
        f->part = P_BACK;
        f->at = f->still - EDGE;
        return F_STILL;
    }
    float middle = (f->far + f->at) / 2, stretch = f->far - f->at;
    if (stretch < LEAST || (f->times && fabsf(middle - f->sum / f->times) > AGREE)) {
        f->sum = f->times = 0;
        f->at = f->from;
        return once_more(f);
    }
    f->sum += middle;
    f->at = f->sum / ++f->times;
    f->unsure |= stretch > WIDE || stretch < NARROW || f->rounds;
    if (f->times < (f->unsure ? 3 : 2)) {
        return edges(f);
    }
    return F_FOUND;
}

find_do_t find_next(find_t *f, answer_t a)
{
    switch (f->part) {
    case P_IN:   return going_in(f, a);
    case P_TWO:  return which(f, a);
    case P_NEAR: return nearby(f, a == SAID_YES);
    default:     return edge(f, a == SAID_YES);
    }
}
