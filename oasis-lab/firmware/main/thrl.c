/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
#include "thrl.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>

void thrl_open(thrl_in_t *in, FILE *f, long at)
{
    in->f = f;
    in->at = at;
    in->got = in->used = 0;
    fseek(f, at, SEEK_SET);
}

static bool utf8(const char *s, int n)
{
    const unsigned char *p = (const unsigned char *)s, *e = p + n;
    while (p < e) {
        int c = *p++, more = c < 0x80 ? 0 : c >= 0xC2 && c < 0xE0 ? 1 : (c & 0xF0) == 0xE0 ? 2 : c >= 0xF0 && c < 0xF5 ? 3 : -1;
        if (more < 0 || e - p < more) {
            return false;
        }
        if ((c == 0xE0 && *p < 0xA0) || (c == 0xED && *p > 0x9F) || (c == 0xF0 && *p < 0x90) || (c == 0xF4 && *p > 0x8F)) {
            return false;               /* longer than needed, a surrogate, or past the last character */
        }
        while (more--) {
            if ((*p++ & 0xC0) != 0x80) {
                return false;
            }
        }
    }
    return true;
}

/* The next line without its ending: its length, -1 at the end of the file, -2 when it must be ignored. */
static int get_line(thrl_in_t *in)
{
    int n = 0;
    bool any = false, whole = false;
    while (!whole) {
        if (in->used == in->got) {
            in->used = 0;
            in->got = fread(in->buf, 1, sizeof in->buf, in->f);
            if (in->got <= 0) {
                in->got = 0;
                break;
            }
        }
        char c = in->buf[in->used++];
        in->at++;
        any = true;
        if (c == '\n') {
            whole = true;
        } else {
            if (n <= THRL_LINE) {
                in->line[n] = c ? c : 1;        /* a zero byte must not hide the rest of the line */
            }
            n += n < THRL_LINE + 2;
        }
    }
    if (!any) {
        return -1;
    }
    if (n && n <= THRL_LINE + 1 && in->line[n - 1] == '\r') {
        n--;
    }
    if (n > THRL_LINE || !utf8(in->line, n)) {
        return -2;
    }
    in->line[n] = 0;
    return n;
}

static const char *digits(const char *s) { return s + strspn(s, "0123456789"); }

/* A track number: 3, -0.25, .5 or 1e-05. strtod alone would also take inf, nan and hex. */
static bool track_num(const char *s, double *out)
{
    const char *p = s + (*s == '+' || *s == '-'), *q = digits(p), *e = q;
    if (*q == '.') {
        e = digits(q + 1);
    }
    if (e - p - (*q == '.') < 1) {
        return false;
    }
    if (*e == 'e' || *e == 'E') {
        p = e + 1 + (e[1] == '+' || e[1] == '-');
        e = digits(p);
        if (e == p) {
            return false;
        }
    }
    *out = strtod(s, NULL);
    return !*e && isfinite(*out);
}

/* A number in a cell: no sign, no exponent, no needless zeros in front. */
static bool cell_num(const char *s, double hi, double *out)
{
    const char *e = digits(s);
    if (e == s || (*s == '0' && e - s > 1)) {
        return false;
    }
    if (*e == '.') {
        const char *p = e + 1;
        e = digits(p);
        if (e == p) {
            return false;
        }
    }
    *out = strtod(s, NULL);
    return !*e && *out <= hi;
}

static bool whole(const char *s, int most, long hi, long *out)
{
    size_t n = strlen(s);
    if (!n || n > most || digits(s) != s + n || (*s == '0' && n > 1)) {
        return false;
    }
    *out = atol(s);
    return *out <= hi;
}

float thrl_linear(int c)
{
    float x = c / 255.0f;
    return x <= 0.04045f ? x / 12.92f : powf((x + 0.055f) / 1.055f, 2.4f);
}

static char *trim(char *s)
{
    s += strspn(s, " ");
    size_t n = strlen(s);
    while (n && s[n - 1] == ' ') {
        s[--n] = 0;
    }
    return s;
}

static char *unquote(char *s)           /* in place; NULL when it has text after its closing quote */
{
    size_t n = strlen(s);
    if (*s != '"') {
        return s;
    }
    if (n < 2 || s[n - 1] != '"') {
        return NULL;
    }
    s[n - 1] = 0;
    char *to = ++s;
    for (char *p = s; *p; p++) {
        if (*p == '\\' && p[1]) {
            p++;
        }
        *to++ = *p;
    }
    *to = 0;
    return s;
}

/* Take the next cell off the front of *rest, which becomes NULL after the last one. NULL when its quotes are wrong. */
static char *cell(char **rest)
{
    char *s = *rest, *p = s;
    bool in = false;
    for (; *p && (in || *p != ','); p++) {
        if (in && *p == '\\' && p[1]) {
            p++;
        } else if (*p == '"') {
            in = !in;
        }
    }
    *rest = *p ? p + 1 : NULL;
    *p = 0;
    return in ? NULL : unquote(trim(s));
}

static int point(char *s, double *theta, float *rho)            /* 0 = nothing on this line */
{
    char *save, *x = strtok_r(s, " \t", &save), *y = strtok_r(NULL, " \t", &save);
    double r;
    if (!x || x[0] == '#') {
        return 0;
    }
    if (!y || strtok_r(NULL, " \t", &save) || !track_num(x, theta) || !track_num(y, &r)) {
        return -1;
    }
    *rho = r < 0 ? 0 : r > 1 ? 1 : r;
    return 1;
}

int thrl_point(thrl_in_t *in, double *theta, float *rho)
{
    for (int n, k; (n = get_line(in)) != -1;) {
        k = n == -2 ? -1 : point(in->line, theta, rho);
        if (k) {
            return k;
        }
    }
    return 0;
}

enum { C_SKIP, C_POINT, C_LEDS, C_COLOR, C_LEVEL, C_FADE, C_MS, C_SPEED = 2, C_OVER, C_REST, C_MOST = 7 };
static const char *const light_columns[C_MOST] = { "", "point", "leds", "color", "level", "fade", "ms" };
static const char *const ball_columns[C_MOST] = { "", "point", "speed", "over", "rest" };
#define MS_MOST 600000

/* point,leds,color... : what each column is. False when the table must be ignored. */
static bool heading(char *s, const char *const *columns, unsigned needs, unsigned char *col, int *cols)
{
    char *name[THRL_LINE / 2 + 1];
    unsigned has = 0;
    int n = 0;
    for (; s; n++) {
        name[n] = cell(&s);
        if (!name[n] || !*name[n]) {
            return false;
        }
        for (int i = 0; i < n; i++) {
            if (!strcmp(name[i], name[n])) {
                return false;
            }
        }
        col[n] = C_SKIP;
        for (int i = 1; i < C_MOST && columns[i]; i++) {
            if (!strcmp(name[n], columns[i])) {
                col[n] = i;
                has |= 1u << i;
            }
        }
    }
    *cols = n;
    return (has & needs) == needs;
}

/* name[N]{columns}: with nothing in braces also allowed. False when the line is no table at all. */
static bool table(char *s, char **cols, char **tail)
{
    size_t n = strspn(s, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_.");
    char *e = n && s[n] == '[' && !strchr("0123456789.", *s) ? strchr(s + n, ']') : NULL, *last = NULL;
    if (!e) {
        return false;
    }
    *cols = NULL;
    if (e[1] == '{') {
        for (char *p = e + 2; (p = strstr(p, "}:")); p++) {
            last = p;
        }
        if (!last) {
            return false;
        }
        *cols = e + 2;
        *last = 0;
        *tail = last + 2;
    } else if (e[1] == ':') {
        *tail = e + 2;
    } else {
        return false;
    }
    s[n] = 0;
    return true;
}

void thrl_scan(FILE *f, thrl_head_t *h, thrl_in_t *in)
{
    enum { LEDS = 1, POINTS = 2, SHAPE = 4 };
    int seen = 0;
    long said = -1, leds = 0;
    bool version = false, tables = false, balls = false, ring = true;
    long *inside = NULL;                /* where the end of the table we are in goes */
    memset(h, 0, sizeof *h);
    thrl_open(in, f, 0);
    for (int no = 1;; no++) {
        long began = in->at;
        int n = get_line(in);
        if (n == -1) {
            break;
        }
        if (n == -2) {
            h->bad++;
            continue;
        }
        char *s = in->line, *cols, *tail;
        if (no == 1) {
            version = !strcmp(s, "#@ thrl: 1");
            if (!strncmp(s, "#@", 2)) {
                if (!version) {
                    strcpy(h->why, "its first line is not '#@ thrl: 1'");
                }
                continue;
            }
        }
        if (strncmp(s, "#@", 2)) {
            double theta;
            float rho;
            int k = point(s, &theta, &rho);
            h->bad += k < 0;
            if (k > 0 && !h->points++ && inside) {
                *inside = began;
                inside = NULL;
            }
            continue;
        }
        if (!version || h->points || (s[2] && s[2] != ' ')) {
            continue;
        }
        while (n > 2 && s[n - 1] == ' ') {
            s[--n] = 0;
        }
        if (n < 4 || s[3] == ' ') {
            continue;                   /* empty, or a row: those are read later */
        }
        s += 3;
        if (inside) {
            *inside = began;
            inside = NULL;
        }
        if (table(s, &cols, &tail)) {
            if (!strcmp(s, "light") && !tables) {
                tables = true;
                h->cols = 0;
                if (cols && !*trim(tail) && heading(cols, light_columns, 1u << C_POINT | 1u << C_LEDS, h->col, &h->cols)) {
                    inside = &h->end;
                    h->start = in->at;
                } else {
                    h->cols = 0;
                    strcpy(h->why, "the heading of its light table is wrong");
                }
            } else if (!strcmp(s, "ball") && !balls) {
                balls = true;
                if (cols && !*trim(tail) && heading(cols, ball_columns, 1u << C_POINT, h->ball_col, &h->ball_cols)) {
                    inside = &h->ball_end;
                    h->ball_start = in->at;
                } else {
                    h->ball_cols = 0;
                    strcpy(h->ball_why, "the heading of its ball table is wrong");
                }
            }
            continue;
        }
        if (!(tail = strchr(s, ':'))) {
            continue;
        }
        *tail++ = 0;
        tail = trim(tail);
        int key = !strcmp(s, "leds") ? LEDS : !strcmp(s, "points") ? POINTS : !strcmp(s, "shape") ? SHAPE : 0;
        if (!*tail || !key || seen & key) {
            continue;
        }
        seen |= key;
        if (!(tail = unquote(tail))) {
            continue;
        }
        if (key == SHAPE) {
            ring = !strcmp(tail, "ring");
        } else if (key == POINTS) {
            said = whole(tail, 9, 999999999, &said) ? said : -1;
        } else {
            leds = whole(tail, 4, THRL_LEDS, &leds) ? leds : 0;
        }
    }
    if (inside) {
        *inside = in->at;
    }
    h->said = version ? said : -1;
    bool changed = said >= 0 && said != h->points;
    if (version && h->ball_cols) {
        if (changed) {
            snprintf(h->ball_why, sizeof h->ball_why, "it says %ld points but the track has %d", said, h->points);
        }
        h->ball = !changed && h->points > 1;
    }
    if (!version || !h->cols) {
        return;
    }
    h->leds = leds;
    if (!leds) {
        strcpy(h->why, "it has no 'leds:' line from 1 to 1024");
    } else if (!ring) {
        strcpy(h->why, "it is made for a shape other than a ring");
    } else if (changed) {
        snprintf(h->why, sizeof h->why, "it says %ld points but the track has %d", said, h->points);
    } else {
        h->light = true;
    }
}

static bool keep(thrl_outline_t *o, thrl_out_t out, void *to)    /* the last one held */
{
    thrl_spot_t *p = &o->held[o->n - 1];
    int32_t end = lrint(p->theta * 4096);
    uint16_t rho = lrintf(p->rho * 65535);
    int64_t way = (int64_t)end - o->at;
    int parts = (llabs(way) + 32766) / 32767;
    parts += !parts;
    for (int i = 1, at = o->at; i <= parts; i++) {
        int next = o->at + way * i / parts, turn = next - at, r = o->rho + (rho - o->rho) * (int64_t)i / parts;
        uint8_t b[5] = { turn, turn >> 8, r, r >> 8, i == parts ? o->n : 0 };
        if (!out(to, b, sizeof b)) {
            return false;
        }
        at = next;
    }
    o->at = end;
    o->rho = rho;
    o->from = *p;
    o->from.turn = 0;
    o->n = 0;
    return true;
}

static bool near_line(const thrl_outline_t *o, const thrl_spot_t *p)    /* are all held ones on the way from the last one kept to p? */
{
    float turn = p->turn, rise = p->rho - o->from.rho;
    for (int i = 0; i < o->n; i++) {
        const thrl_spot_t *h = &o->held[i];
        float u = fabsf(turn) > 1e-6f ? h->turn / turn : rise != 0 ? (h->rho - o->from.rho) / rise : 0, s, c;
        u = u < 0 ? 0 : u > 1 ? 1 : u;
        float r = o->from.rho + rise * u;
        s = sinf(turn * u);
        c = cosf(turn * u);
        float x = r * c - h->x, y = r * s - h->y;
        if (x * x + y * y > THRL_THIN_BY * THRL_THIN_BY) {
            return false;
        }
    }
    return true;
}

static void seen(const thrl_outline_t *o, thrl_spot_t *p)
{
    p->turn = p->theta - o->from.theta;
    p->x = p->rho * cosf(p->turn);
    p->y = p->rho * sinf(p->turn);
}

bool thrl_outline(FILE *f, thrl_outline_t *o, thrl_out_t out, void *to)
{
    bool head = true, ball = false;
    int n, k = 0;
    thrl_spot_t p = { 0 };
    thrl_open(&o->in, f, 0);
    if (!out(to, "outline 1\n", 10)) {
        return false;
    }
    while (k <= 0 && (n = get_line(&o->in)) != -1) {
        char *s = o->in.line;
        if (n == -2) {
            continue;
        }
        if (strncmp(s, "#@", 2)) {
            head = head && (*s == '#' || !s[strspn(s, " \t")]);
            k = point(s, &p.theta, &p.rho);
            continue;
        }
        bool row = !strncmp(s, "#@  ", 4);
        if (!row) {
            ball = !strncmp(s, "#@ ball[", 8);
        }
        if (head && (!row || ball)) {
            s[n] = '\n';
            if (!out(to, s, n + 1)) {
                return false;
            }
        }
    }
    if (!out(to, "\n", 1)) {
        return false;
    }
    if (k <= 0 || fabs(p.theta) >= 500000) {    /* more than i32 holds */
        return true;
    }
    o->n = 0;
    o->from = p;
    o->at = lrint(p.theta * 4096);
    o->rho = lrintf(p.rho * 65535);
    uint8_t b[6] = { o->at, o->at >> 8, o->at >> 16, o->at >> 24, o->rho, o->rho >> 8 };
    if (!out(to, b, sizeof b)) {
        return false;
    }
    while ((k = thrl_point(&o->in, &p.theta, &p.rho))) {
        if (k < 0) {
            continue;
        }
        if (fabs(p.theta) >= 500000) {
            break;
        }
        seen(o, &p);
        if (o->n && (o->n == THRL_THIN_MOST || !near_line(o, &p))) {
            if (!keep(o, out, to)) {
                return false;
            }
            seen(o, &p);
        }
        o->held[o->n++] = p;
    }
    return !o->n || keep(o, out, to);
}

static bool which_leds(char *s, int n, uint32_t *bits)
{
    char *save, *w = strtok_r(s, " ", &save);
    if (!w) {
        return false;
    }
    for (; w; w = strtok_r(NULL, " ", &save)) {
        long a = 0, b = n - 1;
        if (strcmp(w, "all")) {
            char *dash = strchr(w, '-');
            if (dash) {
                *dash++ = 0;
            }
            if (!whole(w, 5, n - 1, &a) || !whole(dash ? dash : w, 5, n - 1, &b)) {
                return false;
            }
        }
        for (long k = a;; k = (k + 1) % n) {
            bits[k / 32] |= 1u << k % 32;
            if (k == b) {
                break;
            }
        }
    }
    return true;
}

static const char *cells(char *s, int cols, const unsigned char *col, char *c[C_MOST])
{
    int n = 0;
    for (; s; n++) {
        char *v = cell(&s);
        if (!v) {
            return "a quote is wrong";
        }
        if (n < cols) {
            c[col[n]] = v;
        }
    }
    return n == cols ? NULL : "wrong number of cells";
}

static bool given(const char *c) { return c && strcmp(c, "null"); }

static const char *read_ball(char *s, const thrl_head_t *h, thrl_ball_t *r)
{
    char *c[C_MOST] = { NULL };
    const char *why = cells(s, h->ball_cols, h->ball_col, c);
    double v = 0;
    if (why) {
        return why;
    }
    if (!cell_num(c[C_POINT], h->points - 1, &r->point)) {
        return "bad point";
    }
    if (given(c[C_SPEED]) && (!cell_num(c[C_SPEED], 100, &v) || v < 1)) {
        return "bad speed";
    }
    r->speed = v;
    v = 0;
    if (given(c[C_OVER]) && !cell_num(c[C_OVER], 1e9, &v)) {
        return "bad over";
    }
    r->over = v;
    v = 0;
    if (given(c[C_REST]) && !cell_num(c[C_REST], MS_MOST, &v)) {
        return "bad rest";
    }
    r->rest = v;
    return NULL;
}

static const char *read_row(char *s, const thrl_head_t *h, thrl_row_t *r)
{
    char *c[C_MOST] = { NULL };
    const char *why = cells(s, h->cols, h->col, c);
    if (why) {
        return why;
    }
    double v;
    if (!cell_num(c[C_POINT], h->points - 1, &r->point)) {
        return "bad point";
    }
    if (!which_leds(c[C_LEDS], h->leds, r->led)) {
        return "bad leds";
    }
    if (c[C_COLOR] && strcmp(c[C_COLOR], "null")) {
        char *x = c[C_COLOR];
        if (x[0] != '#' || strlen(x) != 7 || strspn(x + 1, "0123456789abcdefABCDEF") != 6) {
            return "bad color";
        }
        unsigned rgb = strtoul(x + 1, NULL, 16);
        for (int i = 0; i < 3; i++) {
            r->rgb[i] = thrl_linear(rgb >> (16 - 8 * i) & 255);
        }
        r->has_color = true;
    }
    if (c[C_LEVEL] && strcmp(c[C_LEVEL], "null")) {
        if (!cell_num(c[C_LEVEL], 100, &v)) {
            return "bad level";
        }
        r->level = v;
        r->has_level = true;
    }
    if (c[C_FADE] && strcmp(c[C_FADE], "null")) {
        if (!cell_num(c[C_FADE], 1e9, &v)) {
            return "bad fade";
        }
        r->fade = v;
    }
    if (c[C_MS] && strcmp(c[C_MS], "null")) {
        if (!cell_num(c[C_MS], MS_MOST, &v)) {
            return "bad ms";
        }
        r->fade = -v;                   /* it wins over fade; -0 is a jump like any 0 */
    }
    return NULL;
}

static char *row(thrl_in_t *in, long end)       /* the next line that is a row: its cells, or NULL after the last one */
{
    while (in->at < end) {
        int n = get_line(in);
        if (n < 0) {
            continue;                   /* over long: ignored. The file can't end before the table does */
        }
        char *s = in->line;
        while (n && s[n - 1] == ' ') {
            s[--n] = 0;
        }
        if (strncmp(s, "#@   ", 5) || !s[5] || s[5] == ' ') {
            continue;
        }
        return s + 5;
    }
    return NULL;
}

bool thrl_row(thrl_in_t *in, const thrl_head_t *h, double *last, thrl_row_t *r)
{
    char *s = row(in, h->end);
    if (!s) {
        return false;
    }
    memset(r, 0, sizeof *r);
    r->why = read_row(s, h, r);
    if (!r->why) {
        r->point = *last = r->point > *last ? r->point : *last;
    }
    return true;
}

bool thrl_ball(thrl_in_t *in, const thrl_head_t *h, thrl_ball_last_t *last, thrl_ball_t *r)
{
    char *s = row(in, h->ball_end);
    if (!s) {
        return false;
    }
    memset(r, 0, sizeof *r);
    r->why = read_ball(s, h, r);
    if (!r->why) {
        r->point = last->at = r->point > last->at ? r->point : last->at;
        if (r->rest > 0) {
            r->twice = r->point - last->rest_at < 1e-9;         /* a place takes one rest: the first stays */
            r->why = r->twice ? "there is a rest at that place already" : NULL;
            last->rest_at = r->point;
        }
    }
    return true;
}

float thrl_speed(const thrl_pace_t *p, double place)
{
    float u = p->over > 0 ? (float)(place - p->at) / p->over : 1;
    return u >= 1 - 1e-6f ? p->to : p->from + (p->to - p->from) * (u < 0 ? 0 : u);
}

void thrl_pace(thrl_pace_t *p, const thrl_ball_t *r)
{
    if (r->speed > 0) {
        *p = (thrl_pace_t){ thrl_speed(p, r->point), r->speed, r->point, r->over };
    }
}

void thrl_begin(thrl_scene_t *sc)
{
    memset(sc->led, 0, sc->n * sizeof *sc->led);
    for (int k = 0; k < sc->n; k++) {
        sc->led[k].l0 = sc->led[k].l1 = 100;
    }
}

static float share(const thrl_scene_t *sc, double from, float fade, double at, double ms)
{
    if (fade < 0) {
        at = ms;                        /* on the play clock, also after the last point */
        fade = -fade;
    } else if (fade == 0 || at >= sc->end) {
        return 1;                       /* a jump, or the track has ended */
    }
    float u = (float)(at - from) / fade;
    return u < 0 ? 0 : u >= 1 - 1e-6f ? 1 : u;          /* rounding must not leave a finished change unfinished */
}

static void color(const thrl_scene_t *sc, const thrl_led_t *l, double at, double ms, float out[3])
{
    float u = share(sc, l->c_at, l->c_fade, at, ms);
    for (int i = 0; i < 3; i++) {
        out[i] = u >= 1 ? l->c1[i] : l->c0[i] + (l->c1[i] - l->c0[i]) * u;
    }
}

static float level(const thrl_scene_t *sc, const thrl_led_t *l, double at, double ms)
{
    float u = share(sc, l->l_at, l->l_fade, at, ms);
    return u >= 1 ? l->l1 : l->l0 + (l->l1 - l->l0) * u;
}

/* Everything is worked out at the row's own place, so it makes no difference how late the player gets to it. */
void thrl_apply(thrl_scene_t *sc, const thrl_row_t *r, double ms)
{
    double from = r->fade < 0 ? ms : r->point;
    for (int k = 0; k < sc->n; k++) {
        if (!(r->led[k / 32] >> k % 32 & 1)) {
            continue;
        }
        thrl_led_t *l = &sc->led[k];
        float now = level(sc, l, r->point, ms);
        if (r->has_color) {
            float c[3];
            color(sc, l, r->point, ms, c);
            memcpy(l->c0, c, sizeof c);
            memcpy(l->c1, r->rgb, sizeof c);
            l->c_at = from;
            l->c_fade = now <= 0 ? 0 : r->fade;         /* a dark LED takes a new color at once */
        }
        if (r->has_level) {
            l->l0 = now;
            l->l1 = r->level;
            l->l_at = from;
            l->l_fade = r->fade;
        }
    }
}

static void add(const thrl_scene_t *sc, int k, double place, double ms, float w, float out[3])
{
    const thrl_led_t *l = &sc->led[k];
    float c[3], v = level(sc, l, place, ms);
    if (v <= 0) {
        return;
    }
    color(sc, l, place, ms, c);
    w *= v >= 100 ? 1 : powf(v / 100, 2.2f);
    for (int i = 0; i < 3; i++) {
        out[i] += c[i] * w;
    }
}

void thrl_ring(const thrl_scene_t *sc, int count, float first, bool cw, double place, double ms, float (*rgb)[3])
{
    int n = sc->n, sign = cw ? -1 : 1, turn = lrintf(first * n / 360);
    memset(rgb, 0, count * sizeof *rgb);
    for (int j = 0; j < count; j++) {
        if (count == n) {               /* one to one: the file's ring turned to the nearest whole LED */
            add(sc, (((turn + sign * j) % n) + n) % n, place, ms, 1, rgb[j]);
            continue;
        }
        float wide = (float)n / count, mid = (first / 360 + (float)(sign * j) / count) * n + 0.5f;
        float lo = mid - wide / 2, hi = mid + wide / 2;         /* the file's LED k covers k to k + 1 here */
        for (int k = floorf(lo); k < hi; k++) {
            float w = fminf(hi, k + 1) - fmaxf(lo, k);
            if (w > 0) {
                add(sc, ((k % n) + n) % n, place, ms, w / wide, rgb[j]);
            }
        }
    }
}
