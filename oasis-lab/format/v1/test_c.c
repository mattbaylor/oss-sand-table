/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only */
/* Prints what the firmware's reader makes of a file, for compare.py. Cues run on an ideal clock given on stdin-free
 * terms: the caller passes "now s ball" per item, so only the reader and the light are under test. */
#include "../firmware/main/thrl.h"
#include <stdlib.h>
int main(int c, char **a)
{
    thrl_reader_t r = { .f = fopen(a[1], "rb") };
    FILE *clk = c > 2 ? fopen(a[2], "r") : NULL;
    thrl_line_t l;
    thrl_scene_t sc = { 0 };
    thrl_look_t k[THRL_LIGHTS];
    double now; float s, ball, rgb[3];
    while (thrl_next(&r, &l)) {
        if (!clk) {
            printf("%d %.6g %.6g %d %d %d %d %.6g", l.kind, l.kind == TL_BAD || l.kind == TL_LIGHT ? 0 : l.x,
                   l.kind == TL_POINT ? l.y : 0, l.kind == TL_LIGHT ? l.light : 0, l.kind == TL_LIGHT ? l.set : 0,
                   l.kind == TL_LIGHT && l.ball, l.kind == TL_LIGHT && l.by_distance, l.kind == TL_LIGHT ? l.fade : 0);
            for (int i = 0; i < TS_COUNT; i++) printf(" %.5g", l.kind == TL_LIGHT && l.set & 1 << i ? l.v[i] : 0);
            puts("");
        } else if (l.kind == TL_LIGHT) {
            int probes;
            if (fscanf(clk, "%lf %f %f %d", &now, &s, &ball, &probes) != 4) return 2;
            thrl_apply(&sc, &l, now, s, ball);
            while (probes--) {
                float x;
                if (fscanf(clk, "%lf %f %f %f", &now, &s, &ball, &x) != 4) return 2;
                thrl_look(&sc, now, s, ball, k);
                thrl_led(k, x, rgb);
                printf("%.5f %.5f %.5f\n", rgb[0], rgb[1], rgb[2]);
            }
        }
    }
    return 0;
}
