/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only */
/* Sand moved by a rolling ball, sand conserved. sim TRACK(xy mm, a line each) START OUT [reach] ; prints the profile. Lengths in mm. */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define H .5f
#define N 440
#define WALL 105.f
static float h[N][N], BR = 4.75f, GAP = .35f; static const float TANR = .62f;    /* ball radius; how far its lowest point stays off the glass; angle of repose 32 degrees */
static int inside(int i, int j) { float x = (i - N / 2) * H, y = (j - N / 2) * H; return x * x + y * y < WALL * WALL; }
static void slide(int i0, int i1, int j0, int j1, int most)
{
    static const int di[8] = {1,-1,0,0,1,1,-1,-1}, dj[8] = {0,0,1,-1,1,-1,1,-1};
    for (int it = 0; it < most; it++) {
        int moved = 0;
        for (int i = i0; i < i1; i++) for (int j = j0; j < j1; j++) {
            if (!inside(i, j)) continue;
            for (int k = 0; k < 8; k++) { int a = i + di[k], b = j + dj[k]; if (!inside(a, b)) continue;
                float lim = TANR * H * (k < 4 ? 1 : 1.4142f), d = h[i][j] - h[a][b] - lim; if (d > .004f) { d = fminf(d * .3f, h[i][j]); h[i][j] -= d; h[a][b] += d; moved = 1; } }
        }
        if (!moved) break;
    }
}
static void ball(float x, float y)
{
    int r = BR / H + 1, ci = lroundf(x / H) + N / 2, cj = lroundf(y / H) + N / 2;
    for (int i = ci - r; i <= ci + r; i++) for (int j = cj - r; j <= cj + r; j++) {
        if (i < 1 || j < 1 || i >= N - 1 || j >= N - 1 || !inside(i, j)) continue;
        float dx = (i - N / 2) * H - x, dy = (j - N / 2) * H - y, d = sqrtf(dx * dx + dy * dy); if (d >= BR) continue;
        float top = GAP + BR - sqrtf(BR * BR - d * d), over = h[i][j] - top; if (over <= 0) continue;
        h[i][j] = top; float ux = d > .1f ? dx / d : 1, uy = d > .1f ? dy / d : 0, e = d;            /* pushed straight away from the ball, to where there is room */
        for (;;) { e += H; int a = lroundf((x + ux * e) / H) + N / 2, b = lroundf((y + uy * e) / H) + N / 2; if (a < 1 || b < 1 || a >= N - 1 || b >= N - 1 || !inside(a, b)) { h[i][j] += over; break; }
            float room = e >= BR ? 9 : GAP + BR - sqrtf(BR * BR - e * e) - h[a][b]; if (room > 0) { float m = fminf(room, over); h[a][b] += m; over -= m; if (over <= 1e-6f) break; } }
    }
    int m = r + 8; slide(ci - m < 1 ? 1 : ci - m, ci + m > N - 1 ? N - 1 : ci + m, cj - m < 1 ? 1 : cj - m, cj + m > N - 1 ? N - 1 : cj + m, 6);
}
int main(int c, char **v)
{
    FILE *f = fopen(v[2], "rb"); if (fread(h, sizeof h, 1, f) != 1) return 1; fclose(f); if (c > 4) BR = atof(v[4]); if (c > 5) GAP = atof(v[5]);
    f = fopen(v[1], "r"); float x, y, px = 0, py = 0; int first = 1;
    while (fscanf(f, "%f %f", &x, &y) == 2) { float l = first ? 0 : hypotf(x - px, y - py); int n = fmaxf(1, ceilf(l / .5f)); for (int k = 1; k <= n; k++) ball(first ? x : px + (x - px) * k / n, first ? y : py + (y - py) * k / n); px = x; py = y; first = 0; }
    fclose(f); slide(1, N - 1, 1, N - 1, 200); f = fopen(v[3], "wb"); fwrite(h, sizeof h, 1, f); fclose(f);
}
