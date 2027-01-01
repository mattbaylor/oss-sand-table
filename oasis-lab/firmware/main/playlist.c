/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* Playlists: several drawings one after another, with a wipe and a wait between them if wanted. A list is a small JSON file. */
#include "place.h"
#include "oasis.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>
#include <dirent.h>
#include "esp_log.h"
#include "esp_random.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

#define MOST 30
#define ENDING ".list"
#define ASIDE FILES "/list.tmp"
typedef struct { int n, wait_s; bool shuffle, repeat; char files[MOST][28], wipe[28]; } list_t;

static const char *TAG = "playlist";
static list_t list;                     /* the one that plays */
static list_state_t now;
static volatile bool active, skip;
static int64_t wait_until;
static SemaphoreHandle_t lock;          /* a stop and the next start never cross */
static TaskHandle_t task;

static bool list_ok(const char *n)
{
    size_t len = strlen(n);
    return len && len <= 20 && strspn(n, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-") == len;
}

static bool there(const char *file)
{
    char path[48];
    struct stat s;
    snprintf(path, sizeof path, FILES "/%.39s", file);
    return name_ok(file) && !stat(path, &s);
}

/* NULL when j is a good list. Drawings may have been removed since a list was saved, so `fresh` alone asks for them. */
static const char *read_list(const cJSON *j, list_t *l, bool fresh)
{
    const cJSON *a = cJSON_GetObjectItemCaseSensitive(j, "drawings"), *w = cJSON_GetObjectItemCaseSensitive(j, "wait_min"), *e;
    const char *wipe = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(j, "wipe"));
    memset(l, 0, sizeof *l);
    cJSON_ArrayForEach(e, a) {
        const char *f = cJSON_GetStringValue(e);
        if (l->n == MOST) return "30 drawings at most";
        if (!f || !name_ok(f) || (fresh && !there(f))) return "one of the drawings isn't on the table";
        strlcpy(l->files[l->n++], f, sizeof *l->files);
    }
    if (!cJSON_IsArray(a) || !l->n) return "a playlist needs a drawing";
    if (wipe && *wipe) {
        if (!name_ok(wipe) || (fresh && !there(wipe))) return "the wipe isn't on the table";
        strlcpy(l->wipe, wipe, sizeof l->wipe);
    }
    if (w && !(cJSON_IsNumber(w) && w->valuedouble >= 0 && w->valuedouble <= 1440)) return "wait_min must be 0 to 1440";
    l->wait_s = w ? lround(w->valuedouble * 60) : 0;
    l->shuffle = cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(j, "shuffle"));
    l->repeat = cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(j, "repeat"));
    return NULL;
}

static cJSON *as_json(const char *name, const list_t *l)
{
    cJSON *j = cJSON_CreateObject(), *a;
    cJSON_AddStringToObject(j, "name", name);
    a = cJSON_AddArrayToObject(j, "drawings");
    for (int i = 0; i < l->n; i++) cJSON_AddItemToArray(a, cJSON_CreateString(l->files[i]));
    cJSON_AddBoolToObject(j, "shuffle", l->shuffle);
    cJSON_AddBoolToObject(j, "repeat", l->repeat);
    cJSON_AddNumberToObject(j, "wait_min", l->wait_s / 60.0);
    cJSON_AddStringToObject(j, "wipe", l->wipe);
    return j;
}

static bool load(const char *name, list_t *l)
{
    char path[48], *b = malloc(1500);
    snprintf(path, sizeof path, FILES "/%.20s" ENDING, name);
    FILE *f = b && list_ok(name) ? fopen(path, "r") : NULL;
    size_t n = f ? fread(b, 1, 1499, f) : 0;
    if (f) fclose(f);
    if (b) b[n] = 0;
    cJSON *j = n ? api_parse(b) : NULL;
    bool good = j && !read_list(j, l, false);
    cJSON_Delete(j);
    free(b);
    return good;
}

cJSON *lists_all(void)
{
    cJSON *a = cJSON_CreateArray();
    list_t *l = malloc(sizeof *l);
    DIR *d = l ? opendir(FILES) : NULL;
    for (struct dirent *e; d && (e = readdir(d));) {
        char name[32];
        size_t n = strlen(e->d_name), end = strlen(ENDING);
        if (n <= end || n - end > 20 || strcmp(e->d_name + n - end, ENDING)) continue;
        snprintf(name, sizeof name, "%.*s", (int)(n - end), e->d_name);
        if (load(name, l)) cJSON_AddItemToArray(a, as_json(name, l));
    }
    if (d) closedir(d);
    free(l);
    return a;
}

/* A list that plays goes on as it was; the new one counts from the next start. */
const char *lists_save(const char *name, const cJSON *j)
{
    char path[48];
    if (!list_ok(name)) return "the name must be letters, digits, _ or -, 20 at most";
    list_t *l = malloc(sizeof *l);
    const char *why = l ? read_list(j, l, true) : "out of memory";
    if (!why) {
        cJSON *k = as_json(name, l);
        char *s = cJSON_PrintUnformatted(k);
        cJSON_Delete(k);
        SAVING;
        FILE *f = s ? fopen(ASIDE, "w") : NULL;
        bool good = f && fputs(s, f) >= 0;
        good = (!f || !fclose(f)) && good;
        free(s);
        snprintf(path, sizeof path, FILES "/%.20s" ENDING, name);
        if (!good || rename(ASIDE, path)) {
            unlink(ASIDE);
            why = "no room on the table";
        }
    }
    free(l);
    return why;
}

const char LISTS_PLAYING[] = "that playlist is playing: stop it first";

const char *lists_remove(const char *name)
{
    char path[48];
    if (*name && !strcmp(lists_now().name, name)) return LISTS_PLAYING;
    snprintf(path, sizeof path, FILES "/%.20s" ENDING, name);
    SAVING;
    return list_ok(name) && !unlink(path) ? NULL : "no such playlist";
}

void lists_renamed(const char *was, const char *name)
{
    xSemaphoreTake(lock, portMAX_DELAY);
    if (*was && list_ok(name) && !strcmp(now.name, was)) strlcpy(now.name, name, sizeof now.name);
    xSemaphoreGive(lock);
}

enum { DONE, OFF, MISSING };
static int draw(const char *file, const char *doing)
{
    xSemaphoreTake(lock, portMAX_DELAY);
    if (!active) {
        xSemaphoreGive(lock);
        return OFF;
    }
    now.doing = doing;
    skip = false;
    bool on = motion_bench().unlocked && player_play(file);
    xSemaphoreGive(lock);
    while (on && player_status().on) {
        vTaskDelay(pdMS_TO_TICKS(100));
    }
    if (motion_status().state == M_FAULT || !motion_bench().unlocked) {      /* someone should look at the arm first */
        active = false;
    }
    return !active ? OFF : on ? DONE : MISSING;
}

static void play(void)
{
    uint8_t order[MOST];
    int last = -1;
    for (bool again = true; again && active; again = list.repeat) {
        int drawn = 0;
        for (int i = 0; i < list.n; i++) order[i] = i;
        for (int i = list.n - 1; list.shuffle && i > 0; i--) {
            int k = esp_random() % (i + 1);
            uint8_t t = order[i];
            order[i] = order[k];
            order[k] = t;
        }
        if (list.shuffle && list.n > 1 && order[0] == last) {       /* not the same one twice running */
            order[0] = order[list.n - 1];
            order[list.n - 1] = last;
        }
        for (int i = 0; i < list.n && active; i++) {
            const char *f = list.files[order[i]];
            if (!there(f)) {
                ESP_LOGW(TAG, "%s is gone: left out", f);
                continue;
            }
            now.at = i + 1;
            strlcpy(now.next, f, sizeof now.next);
            if (drawn || last >= 0) {
                wait_until = esp_timer_get_time() + list.wait_s * 1000000LL;
                skip = false;
                now.doing = "waiting";
                while (active && !skip && esp_timer_get_time() < wait_until) {
                    vTaskDelay(pdMS_TO_TICKS(100));
                }
            }
            if (list.wipe[0] && strcmp(list.wipe, f)) {
                draw(list.wipe, "wipe");
            }
            strlcpy(now.next, i + 1 < list.n ? list.files[order[i + 1]] : list.repeat && !list.shuffle ? list.files[0] : "", sizeof now.next);
            if (active && draw(f, "drawing") == DONE) {
                drawn++;
                last = order[i];
            }
        }
        if (!drawn) break;              /* nothing left that can be drawn */
    }
}

static void run(void *arg)
{
    for (;;) {
        ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
        ESP_LOGI(TAG, "%s starts", now.name);
        play();
        ESP_LOGI(TAG, "%s ends", now.name);
        xSemaphoreTake(lock, portMAX_DELAY);
        active = false;
        now.name[0] = 0;
        xSemaphoreGive(lock);
    }
}

bool lists_play(const char *name)
{
    list_t *l = malloc(sizeof *l);
    bool good = l && load(name, l);
    xSemaphoreTake(lock, portMAX_DELAY);
    good = good && !now.name[0];        /* set until the one before has wound up */
    if (good) {
        list = *l;
        now = (list_state_t){ .count = l->n, .doing = "drawing" };
        strlcpy(now.name, name, sizeof now.name);
        active = true;
        xTaskNotifyGive(task);
    }
    xSemaphoreGive(lock);
    free(l);
    return good;
}

/* On to the next thing: past a wait, a wipe or the rest of a drawing. */
bool lists_next(void)
{
    xSemaphoreTake(lock, portMAX_DELAY);
    bool on = active;
    if (on) {
        skip = true;
        if (player_status().on) player_stop();
    }
    xSemaphoreGive(lock);
    return on;
}

void lists_stop(void)
{
    xSemaphoreTake(lock, portMAX_DELAY);
    active = false;
    xSemaphoreGive(lock);
}

bool lists_on(void) { return now.name[0]; }

list_state_t lists_now(void)
{
    xSemaphoreTake(lock, portMAX_DELAY);
    list_state_t s = now;
    xSemaphoreGive(lock);
    s.doing = s.name[0] ? s.doing : "";
    s.wait_s = strcmp(s.doing, "waiting") ? 0 : (int)fmax(0, ceil((wait_until - esp_timer_get_time()) / 1e6));
    if (!s.name[0]) s = (list_state_t){ .doing = "" };
    return s;
}

void lists_init(void)
{
    unlink(ASIDE);
    lock = xSemaphoreCreateMutex();
    xTaskCreatePinnedToCore(run, "playlist", 4096, NULL, 3, &task, 0);
}
