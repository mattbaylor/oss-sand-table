/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only */
/* test_outline FILE: the outline that the table sends of a file (thrl.h), on standard output. */
#include "../firmware/main/thrl.h"
static bool out(void *to, const void *data, int n) { return fwrite(data, 1, n, to) == (size_t)n; }
int main(int c, char **a)
{
    static thrl_outline_t o;
    FILE *f = c == 2 ? fopen(a[1], "rb") : NULL;
    return !f || !thrl_outline(f, &o, out, stdout);
}
