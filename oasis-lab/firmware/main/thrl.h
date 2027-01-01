/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* THRL 1.1 reader, light and pace, as defined in format/THRL-1.1.md. Plain C, so it is tested off the table (format/compare1.py). */
#pragma once
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

#define THRL_LINE 255
#define THRL_LEDS 1024

typedef struct {                        /* a file read line by line */
    FILE *f;
    long at;                            /* offset of the next line */
    int got, used;
    char line[THRL_LINE + 3], buf[512];
} thrl_in_t;
void thrl_open(thrl_in_t *in, FILE *f, long at);

typedef struct {
    int points, said, bad;              /* said: what its 'points:' line promises, -1 without one; bad: lines that are neither light, comment nor point */
    bool light;                         /* the light is to be used */
    char why[72];                       /* set when there is light that must be ignored */
    int leds, cols;
    long start, end;                    /* where the rows are */
    unsigned char col[THRL_LINE / 2 + 1];
    bool ball;                          /* the ball table is to be used */
    char ball_why[72];                  /* set when there is one that must be ignored */
    int ball_cols;
    long ball_start, ball_end;
    unsigned char ball_col[THRL_LINE / 2 + 1];
} thrl_head_t;
void thrl_scan(FILE *f, thrl_head_t *h, thrl_in_t *in);         /* reads the whole file once */
int thrl_point(thrl_in_t *in, double *theta, float *rho);       /* 1 = a point, 0 = the end, -1 = a line that isn't one */

/* What a list of drawings needs of a file, in about a tenth of its size: what it says of itself and its line, without the light and without the
 * points that hardly change the line (THRL_THIN_BY of the radius at most). Worked out as it is read, so it always fits the file.
 *   "outline 1\n", the lines before the track that start with #@ except the rows of other tables than ball, and an empty line. Then, low byte first:
 *   the first point as i32 theta and u16 rho; then for each point kept i16 theta from the one before, u16 rho, and u8 the number of the file's
 *   points it stands for, 0 for one put in because the angle was too wide for i16. theta is in 1/4096 radian, rho 65535 is the rim. */
#define THRL_THIN_BY 0.0015f
#define THRL_THIN_MOST 32
typedef struct { double theta; float turn, rho, x, y; } thrl_spot_t;            /* turn, x and y as seen from the angle of the last point kept */
typedef bool (*thrl_out_t)(void *to, const void *data, int n);                  /* false stops it */
typedef struct { thrl_in_t in; thrl_spot_t from, held[THRL_THIN_MOST]; int n; int32_t at; uint16_t rho; } thrl_outline_t;
bool thrl_outline(FILE *f, thrl_outline_t *o, thrl_out_t out, void *to);

/* Places are point numbers with a fraction. */
typedef struct {
    double point;
    float fade, level, rgb[3];          /* fade: in points, or below 0 for minus that many milliseconds */
    bool has_color, has_level;
    uint32_t led[THRL_LEDS / 32];       /* a bit for each LED named */
    const char *why;                    /* set when the row was bad: skip it */
} thrl_row_t;
bool thrl_row(thrl_in_t *in, const thrl_head_t *h, double *last, thrl_row_t *r);     /* false after the last row */

typedef struct {
    double point;
    float speed, over, rest;            /* percent, 0 = leave it; points; milliseconds */
    const char *why;                    /* set when the row was bad: skip it */
    bool twice;                         /* bad because an earlier row rests there already */
} thrl_ball_t;
typedef struct { double at, rest_at; } thrl_ball_last_t;        /* start with { 0, -1 } */
bool thrl_ball(thrl_in_t *in, const thrl_head_t *h, thrl_ball_last_t *last, thrl_ball_t *r);    /* false after the last row */

/* The speed a file asks for, in percent. Start with { 100, 100, 0, 0 }. */
typedef struct { float from, to; double at; float over; } thrl_pace_t;
float thrl_speed(const thrl_pace_t *p, double place);
void thrl_pace(thrl_pace_t *p, const thrl_ball_t *r);

/* c_at and l_at: the place where a change began, or the play clock in ms when c_fade or l_fade is below 0. */
typedef struct { double c_at, l_at; float c0[3], c1[3], c_fade, l0, l1, l_fade; } thrl_led_t;
typedef struct { int n; double end; thrl_led_t *led; } thrl_scene_t;            /* end: the last point's number */
void thrl_begin(thrl_scene_t *sc);      /* n, end and led are set: every LED black at level 100 */
void thrl_apply(thrl_scene_t *sc, const thrl_row_t *r, double ms);              /* ms: the play clock as the ball reached the row */
/* What a ring of count LEDs shows, 0 to 1 in linear light: its LED 0 sits at first degrees of theta. */
void thrl_ring(const thrl_scene_t *sc, int count, float first, bool cw, double place, double ms, float (*rgb)[3]);
float thrl_linear(int c255);
