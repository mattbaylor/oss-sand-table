/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only */
/* THRL 1 reader and light, as defined in format/THRL.md. Plain C, so it is tested off the table. */
#pragma once
#include <stdbool.h>
#include <stdio.h>

enum { THRL_RING, THRL_ARC1, THRL_ARC4 = 4, THRL_LIGHTS };
enum { TS_BRIGHT, TS_DIR, TS_WIDTH, TS_SOFT, TS_R, TS_G, TS_B, TS_COUNT };
typedef enum { TL_NONE, TL_POINT, TL_LIGHT, TL_SPEED, TL_WAIT, TL_BAD } thrl_kind_t;
typedef struct {
    thrl_kind_t kind;
    float x, y;                     /* point: theta, rho. speed and wait: x */
    unsigned char light, set;       /* which light; bit per TS_ named */
    bool ball, by_distance;
    float v[TS_COUNT], fade;
    const char *why;                /* TL_BAD */
} thrl_line_t;
typedef struct { FILE *f; int line; bool directives; } thrl_reader_t;
bool thrl_next(thrl_reader_t *r, thrl_line_t *out);     /* false at the end of the file */

typedef struct { float from, to, len; double start; bool by_distance; } thrl_fade_t;
typedef struct { bool used, ball; thrl_fade_t s[TS_COUNT]; } thrl_light_t;
typedef struct { thrl_light_t l[THRL_LIGHTS]; } thrl_scene_t;           /* all zero = dark */
typedef struct { bool on; float v[TS_COUNT]; } thrl_look_t;
void thrl_apply(thrl_scene_t *sc, const thrl_line_t *l, double now, float s, float ball);
void thrl_look(const thrl_scene_t *sc, double now, float s, float ball, thrl_look_t out[THRL_LIGHTS]);
void thrl_led(const thrl_look_t look[THRL_LIGHTS], float deg, float rgb[3]);
float thrl_weight(float off, float width, float soft);
float thrl_linear(int c255);
