/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
#include "oasis.h"
#include <math.h>
#define TAU 6.28318530718f

float kin_reach = REACH_MIN;

/* Two equal links. f is how far the elbow is open: 0 folded (ball at the centre), pi straight. The ball is then at
 * sin(f/2) of the arm's reach, in direction shoulder - 90 degrees + f/2. f never goes below 0: a line through the centre
 * goes in, swings the shoulder round, and comes out on the same side of the elbow.
 * KEEP IT SO: below 0 the elbow folds towards its one-way catch, and there is nothing else in a drawing's way there (motion.c). Whatever a
 * file asks for, rho is held between 0 and 1 here, so no file can break the arm. */
joints_t kin_inverse(float theta, float rho)
{
    rho = rho > 0 ? fminf(rho, 1) : 0;
    float f = 2 * asinf(rho * kin_reach), s = theta + TAU / 4 - f / 2;
    joints_t j = { .m0 = s / TAU * STEPS_REV };
    j.m1 = f / TAU * STEPS_REV + COUPLE * j.m0;
    return j;
}

void kin_forward(joints_t j, float *theta, float *rho)
{
    float f = (j.m1 - COUPLE * j.m0) / STEPS_REV * TAU;
    *rho = sinf(f / 2) / kin_reach;
    *theta = j.m0 / STEPS_REV * TAU - TAU / 4 + f / 2;
}
