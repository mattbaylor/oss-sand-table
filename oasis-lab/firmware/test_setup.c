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
    double judge;               /* how far off, in mm, this person's idea of the middle is */
    double eye, still, wrong;   /* what the eye misses, in mm; how small a circle passes for standing still; share of plainly wrong taps */
    bool never;                 /* lets the ball roll without a word */
    bool blind;                 /* the elbow doesn't switch this table's sensor */
    bool backwards;             /* the elbow's motor */
    double unequal;             /* mm between the two links */
    double at;                  /* where the elbow switches the sensor; 0: by lot */
    double least;               /* share of runs that must find the middle; below 0: none may */
    double quick;               /* the elbow is known to switch the sensor, this far past the middle */
    bool circles;               /* ... but its place is lost, and the person wants the circles */
    int slips;                  /* this many of the answers about circles, anywhere in the run, are the opposite of what was seen */
    int slip_at;                /* the one slip is at this answer, 1 = the first. 0: by lot */
} kind_t;
static const kind_t kinds[] = {
    { "careful", LOOKS, 4, .4, .7, 0, false, false, false, 0, 0, .99 },
    { "careful, a table like ours", LOOKS, 4, .4, .7, 0, false, false, false, 0, 460, .99 },
    { "careful, done here before", LOOKS, 4, .4, .7, 0, false, false, false, 0, 460, .99, 460 },
    { "careful, done before, then repaired", LOOKS, 4, .4, .7, 0, false, false, false, 0, 430, .99, 460 },
    { "poor eyes, 5% wrong, done before", LOOKS, 8, .8, 1.2, .05, false, false, false, 0, 460, .9, 460 },
    { "careful, done before, circles first", LOOKS, 4, .4, .7, 0, false, false, false, 0, 460, .99, 460, true },
    { "the same, blind", LOOKS, 4, .4, .7, 0, false, true, false, 0, 0, -1, 460, true },
    { "careful, one slip", LOOKS, 4, .4, .7, 0, false, false, false, 0, 0, .99, 0, false, 1 },
    { "careful, slips at the first circles", LOOKS, 4, .4, .7, 0, false, false, false, 0, 0, .99, 0, false, 1, 1 },
    { "careful, slips at the second", LOOKS, 4, .4, .7, 0, false, false, false, 0, 0, .99, 0, false, 1, 2 },
    { "careful, slips at the third", LOOKS, 4, .4, .7, 0, false, false, false, 0, 0, .99, 0, false, 1, 3 },
    { "careful, two slips", LOOKS, 4, .4, .7, 0, false, false, false, 0, 0, .95, 0, false, 2 },
    { "careful, one slip, blind", LOOKS, 4, .4, .7, 0, false, true, false, 0, 0, -1, 0, false, 1 },
    { "careful, two slips, blind", LOOKS, 4, .4, .7, 0, false, true, false, 0, 0, -1, 0, false, 2 },
    { "careful, sensor blind to the elbow", LOOKS, 4, .4, .7, 0, false, true, false, 0, 0, -1 },
    { "careful, links 1.4 mm apart", LOOKS, 4, .4, 1.6, 0, false, false, false, 1.4, 0, .97 },
    { "poor eyes, 5% wrong", LOOKS, 8, .8, 1.2, .05, false, false, false, 0, 0, 0 },
    { "poor eyes, 5% wrong, blind", LOOKS, 8, .8, 1.2, .05, false, true, false, 0, 0, -1 },
    { "15% wrong, blind", LOOKS, 4, .4, .7, .15, false, true, false, 0, 0, -1 },
    { "taps anything, blind", RANDOM, 0, 0, 0, 0, false, true, false, 0, 0, -1 },
    { "taps the first button, blind", SMALLER, 0, 0, 0, 0, false, true, false, 0, 0, -1 },
    { "taps the first button, blind, never there", SMALLER, 0, 0, 0, 0, true, true, false, 0, 0, -1 },
    { "taps the middle button, blind", STILL, 0, 0, 0, 0, false, true, false, 0, 0, -1 },
    { "taps the middle button, blind, never there", STILL, 0, 0, 0, 0, true, true, false, 0, 0, -1 },
    { "taps the last button, blind", BIGGER, 0, 0, 0, 0, false, true, false, 0, 0, -1 },
    { "taps the last button, blind, never there", BIGGER, 0, 0, 0, 0, true, true, false, 0, 0, -1 },
    { "taps anything", RANDOM, 0, 0, 0, 0, false, false, false, 0, 0, 0 },
    { "taps the first button", SMALLER, 0, 0, 0, 0, false, false, false, 0, 0, 0 },
    { "taps the first button, never there", SMALLER, 0, 0, 0, 0, true, false, false, 0, 0, 0 },
    { "taps the last button", BIGGER, 0, 0, 0, 0, false, false, false, 0, 0, 0 },
    { "taps the last button, never there", BIGGER, 0, 0, 0, 0, true, false, false, 0, 0, 0 },
    { "careful, motor backwards", LOOKS, 4, .4, .7, 0, false, false, true, 0, 0, -1 },
};
static double u(double a, double b) { return a + (b - a) * drand48(); }
static double gauss(void) { return sqrt(-2 * log(1 - drand48())) * cos(6.283185307 * drand48()); }
static int cmp(const void *a, const void *b) { double x = *(double *)a - *(double *)b; return (x > 0) - (x < 0); }

/* one table and one person */
static const kind_t *k;
static double out, folded, lets_go, deepest, seen;     /* where it began, where the elbow is now, both from the true middle */
static bool sensor;
static int asked, slip[2];      /* answers so far about circles and standing still, and which of them are slips */
static double size(void) { double a = 49.2, b = 49.2 - k->unequal; return sqrt(fmax(0, a * a + b * b - 2 * a * b * cos(folded / 10240 * 6.283185307))); }
static bool go(double at)       /* false when the sensor ended it */
{
    double to = out + (k->backwards ? -at : at) + gauss() * 5;   /* belts give a little */
    if (to < folded && !k->blind && to < -lets_go) { folded = -lets_go; sensor = true; }
    else folded = to;
    deepest = fmin(deepest, folded);
    return !sensor;
}
static int fixed(void) { return k->who == SMALLER ? 0 : k->who == STILL ? 1 : k->who == BIGGER ? 2 : (int)(drand48() * 3); }
static answer_t sees(find_do_t what, double before, double now, bool blue)
{
    static const answer_t which[] = { SAID_YELLOW2, SAID_YELLOW, SAID_SAME, SAID_BLUE, SAID_BLUE2 };
    if (k->who != LOOKS || drand48() < k->wrong) {
        int i = fixed(), w = k->who == SMALLER ? k->never : k->who == STILL ? 2 : k->who == BIGGER ? 4 - k->never : (int)(drand48() * 5);
        return what == F_CIRCLE ? which[w] : i == 2 ? SAID_NO : SAID_YES;
    }
    double d = now - before + gauss() * k->eye;
    if (what == F_CLOSER) return d < 0 ? SAID_YES : SAID_NO;
    if (what == F_STILL) return now + gauss() * .3 * k->eye < k->still ? SAID_YES : SAID_NO;     /* where it begins to move is a blur too */
    if (fabs(d) < 1.5 * k->eye) return SAID_SAME;
    bool twice = fmin(before, now) / fmax(before, now) + gauss() * k->eye * .2 < .5;
    return (d > 0) == blue ? (twice ? SAID_BLUE2 : SAID_BLUE) : twice ? SAID_YELLOW2 : SAID_YELLOW;
}
static answer_t says(find_do_t what, double before, double now, bool blue)
{
    answer_t a = sees(what, before, now, blue);
    if (what == F_CLOSER) return a;
    asked++;
    if (!k->slips || (asked != slip[0] && asked != slip[1])) return a;
    return a == SAID_YES ? SAID_NO : a == SAID_NO ? SAID_YES : a == SAID_YELLOW || a == SAID_YELLOW2 ? SAID_BLUE : a == SAID_SAME ? (drand48() < .5 ? SAID_BLUE : SAID_YELLOW) : SAID_YELLOW;
}
/* rolls in, and the person says when */
static bool rolls(find_t *f, bool *there)
{
    bool slip = k->who != LOOKS || drand48() < k->wrong;
    double to = f->at, from = folded - out, guess = gauss() * k->judge * 33;      /* where this person believes the middle is */
    double stop = slip ? (k->never || drand48() < .5 ? -1e9 : u(to, from)) : guess - out - u(0, 40);
    *there = stop > to && f->part == P_ROLL;
    if (*there) f->at = fmin(stop, from);
    return go(f->at);
}
int main(int argc, char **argv)
{
    long seed = argc > 1 ? atol(argv[1]) : time(NULL); int bad = 0;
    printf("seed %ld, %d runs each\n", seed, N); srand48(seed);
    static double off[N]; int many[99] = { 0 };
    for (k = kinds; k < kinds + sizeof kinds / sizeof *kinds; k++) {
        int found = 0, crashed = 0, sensed = 0, unmatched = 0; long circles = 0; double worst = 0;
        for (int i = 0; i < N; i++) {
            find_t f; find_do_t d = find_begin(&f, k->quick);
            out = folded = u(FIND_OUT, 3400); lets_go = k->at ? k->at + gauss() * 3 : u(380, 460); deepest = folded; sensor = false; seen = size();
            asked = 0; slip[0] = k->slip_at ? k->slip_at : 1 + (int)(drand48() * 20); slip[1] = k->slips > 1 ? 1 + (int)(drand48() * 20) : 0;
            int n = 0; double circle = seen;
            while (d != F_FOUND && d != F_FAILED && ++n < 200) {
                double before = seen;
                if (d == F_ROLL) {
                    bool there;
                    if (!rolls(&f, &there)) break;
                    answer_t a = there ? SAID_THERE : SAID_NONE;
                    d = find_next(&f, a);
                    if (d == F_CLOSER) { seen = size(); d = find_next(&f, says(F_CLOSER, before, seen, 0)); }
                    continue;
                }
                if (d == F_SENSE && k->circles) { folded -= 1500; d = find_next(&f, SAID_NO); continue; }
                if (d == F_SENSE) { go(-1e5); sensor = false; f.at = folded - out; d = find_next(&f, SAID_YES); continue; }
                if (d == F_LOOK) {
                    double m = out + f.at, low = m - f.reach; bool here = !k->blind && low <= -lets_go && m > -lets_go;
                    deepest = fmin(deepest, here ? -lets_go : low);
                    if (here && (m + lets_go > 475 || m + lets_go < 300)) here = false;
                    d = find_next(&f, here ? SAID_YES : SAID_NO);
                    continue;
                }
                if (!go(f.at)) break;
                seen = size();
                answer_t a = d == F_DRAW ? SAID_NONE : says(d, circle, seen, f.blue);
                if (d != F_STILL) circle = seen;
                d = find_next(&f, a);
            }
            circles += f.circles; if (k == kinds && d == F_FOUND) many[f.circles]++;
            if (n >= 200) { printf("never ends\n"); bad++; }
            if (sensor) sensed++;
            else if (d == F_FOUND) off[found++] = fabs(out + f.at);
            else if (f.part == P_LAST) unmatched++;
            crashed += deepest <= -CATCH; worst = fmin(worst, deepest);
        }
        qsort(off, found, sizeof *off, cmp);
        bool ok = (k->least < 0 ? !found : found >= k->least * N) && (crashed <= N / 1000 && (k->wrong || k->who != LOOKS || crashed <= N / 10000));
        bad += !ok;
        printf("%s %-36s found %5.1f%%, no match %5.1f%%, sensor %4.1f%%; middle within %2.0f steps for 95%%, worst %3.0f; %2.0f circles; deepest %.0f, catch %d times\n", ok ? "ok   " : "FAIL ", k->name,
               100. * found / N, 100. * unmatched / N, 100. * sensed / N, found ? off[found * 95 / 100] : 0, found ? off[found - 1] : 0, (double)circles / N, worst, crashed);
    }
    printf("circles, careful:"); for (int q = 0; q <= 40; q++) if (many[q]) printf(" %d:%.0f%%", q, 100. * many[q] / N);
    puts("");
    printf("RESULT setup %s\n", bad ? "FAILED" : "PASS");
    return bad;
}
