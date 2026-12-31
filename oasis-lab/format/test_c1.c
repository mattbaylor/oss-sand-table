/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only */
/* What the firmware's reader makes of a file, for compare1.py.
 *   test_c1 FILE                  the head, the rows and the points
 *   test_c1 FILE COUNT FIRST CW   reads rising pairs of place and play clock and prints the ring at each; a row is applied at the pair that
 *                                 reaches it, so a row in ms needs one at its own place
 *   test_c1 FILE pace             reads rising places and prints the speed at each */
#include "../firmware/main/thrl.h"
#include <stdlib.h>
int main(int c, char **a)
{
    static thrl_in_t in, rows;
    static thrl_head_t h;
    static thrl_row_t r;
    static thrl_ball_t b;
    thrl_ball_last_t bl = { 0, -1 };
    FILE *f = fopen(a[1], "rb"), *g = fopen(a[1], "rb");
    double last = 0, t, ms;
    float rho;
    thrl_scan(f, &h, &in);
    thrl_open(&rows, g, h.start);
    if (c == 2) {
        printf("%d %d %d %d\n", h.light, h.points, h.light ? h.leds : 0, h.why[0] != 0);
        while (h.light && thrl_row(&rows, &h, &last, &r)) {
            if (r.why) { fprintf(stderr, "%s\n", r.why); continue; }
            printf("r %.12g %.9g %d %.9g %d", r.point, r.fade, r.has_level, r.level, r.has_color);
            for (int i = 0; i < 3; i++) printf(" %.7g", r.rgb[i]);
            for (int i = 0; i < h.leds; i++) if (r.led[i / 32] >> i % 32 & 1) printf(" %d", i);
            puts("");
        }
        printf("b %d %d\n", h.ball, h.ball_why[0] != 0);
        thrl_open(&in, f, h.ball_start);
        while (h.ball && thrl_ball(&in, &h, &bl, &b)) if (!b.why) printf("s %.12g %.9g %.9g %.9g\n", b.point, b.speed, b.over, b.rest);
        thrl_open(&in, f, 0);
        for (int k; (k = thrl_point(&in, &t, &rho));) if (k > 0) printf("p %.12g %.7g\n", t, rho);
        return 0;
    }
    if (c == 3) {
        thrl_pace_t p = { 100, 100, 0, 0 };
        thrl_open(&in, f, h.ball_start);
        bool have = h.ball && thrl_ball(&in, &h, &bl, &b);
        while (scanf("%lf", &t) == 1) {
            for (; have && (b.why || b.point <= t); have = thrl_ball(&in, &h, &bl, &b)) if (!b.why) thrl_pace(&p, &b);
            printf("%.6f\n", thrl_speed(&p, t));
        }
        return 0;
    }
    if (!h.light) return 3;
    int n = atoi(a[2]);
    thrl_scene_t sc = { .n = h.leds, .end = h.points - 1, .led = malloc(h.leds * sizeof(thrl_led_t)) };
    float (*rgb)[3] = malloc(n * sizeof *rgb);
    thrl_begin(&sc);
    bool have = thrl_row(&rows, &h, &last, &r);
    while (scanf("%lf %lf", &t, &ms) == 2) {
        for (; have && (r.why || r.point <= t); have = thrl_row(&rows, &h, &last, &r)) if (!r.why) thrl_apply(&sc, &r, ms);
        thrl_ring(&sc, n, atof(a[3]), atoi(a[4]), t, ms, rgb);
        for (int i = 0; i < n; i++) printf("%.6f %.6f %.6f ", rgb[i][0], rgb[i][1], rgb[i][2]);
        puts("");
    }
    free(sc.led); free(rgb);
    return 0;
}
