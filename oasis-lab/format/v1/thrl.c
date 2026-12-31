/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only */
#include "thrl.h"
#include <ctype.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

#define MAX_LINE 200

/* One line without its ending; -1 at the end of the file, -2 when over the limit. */
static int get_line(FILE *f, char *b)
{
    int n = 0, c;
    while ((c = getc(f)) != EOF && c != '\n') {
        if (n < MAX_LINE + 2) {
            b[n] = c ? c : 1;           /* a zero byte must not hide the rest of the line */
        }
        n++;
    }
    if (c == EOF && !n) {
        return -1;
    }
    if (n && n <= MAX_LINE + 1 && b[n - 1] == '\r') {
        n--;
    }
    if (n > MAX_LINE) {
        return -2;
    }
    b[n] = 0;
    return n;
}

static bool num(const char *s, double lo, double hi, float *out)
{
    char *e;
    if (!*s || strspn(s, "0123456789+-.eE") != strlen(s)) {
        return false;                   /* strtod would also take inf, nan and hex */
    }
    double v = strtod(s, &e);
    if (*e || !(v >= lo && v <= hi)) {
        return false;
    }
    *out = v;
    return true;
}

float thrl_linear(int c)
{
    float x = c / 255.0f;
    return x <= 0.04045f ? x / 12.92f : powf((x + 0.055f) / 1.055f, 2.4f);
}

static int hex2(const char *p) { return strtol((char[]){ p[0], p[1], 0 }, NULL, 16); }

/* 1 = set, 0 = unknown setting, -1 = bad value or given twice */
static int setting(thrl_line_t *o, const char *k, const char *v, bool *fade)
{
    int i;
    if (!strcmp(k, "fade")) {
        size_t n = strlen(v);
        char b[MAX_LINE + 1];
        if (*fade || n < 2 || (v[n - 1] != 's' && v[n - 1] != 'r')) {
            return -1;
        }
        memcpy(b, v, n - 1);
        b[n - 1] = 0;
        *fade = true;
        o->by_distance = v[n - 1] == 'r';
        return num(b, 0, 10000, &o->fade) ? 1 : -1;
    }
    if (!strcmp(k, "color")) {
        if ((o->set & 1 << TS_R) || v[0] != '#' || strlen(v) != 7) {
            return -1;
        }
        for (i = 1; i < 7; i++) {
            if (!isxdigit((unsigned char)v[i])) {
                return -1;
            }
        }
        for (i = 0; i < 3; i++) {
            o->v[TS_R + i] = thrl_linear(hex2(v + 1 + 2 * i));
        }
        o->set |= 7 << TS_R;
        return 1;
    }
    double lo = 0, hi = 1;
    if (!strcmp(k, "bright")) {
        i = TS_BRIGHT;
    } else if (o->light == THRL_RING) {
        return 0;
    } else if (!strcmp(k, "soft")) {
        i = TS_SOFT;
    } else if (!strcmp(k, "width")) {
        i = TS_WIDTH, lo = 1, hi = 360;
    } else if (!strcmp(k, "dir")) {
        i = TS_DIR, lo = -36000, hi = 36000;
    } else {
        return 0;
    }
    if (o->set & 1 << i) {
        return -1;
    }
    o->set |= 1 << i;
    if (i == TS_DIR && !strncmp(v, "ball", 4)) {
        o->ball = true;
        v += 4;
        if (!*v) {
            o->v[i] = 0;
            return 1;
        }
        if (*v != '+' && *v != '-') {
            return -1;
        }
    }
    return num(v, lo, hi, &o->v[i]) ? 1 : -1;
}

static const char *directive(char **w, int n, thrl_line_t *o)
{
    static const char *const lights[] = { "ring", "arc1", "arc2", "arc3", "arc4" };
    static const char *const info[] = { "title", "by", "about", "license" };
    if (n < 2) {
        return "empty directive";
    }
    for (int i = 0; i < 4; i++) {
        if (!strcmp(w[1], info[i])) {
            return NULL;
        }
    }
    for (int i = 0; i < THRL_LIGHTS; i++) {
        if (strcmp(w[1], lights[i])) {
            continue;
        }
        bool fade = false;
        o->light = i;
        for (int k = 2; k < n; k++) {
            char *v = strchr(w[k], '=');
            if (!v) {
                return "word without =";
            }
            *v++ = 0;
            if (setting(o, w[k], v, &fade) < 0) {
                return "bad or repeated setting";
            }
        }
        if (!o->set) {
            return "changes nothing";
        }
        o->kind = TL_LIGHT;
        return NULL;
    }
    if (!strcmp(w[1], "speed")) {
        if (n != 3 || !num(w[2], 0.1, 1, &o->x)) {
            return "bad speed";
        }
        o->kind = TL_SPEED;
        return NULL;
    }
    if (!strcmp(w[1], "wait")) {
        size_t z = n == 3 ? strlen(w[2]) : 0;
        if (z < 2 || w[2][z - 1] != 's') {
            return "bad wait";
        }
        w[2][z - 1] = 0;
        if (!num(w[2], 0, 60, &o->x)) {
            return "bad wait";
        }
        o->kind = TL_WAIT;
        return NULL;
    }
    return "unknown directive";
}

bool thrl_next(thrl_reader_t *r, thrl_line_t *o)
{
    char b[MAX_LINE + 2], *w[MAX_LINE / 2 + 1], *save;
    int len = get_line(r->f, b), n = 0;
    memset(o, 0, sizeof *o);
    if (len == -1) {
        return false;
    }
    r->line++;
    if (len == -2) {
        o->kind = TL_BAD;
        o->why = "over 200 bytes";
        return true;
    }
    for (char *t = strtok_r(b, " \t", &save); t; t = strtok_r(NULL, " \t", &save)) {
        w[n++] = t;
    }
    if (r->line == 1) {
        r->directives = n == 3 && !strcmp(w[0], "#@") && !strcmp(w[1], "thrl") && !strcmp(w[2], "1");
        if (r->directives) {
            return true;
        }
    }
    if (!n) {
        return true;
    }
    if (w[0][0] != '#') {
        if (n == 2 && num(w[0], -20000, 20000, &o->x) && num(w[1], -HUGE_VAL, HUGE_VAL, &o->y) && isfinite(strtod(w[1], NULL))) {
            o->kind = TL_POINT;
            o->y = o->y < 0 ? 0 : o->y > 1 ? 1 : o->y;
        } else {
            o->why = "not a point";
        }
    } else if (r->directives && !strcmp(w[0], "#@")) {
        o->why = directive(w, n, o);
    }
    if (o->why) {
        o->kind = TL_BAD;
    }
    return true;
}

static float value(const thrl_light_t *l, int k, double now, float s, float ball)
{
    const thrl_fade_t *f = &l->s[k];
    float to = f->to + (k == TS_DIR && l->ball ? ball : 0);
    float u = f->len > 0 ? ((f->by_distance ? s : now) - f->start) / f->len : 1;
    return u >= 1 ? to : f->from + (to - f->from) * (u > 0 ? u : 0);
}

void thrl_apply(thrl_scene_t *sc, const thrl_line_t *n, double now, float s, float ball)
{
    static const float def[TS_COUNT] = { 1, 0, 90, 1, 1, 1, 1 };
    thrl_light_t *l = &sc->l[n->light];
    float cur[TS_COUNT], v[TS_COUNT];
    unsigned set = n->set;
    memcpy(v, n->v, sizeof v);
    if (!l->used) {
        memset(l, 0, sizeof *l);
        l->used = true;
        for (int k = 0; k < TS_COUNT; k++) {
            if (!(set & 1 << k)) {
                v[k] = def[k];
            }
        }
        set = (1 << TS_COUNT) - 1;
    }
    for (int k = 0; k < TS_COUNT; k++) {
        cur[k] = value(l, k, now, s, ball);
    }
    bool dark = cur[TS_BRIGHT] <= 0 && l->s[TS_BRIGHT].to <= 0, was_ball = l->ball;
    if (set & 1 << TS_DIR) {
        l->ball = n->ball;
    }
    for (int k = 0; k < TS_COUNT; k++) {
        if (!(set & 1 << k)) {
            continue;
        }
        float from = cur[k];
        if (k == TS_DIR && (was_ball || n->ball)) {     /* to or from the ball: the shorter way */
            float to = v[k] + (n->ball ? ball : 0);
            from = to - remainderf(to - from, 360);
        }
        l->s[k] = (thrl_fade_t){ from, v[k], dark && k != TS_BRIGHT ? 0 : n->fade,
                                 n->by_distance ? s : now, n->by_distance };
    }
}

void thrl_look(const thrl_scene_t *sc, double now, float s, float ball, thrl_look_t out[THRL_LIGHTS])
{
    for (int i = 0; i < THRL_LIGHTS; i++) {
        out[i].on = sc->l[i].used;
        for (int k = 0; k < TS_COUNT; k++) {
            out[i].v[k] = value(&sc->l[i], k, now, s, ball);
        }
    }
}

float thrl_weight(float off, float width, float soft)
{
    float d = fabsf(remainderf(off, 360)), h = width / 2, e = h * soft;
    return d <= h - e ? 1 : d >= h ? 0 : (h - d) / e;
}

void thrl_led(const thrl_look_t look[THRL_LIGHTS], float deg, float rgb[3])
{
    rgb[0] = rgb[1] = rgb[2] = 0;
    for (int i = 0; i < THRL_LIGHTS; i++) {
        const float *v = look[i].v;
        if (look[i].on) {
            float k = v[TS_BRIGHT] * (i == THRL_RING ? 1 : thrl_weight(deg - v[TS_DIR], v[TS_WIDTH], v[TS_SOFT]));
            for (int c = 0; c < 3; c++) {
                rgb[c] += v[TS_R + c] * k;
            }
        }
    }
    for (int c = 0; c < 3; c++) {
        rgb[c] = fminf(rgb[c], 1);
    }
}
