/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * Where the elbow is, written down while it moves, so that a table that loses its power in the middle of a drawing still knows it.
 *
 * NVS is not for this: now and then it erases a page, which stops both cores for 45 ms or more, and a motor that stops and starts at full speed may slip.
 * So: 13 sectors of the flash between the partitions, erased beforehand, and 2 bytes for each record. Writing those takes a fraction of a millisecond
 * (3 at the very most, by the chips' datasheets; GET /bench shows the longest, `place_us`). Erasing is left to moments when the arm stands still
 * (place_room()), and a drawing that goes on and on stands still for it about every half hour, for half a second.
 *
 * Wear: 56 real drawings write 57,000 records an hour on average and 78,000 at most. The 13 sectors hold 26,572, and each may be erased 100,000 times. That is
 * five years of drawing day and night, or 32 at four hours a day.
 *
 * A record holds the place in units of 2 steps (12 bits) and how many of those bits are 0 (4 bits). Writing only ever turns ones into zeros, so a record
 * that was cut off in the middle has too few zeros for its count, whatever bits it had reached. Then the record before it counts. */
#include "place.h"
#include <math.h>
#include <stdatomic.h>
#include <stdlib.h>
#include "esp_flash.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

#define BASE 0x12000                    /* after phy_init, before the first program. A full image over USB leaves it empty, and the place is then not known */
#define SECTOR 4096
#define SECTORS 13
#define RECORDS ((SECTOR - 8) / 2)
#define OFFSET 1000
#define EMPTY 0xFFFF
#define LOST 0                          /* as a place: -1000, where no elbow goes */

static int sector = -1, next, spare;    /* where the next record goes, and how many erased sectors follow */
static uint32_t turn;                   /* this sector's number in the order of use */
static int last = -1;                   /* what the last good record says; -1: there is none */

unsigned place_us;                      /* the longest that writing a record took */
int place_behind;                       /* the furthest the elbow got from what was written, in steps */

/* The motor task must not write itself. While a file is saved, the flash is busy erasing, and a write waits for that: on 2026-12-31 uploads stopped the
 * motors that way for up to two seconds. So it only leaves the newest place here, and this task writes it.
 * It would come too late then, and a power cut would leave a place the arm has long left. So whoever saves a file says so first (SAVING): until it is saved,
 * the flash says that the place isn't known, and after a power cut in that time the arm stays locked until its setup. At rest this costs nothing, because
 * then motion.c has the place in NVS. */
static TaskHandle_t writer;
static volatile int newest = -1, written = -1;
static atomic_int savers;
static int want(void) { return savers ? LOST : newest; }

static uint16_t code(int x) { return x << 4 | (12 - __builtin_popcount(x & 0xFFF)); }
static uint32_t start(int s) { return BASE + s * SECTOR; }

static bool head(int s, uint32_t *n)
{
    uint32_t h[2];
    return esp_flash_read(NULL, h, start(s), sizeof h) == ESP_OK && h[0] == ~h[1] && (*n = h[0], true);
}

/* The last good record of a sector, or -1; *used is how many places in it are taken, *cut whether a broken one came after it. */
static int scan(int s, int *used, bool *cut)
{
    uint16_t b[64];
    int found = -1;
    *cut = false;
    *used = 0;
    for (int i = 0; i < RECORDS; i += 64) {
        int n = RECORDS - i < 64 ? RECORDS - i : 64;
        if (esp_flash_read(NULL, b, start(s) + 8 + i * 2, n * 2) != ESP_OK) {
            *used = RECORDS;
            return -1;
        }
        for (int k = 0; k < n; k++) {
            if (b[k] != EMPTY) {
                *used = i + k + 1;
                *cut = b[k] != code(b[k] >> 4);
                found = *cut ? found : b[k] >> 4;
            }
        }
    }
    return found;
}

bool place_load(float *at, bool *cut)
{
    uint32_t n, before = 0;
    int older = -1, used;
    *cut = false;
    sector = last = -1;
    spare = 0;
    for (int s = 0; s < SECTORS; s++) {
        if (head(s, &n) && (sector < 0 || n > turn)) {
            sector = s;
            turn = n;
        }
    }
    if (sector < 0) {
        return false;
    }
    last = scan(sector, &next, cut);
    if (last < 0) {                     /* just begun: the one before has it */
        older = (sector + SECTORS - 1) % SECTORS;
        bool was = *cut, end = false;
        last = head(older, &before) && before == turn - 1 ? scan(older, &used, &end) : -1;
        *cut = was || end;
    }
    *at = last * 2 - OFFSET;
    return last > LOST;
}

static bool begin(int s)
{
    uint32_t h[2] = { turn + 1, ~(turn + 1) };
    if (esp_flash_write(NULL, h, start(s), sizeof h) != ESP_OK) {
        return false;
    }
    turn++;
    sector = s;
    next = 0;
    return true;
}

void place_room(void)
{
    while (spare < SECTORS - 2) {       /* all but this one and the one before it */
        int s = ((sector < 0 ? 0 : sector) + spare + 1) % SECTORS;
        if (esp_flash_erase_region(NULL, start(s), SECTOR) != ESP_OK) {
            return;
        }
        spare++;
    }
}

bool place_full(void) { return sector < 0 || (next >= RECORDS - 50 && !spare); }

static bool put(int x)
{
    if (x == last) {
        return true;
    }
    if (sector < 0 || next >= RECORDS) {
        if (!spare) {
            place_room();               /* not at a good moment, but the place comes first */
        }
        if (!spare || !begin(((sector < 0 ? 0 : sector) + 1) % SECTORS)) {
            return false;
        }
        spare--;
    }
    uint16_t c = code(x);
    int64_t t = esp_timer_get_time();
    bool ok = esp_flash_write(NULL, &c, start(sector) + 8 + next * 2, 2) == ESP_OK;
    t = esp_timer_get_time() - t;
    place_us = t > place_us ? t : place_us;
    next++;
    last = ok ? x : -1;
    return ok;
}

static void run(void *arg)
{
    for (;;) {
        ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
        for (int x; (x = want()) != written;) {
            if (!put(x)) {
                vTaskDelay(1);          /* and again: an older place must not stay the last word */
                continue;
            }
            written = x;
        }
    }
}

static void leave(int x)
{
    if (x == newest) {
        return;
    }
    newest = x;
    int far = written > LOST && x > LOST ? abs(x - written) * 2 : 0;
    place_behind = far > place_behind ? far : place_behind;
    if (!writer) {
        xTaskCreatePinnedToCore(run, "place", 3072, NULL, configMAX_PRIORITIES - 4, &writer, 0);
    }
    xTaskNotifyGive(writer);
}

int place_saving(void)
{
    savers++;
    if (writer) {
        xTaskNotifyGive(writer);
        while (written != LOST) {       /* first this, then the file */
            vTaskDelay(1);
        }
    }
    return 0;
}

void place_saved(int *unused)
{
    savers--;
    if (writer) {
        xTaskNotifyGive(writer);
    }
}

void place_put(float at)
{
    int x = lroundf((at + OFFSET) / 2);
    leave(x < 1 ? LOST : x > 4095 ? 4095 : x);
}

void place_lost(void) { leave(LOST); }

void place_wait(void)
{
    while (want() != written) {
        vTaskDelay(1);
    }
}
