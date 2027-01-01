/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* What the table writes to its USB port, kept in memory as well: the last 32 KB, for GET /log. So nobody has to bring a laptop to the table to learn why it
 * stopped. It outlives a restart, a crash and an update, but not a power cut, because it is memory and not flash: writing it there would wear the flash and
 * stop the motors. What must not be read over the network goes to the port with printf() instead, such as the password of the setup's WiFi. */
#include "oasis.h"
#include <stdio.h>
#include <string.h>
#include "esp_app_desc.h"
#include "esp_attr.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#define SIZE 32768u             /* a power of two, so that `end` may overflow */
#define MAGIC 0x6f617369u
static EXT_RAM_NOINIT_ATTR struct { uint32_t magic, end, check; char text[SIZE]; } kept;        /* end: bytes ever written */
static portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;
static vprintf_like_t port;

static void add(const char *s, size_t n)
{
    portENTER_CRITICAL(&mux);
    size_t at = kept.end % SIZE, first = n < SIZE - at ? n : SIZE - at;
    memcpy(kept.text + at, s, first);
    memcpy(kept.text, s + first, n - first);
    kept.end += n;
    kept.check = ~kept.end;
    portEXIT_CRITICAL(&mux);
}

static int both(const char *format, va_list args)
{
    char line[200];
    va_list again;
    va_copy(again, args);
    int n = vsnprintf(line, sizeof line, format, again);
    va_end(again);
    if (n >= (int)sizeof line) {
        n = sizeof line - 1;
        line[n - 1] = '\n';
    }
    if (n > 0) {
        add(line, n);
    }
    return port(format, args);
}

void log_start(void)
{
    if (kept.magic != MAGIC || kept.check != ~kept.end) {
        memset(&kept, 0, sizeof kept);
        kept.magic = MAGIC;
        kept.check = ~kept.end;
    }
    port = esp_log_set_vprintf(both);
    char line[100];
    add(line, snprintf(line, sizeof line, "\n---- started: %s, version %s\n", why_started(), esp_app_get_description()->version));
}

/* The next piece from *at on, 0 when there is no more. Begin with *at = log_begin(). What was written over meanwhile is left out. */
uint32_t log_begin(void) { return kept.end > SIZE ? kept.end - SIZE : 0; }
size_t log_read(uint32_t *at, char *to, size_t size)
{
    portENTER_CRITICAL(&mux);
    if (kept.end - *at > SIZE) {
        *at = kept.end - SIZE;
    }
    size_t from = *at % SIZE, n = kept.end - *at;
    n = n < size ? n : size;
    n = n < SIZE - from ? n : SIZE - from;
    memcpy(to, kept.text + from, n);
    *at += n;
    portEXIT_CRITICAL(&mux);
    return n;
}
