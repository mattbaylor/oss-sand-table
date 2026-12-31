/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* The arm's geometry, on any computer:   cc -Imain -o build/test_kin test_kin.c main/kin.c -lm && build/test_kin   (mkdir build first) */
#include "oasis.h"
#include <assert.h>
#include <math.h>
#include <stdio.h>
int main(void)
{
    float worst = 0;
    for (float th = -20; th < 20; th += .37f) for (float r = 0; r <= 1; r += .05f) {
        joints_t j = kin_inverse(th, r); float t, q; kin_forward(j, &t, &q);
        /* independent forward kinematics from the two link vectors */
        double s = j.m0 / 10240. * 2 * M_PI, f = (j.m1 - .2 * j.m0) / 10240. * 2 * M_PI, e = M_PI + f;
        double x = .5 * (cos(s) + cos(s + e)) / .97, y = .5 * (sin(s) + sin(s + e)) / .97;
        double d = hypot(x - r * cos(th), y - r * sin(th)); if (d > worst) worst = d;
        assert(fabsf(q - r) < 1e-3 && fabsf(t - th) < 1e-3 && f > -1e-3 && f < 2.7);
    }
    joints_t z = kin_inverse(1, -.5); assert(fabsf(z.m1 - .2f * z.m0) < .01);     /* below the centre is the centre */
    printf("worst error %.2g of the radius\n", worst); assert(worst < 1e-4); return 0;
}
