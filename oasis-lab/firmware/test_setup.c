/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only */
/* The first setup's decisions (main/setup.c) on thousands of made-up tables and people. On any computer:
 *   cc -O2 -Wall -o /tmp/test_setup firmware/test_setup.c firmware/main/setup.c -lm && /tmp/test_setup [seed]
 * What it must show: a careful person finds the middle, and even where the sensor doesn't notice the elbow, the catch is out of reach: for a careful
 * person in all but 1 of 10,000 runs, for a careless one in all but 1 of 1,000. The catch counts at the nearer of the two figures there are for it. */
#include "main/setup.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#define N 40000
#define CATCH 494
#define CREEP 475               /* how far past the found middle motion.c looks for the sensor (LOOK_PAST) */
typedef enum { LOOKS, RANDOM, SMALLER, STILL, BIGGER } who_t;
typedef struct {
    const char *name; who_t who;
    double eye, still, wrong;   /* what the eye misses, in mm; how small a circle passes for standing still; share of plainly wrong taps */
    bool blind;                 /* the elbow doesn't switch this table's sensor */
    bool backwards;             /* the elbow's motor */
    double unequal;             /* mm between the two links */
    double least;               /* share of runs that must find the middle; below 0: none may */
} kind_t;
static const kind_t kinds[] = {
    { "careful", LOOKS, .4, .7, 0, false, false, 0, .99 },
    { "careful, sensor blind to the elbow", LOOKS, .4, .7, 0, true, false, 0, -1 },
    { "careful, links 1.4 mm apart", LOOKS, .4, 1.6, 0, false, false, 1.4, .97 },
    { "poor eyes, 5% wrong", LOOKS, .8, 1.2, .05, false, false, 0, 0 },
    { "poor eyes, 5% wrong, blind", LOOKS, .8, 1.2, .05, true, false, 0, -1 },
    { "15% wrong, blind", LOOKS, .4, .7, .15, true, false, 0, -1 },
    { "taps anything, blind", RANDOM, 0, 0, 0, true, false, 0, -1 },
    { "taps the first button, blind", SMALLER, 0, 0, 0, true, false, 0, -1 },
    { "taps the middle button, blind", STILL, 0, 0, 0, true, false, 0, -1 },
    { "taps the last button, blind", BIGGER, 0, 0, 0, true, false, 0, -1 },
    { "taps anything", RANDOM, 0, 0, 0, false, false, 0, 0 },
    { "taps the first button", SMALLER, 0, 0, 0, false, false, 0, 0 },   /* 1 in 40 gets through, at most 3 mm off. Only the catch counts here */
    { "taps the last button", BIGGER, 0, 0, 0, false, false, 0, 0 },
    { "careful, motor backwards", LOOKS, .4, .7, 0, false, true, 0, -1 },
};
static double u(double a, double b) { return a + (b - a) * drand48(); }
static double gauss(void) { return sqrt(-2 * log(1 - drand48())) * cos(6.283185307 * drand48()); }
static int cmp(const void *a, const void *b) { double x = *(double *)a - *(double *)b; return (x > 0) - (x < 0); }

/* one table and one person */
static const kind_t *k;
static double out, folded, lets_go, deepest, seen;     /* where it began, where the elbow is now, both from the true middle */
static bool sensor;
static double size(void) { double a = 49.2, b = 49.2 - k->unequal; return sqrt(fmax(0, a * a + b * b - 2 * a * b * cos(folded / 10240 * 6.283185307))); }
static bool go(double at)       /* false when the sensor ended it */
{
    double to = out + (k->backwards ? -at : at) + gauss() * 5;   /* belts give a little */
    if (to < folded && !k->blind && to < -lets_go) { folded = -lets_go; sensor = true; }
    else folded = to;
    deepest = fmin(deepest, folded);
    return !sensor;
}
static answer_t says(find_do_t what, double before, double now)
{
    static const answer_t sizes[] = { SAID_SMALLER, SAID_STILL, SAID_BIGGER }, pairs[] = { SAID_FIRST, SAID_SAME, SAID_SECOND };
    const answer_t *b = what == F_CIRCLE ? sizes : pairs;
    if (k->who != LOOKS || drand48() < k->wrong) {
        int i = k->who == SMALLER ? 0 : k->who == STILL ? 1 : k->who == BIGGER ? 2 : (int)(drand48() * 3);
        return what == F_STILL ? (i == 2 ? SAID_NO : SAID_YES) : b[i];
    }
    double d = now - before + gauss() * k->eye;
    if (what == F_STILL) return now + gauss() * .3 * k->eye < k->still ? SAID_YES : SAID_NO;     /* where it begins to move is a blur too */
    if (what == F_PAIR) return fabs(d) < 1.5 * k->eye ? SAID_SAME : d < 0 ? SAID_FIRST : SAID_SECOND;
    return now + fabs(gauss()) * .15 < k->still ? SAID_STILL : d < 0 ? SAID_SMALLER : SAID_BIGGER;
}
int main(int argc, char **argv)
{
    long seed = argc > 1 ? atol(argv[1]) : time(NULL); int bad = 0;
    printf("seed %ld, %d runs each\n", seed, N); srand48(seed);
    static double off[N];
    for (k = kinds; k < kinds + sizeof kinds / sizeof *kinds; k++) {
        int found = 0, crashed = 0, sensed = 0, unmatched = 0; long circles = 0; double worst = 0;
        for (int i = 0; i < N; i++) {
            find_t f; find_do_t d = find_begin(&f);
            out = folded = u(FIND_OUT, 3400); lets_go = u(380, 460); deepest = folded; sensor = false; seen = size();
            int n = 0;
            while (d != F_FOUND && d != F_FAILED && ++n < 200) {
                double before = seen;
                if (d == F_PAIR) { if (!go(f.at + f.half)) break; before = size(); circles++; }
                if (!go(d == F_PAIR ? f.at - f.half : f.at)) break;
                circles++; seen = size(); d = find_next(&f, says(d, before, seen));
            }
            if (n >= 200) { printf("never ends\n"); bad++; }
            if (sensor) sensed++;
            else if (d == F_FOUND) {
                double middle = out + f.at, low = middle - CREEP;
                bool here = !k->blind && low <= -lets_go;
                deepest = fmin(deepest, here ? -lets_go : low);
                if (here) { off[found++] = fabs(middle); } else unmatched++;
            }
            crashed += deepest <= -CATCH; worst = fmin(worst, deepest);
        }
        qsort(off, found, sizeof *off, cmp);
        bool ok = (k->least < 0 ? !found : found >= k->least * N) && (crashed <= N / 1000 && (k->wrong || k->who != LOOKS || crashed <= N / 10000));
        bad += !ok;
        printf("%s %-36s found %5.1f%%, no match %5.1f%%, sensor %4.1f%%; middle within %2.0f steps for 95%%, worst %3.0f; %2.0f circles; deepest %.0f, catch %d times\n", ok ? "ok   " : "FAIL ", k->name,
               100. * found / N, 100. * unmatched / N, 100. * sensed / N, found ? off[found * 95 / 100] : 0, found ? off[found - 1] : 0, (double)circles / N, worst, crashed);
    }
    printf("RESULT setup %s\n", bad ? "FAILED" : "PASS");
    return bad;
}
