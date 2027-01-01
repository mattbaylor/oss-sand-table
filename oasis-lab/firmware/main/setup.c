/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* See setup.h. The ball rolls in, and a person says when it looks like the middle. If nobody does, one circle tells how far there is still to go.
 * Then a few circles around that place, then the ball turns there until it stands still, and last a little further out and in until it just moves.
 * Halfway between those two is the middle. In all that no more than FIND_CIRCLES turns. If nothing stands still where the answers said it would, one of them
 * was wrong: then the ball goes back out to large circles and comes in again.
 *
 * The one thing that must never happen: a person who answers wrongly, or just taps, folds the arm into its catch. On a table whose elbow switches the
 * sensor, the sensor prevents it, whatever anyone answers: motion.c watches it in every move. On a table where it doesn't, only the answers do:
 *  - the first roll ends where the ball can't have reached the middle yet, wherever it began;
 *  - a long roll follows only when the last circle was more than half as big as the one before, so that at least as much is left as it came;
 *  - circles are yellow and blue in turn, so no button always means "further in".
 * test_setup.c counts how often that isn't enough. */
#include "setup.h"
#include <math.h>
#include <string.h>
#define KEEP 400.0f             /* 12 mm: the first roll ends at least this far from the middle */
#define LONG .25f               /* of the way it came: the next roll, when more than half is left. With .5 and a KEEP of 180, who just taps reached the catch five to ten times as often */
#define SHORT 200.0f            /* 6 mm: any other roll */
#define APART 130.0f            /* 4 mm: between two circles that are compared near the middle */
#define REACH 200.0f            /* the circles around a place go no further in than this */
#define WIDTH 180.0f            /* the middle is on a stretch this long: near enough to let the ball turn there */
#define NEAR 30.0f              /* 0.9 mm: from place to place in search of one where the ball stands still */
#define EDGE 14.0f              /* 0.4 mm: from place to place until the ball begins to move */
#define EDGES 7
#define LEAST 40.0f             /* the ball has to stand still in two places next to each other. One could be a slip */
#define ROUNDS 2                /* so many more looks around a place, */
#define AFRESH 2                /* and so often in again from further out, sooner if nothing there ever stood still. Without that, one wrong answer ended
                                 * 37 of 100 careful setups, and one at the first circles ended all of them */
#define AGREE 16.0f             /* 0.5 mm: the middle is found twice, and both have to agree this well. That keeps the arm off the catch more than anything else here */
#define WIDE 70.0f              /* who sees the ball stand still over more than this, 2 mm, measures less exactly: a third time */
#define NARROW 50.0f            /* still in only two places: also a third time, in case one was a slip */
#define LOOK 475.0f             /* how far past the middle to look for the sensor. As LOOK_PAST in motion.c */
#define NO_MORE "that would be more than 75 circles, and the middle isn't sure yet. Smooth the sand and start over"

static find_do_t failed(find_t *f, const char *why)
{
    f->why = why;
    return F_FAILED;
}

static find_do_t turn(find_t *f, find_do_t what, float at)
{
    if (f->circles >= FIND_CIRCLES) {
        return failed(f, NO_MORE);
    }
    f->circles++;
    if (what != F_STILL) {
        f->last = f->at;
        f->blue = !f->blue;
    }
    f->at = at;
    return what;
}

static find_do_t roll(find_t *f, float to)
{
    f->part = P_ROLL;
    f->at = to;
    return F_ROLL;
}

find_do_t find_begin(find_t *f, float fold)
{
    memset(f, 0, sizeof *f);
    f->fold = fold;
    f->circles = 1;
    f->part = P_BEGIN;
    f->at = -200;
    return F_ROLL;
}

static find_do_t near(find_t *f, float middle)
{
    f->part = P_NEAR;
    f->from = middle;
    f->tries = 0;
    return turn(f, F_STILL, middle);
}

static find_do_t hunt(find_t *f)        /* the middle is somewhere around here */
{
    f->part = P_HUNT;
    f->from = f->at;
    f->low = -1e6f;
    f->high = 1e6f;
    return turn(f, F_DRAW, f->at + APART / 2);
}

/* Nothing near here stands still, so an answer was wrong somewhere. Back out to where the circles are large and nobody can mistake them, and in again
 * from there, as in the beginning. */
static find_do_t afresh(find_t *f)
{
    f->again++;
    f->rounds = f->times = 0;
    f->sum = 0;
    f->part = P_AFRESH;
    return turn(f, F_DRAW, -SHORT);
}

static find_do_t once_more(find_t *f)
{
    if (f->rounds++ >= ROUNDS) {
        return f->again < AFRESH ? afresh(f) : failed(f, "the ball doesn't stand still anywhere near the middle. Smooth the sand and start over");
    }
    f->at = f->from;
    return hunt(f);
}

static find_do_t hunting(find_t *f, answer_t a, int bigger)      /* bigger: 1 the last circle, -1 the one before it, 0 neither */
{
    if (a == SAID_NONE) {
        return turn(f, F_CIRCLE, f->at - APART);
    }
    float mid = (f->at + f->last) / 2;
    if (!bigger) {
        return near(f, mid);
    }
    if ((bigger > 0) == (f->at < f->last)) { f->low = fmaxf(f->low, mid); } else { f->high = fminf(f->high, mid); }
    if (f->low > -1e5f && f->high < 1e5f) {
        mid = (f->high + f->low) / 2;
        float y = 2 * mid - f->at;
        return f->high - f->low <= WIDTH || fabsf(y - f->at) < 100 || y < f->from - REACH ? near(f, mid) : turn(f, F_CIRCLE, y);
    }
    float to = f->low < -1e5f ? f->at - APART : fmaxf(f->at, f->last) + (f->at > f->last ? APART : 1.5f * APART);
    if (to < f->from - REACH || to > f->from + 900) {
        f->from = f->at;
        return once_more(f);
    }
    return turn(f, F_CIRCLE, to);
}

static find_do_t nearby(find_t *f, bool still)
{
    static const float places[] = { 0, NEAR, -NEAR, 2 * NEAR, -2 * NEAR, 3 * NEAR, -3 * NEAR };
    if (still) {
        f->part = P_OUT;
        f->still = f->at;
        return turn(f, F_STILL, f->at + EDGE);
    }
    if (++f->tries >= (int)(sizeof places / sizeof *places)) {
        return !f->times && f->again < AFRESH ? afresh(f) : once_more(f);
    }
    return turn(f, F_STILL, f->from + places[f->tries]);
}

static find_do_t edge(find_t *f, bool still)
{
    if (still) {
        float to = f->at + (f->part == P_OUT ? EDGE : -EDGE);
        return fabsf(to - f->still) > EDGES * EDGE ? once_more(f) : turn(f, F_STILL, to);
    }
    if (f->part == P_OUT) {
        f->far = f->at;
        f->part = P_BACK;
        return turn(f, F_STILL, f->still - EDGE);
    }
    f->near = f->at;
    if (f->far - f->near < LEAST) {
        return once_more(f);
    }
    float middle = (f->far + f->near) / 2, stretch = f->far - f->near;
    if (f->times && fabsf(middle - f->sum / f->times) > AGREE) {
        f->sum = f->times = 0;
        return once_more(f);
    }
    f->sum += middle;
    f->times++;
    f->unsure |= stretch > WIDE || stretch < NARROW || f->rounds;
    if (f->times < (f->unsure ? 3 : 2)) {
        f->part = P_OUT;
        f->still = f->sum / f->times;
        return turn(f, F_STILL, f->still + EDGE);
    }
    f->part = P_LAST;
    f->at = f->sum / f->times;
    f->reach = LOOK;
    return F_LOOK;
}

/* A table whose elbow is known to switch the sensor: the sensor says where the middle is, and the person only confirms it. Near the remembered distance, in case
 * something was moved a little in a repair. Never so far out that the sensor's place would be beyond LOOK. */
static find_do_t confirm(find_t *f)
{
    static const float places[] = { 0, -15, 15, -30, -45, -60, -75, -90 };
    if (f->tries >= (int)(sizeof places / sizeof *places)) {
        return failed(f, "the ball doesn't stand still where the sensor says the middle is. Smooth the sand and start over");
    }
    f->part = P_SENSE;
    return turn(f, F_STILL, f->from + places[f->tries++]);
}

find_do_t find_next(find_t *f, answer_t a)
{
    bool twice = a == SAID_YELLOW2 || a == SAID_BLUE2;
    int bigger = a == SAID_SAME ? 0 : (a == SAID_BLUE || a == SAID_BLUE2) == f->blue ? 1 : -1;
    switch (f->part) {
    case P_AFRESH:
        f->part = P_CHECK;
        f->tried = KEEP - FIND_OUT;
        return turn(f, F_CIRCLE, f->tried);
    case P_BEGIN:
        if (a == SAID_NONE || a == SAID_THERE) {
            return F_CLOSER;
        }
        if (a == SAID_YES) {
            f->proven = true;
            if (f->fold > 0) {
                f->part = P_SENSE;
                return F_SENSE;
            }
            return roll(f, KEEP - FIND_OUT);
        }
        f->part = P_CHECK;
        { float at = f->at; f->at = 0; return turn(f, F_CIRCLE, at); }
    case P_SENSE:
        if (!f->from) {
            if (a == SAID_NO) {
                f->fold = 0;
                return afresh(f);
            }
            f->from = f->at + f->fold;
            return confirm(f);
        }
        if (a != SAID_YES) {
            return confirm(f);
        }
        f->part = P_LAST;
        f->reach = LOOK;
        return F_LOOK;
    case P_ROLL:
        if (a == SAID_THERE) {
            return hunt(f);
        }
        f->part = P_CHECK;
        { float at = f->at; f->at = f->tried; f->tried = at; return turn(f, F_CIRCLE, at); }
    case P_CHECK: {
        float went = f->last - f->at;
        if (!f->proven) {
            if (bigger < 0) {
                f->proven = true;
                f->tried = f->at;
                return roll(f, KEEP - FIND_OUT);
            }
            f->wrong = bigger > 0;
            return failed(f, bigger ? "the outer arm's motor runs backwards, so this firmware doesn't suit this table"
                                    : "the first circle should have been smaller. Is the ball at least halfway out?");
        }
        if (bigger < 0 && !twice) {             /* more than half is left of it, so there is at least as far to go as the last time */
            return roll(f, f->at - fmaxf(LONG * went, SHORT));
        }
        if (bigger < 0 && went > 1.6f * SHORT) {        /* less than that, but how much? Short steps from here */
            return roll(f, f->at - SHORT);
        }
        /* The last two circles already say on which stretch the middle is: one more halves it */
        f->part = P_HUNT;
        f->from = f->at;
        f->low = bigger < 0 ? f->at - went : f->at + went / (bigger ? 2 : 4);
        f->high = bigger < 0 ? f->at + went / 3 : f->at + went * (bigger ? 1.25f : .75f);
        float mid = (f->high + f->low) / 2;
        return f->high - f->low <= WIDTH ? near(f, mid) : turn(f, F_CIRCLE, 2 * mid - f->at);
    }
    case P_HUNT: return hunting(f, a, bigger);
    case P_NEAR: return nearby(f, a == SAID_YES);
    case P_LAST:
        f->wrong = a != SAID_YES;
        return a == SAID_YES ? F_FOUND : failed(f, "the sensor didn't respond where it should. It may not be working, and going further could damage the table, so this firmware doesn't suit this table");
    default:     return edge(f, a == SAID_YES);
    }
}
