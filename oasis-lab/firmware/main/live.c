/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* The live feed (format/LIVE-FEED.md): what the motors and the ring are being given right now, as server-sent events.
 * One small task for each watcher. It always sends the present, so a slow watcher gets fewer frames, never old ones. */
#include "oasis.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "esp_app_desc.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "lwip/sockets.h"

#define WATCHERS 3
#define LEDS_MAX (NUM_LEDS * 15 + 16)       /* three times "7.99," for each */

typedef struct {
    httpd_req_t *r;
    char cred[33];
    bool key;
    int hz;
    char leds[LEDS_MAX], leds_was[LEDS_MAX], place[128], place_was[128], out[LEDS_MAX + 256];
} watcher_t;
static int watchers;
static portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;

static bool say(watcher_t *w, const char *kind, const char *json)
{
    char h[32];
    snprintf(h, sizeof h, "event: %s\ndata: ", kind);
    return httpd_resp_send_chunk(w->r, h, HTTPD_RESP_USE_STRLEN) == ESP_OK && httpd_resp_send_chunk(w->r, json, HTTPD_RESP_USE_STRLEN) == ESP_OK &&
           httpd_resp_send_chunk(w->r, "\n\n", 2) == ESP_OK;
}

static void leds_text(char *b)
{
    float v[NUM_LEDS * 3];
    if (!led_sent(v)) {
        strcpy(b, "null");
        return;
    }
    char *p = b;
    for (int i = 0; i < NUM_LEDS * 3; i++) {
        *p++ = i ? ',' : '[';
        p += v[i] == floorf(v[i]) ? sprintf(p, "%d", (int)v[i]) : sprintf(p, "%.2f", v[i]);
    }
    strcpy(p, "]");
}

static bool settings(watcher_t *w, char *was, size_t size)
{
    char b[128];
    led_t l = led_get();
    snprintf(b, sizeof b, "{\"speed\":%.1f,\"dim\":%.2f,\"on\":%s,\"light\":\"%s\",\"limit_ma\":%d}", motion_status().speed, led_dimmer(),
             led_lit() ? "true" : "false", led_from_pattern() ? "pattern" : led_mode_name(l.mode), LED_MAX_MA);
    if (!strcmp(b, was)) {
        return true;
    }
    strlcpy(was, b, size);
    return say(w, "settings", b);
}

static bool feed(watcher_t *w)
{
    snprintf(w->out, sizeof w->out, "{\"live\":1,\"table\":\"oasis-mini\",\"firmware\":\"%s\",\"leds\":%d,\"first_deg\":%g,\"clockwise\":true,\"hz\":%d}",
             esp_app_get_description()->version, NUM_LEDS, led_placed(), w->hz);
    if (!say(w, "hello", w->out)) {
        return false;
    }
    char set[128] = "";
    drawing_t was = { .run = UINT32_MAX };
    int64_t last = 0, checked = 0;
    TickType_t beat = xTaskGetTickCount();
    for (;;) {
        int64_t now = esp_timer_get_time();
        if (now - checked > 1000000) {          /* a key taken away stops its feed too */
            checked = now;
            if (w->key ? !auth_key(w->cred) : auth_session(w->cred) != A_FULL) {
                return false;
            }
        }
        drawing_t d = player_drawing();
        if (d.run != was.run || d.on != was.on) {
            was = d;
            snprintf(w->out, sizeof w->out, "{\"run\":%lu,\"playing\":%s,\"file\":\"%s\",\"points\":%d,\"light\":%s,\"note\":\"%s\"}", (unsigned long)d.run,
                     d.on ? "true" : "false", d.name, d.points, d.light ? "true" : "false", d.note);
            if (!say(w, "drawing", w->out)) {
                return false;
            }
        }
        if (!settings(w, set, sizeof set)) {
            return false;
        }
        float theta, rho;
        mstatus_t m = motion_status();
        int n = snprintf(w->place, sizeof w->place, "\"state\":\"%s\",\"point\":%.3f,", api_state(m.state), player_place(NULL));
        if (motion_ball(&theta, &rho)) {
            snprintf(w->place + n, sizeof w->place - n, "\"theta\":%.4f,\"rho\":%.4f", theta, rho);
        } else {
            snprintf(w->place + n, sizeof w->place - n, "\"theta\":null,\"rho\":null");
        }
        leds_text(w->leds);
        bool lit = strcmp(w->leds, w->leds_was);
        if (lit || strcmp(w->place, w->place_was) || now - last >= 1000000) {
            last = now;
            snprintf(w->out, sizeof w->out, "{\"t\":%lld,%s%s%s}", now / 1000, w->place, lit ? ",\"leds\":" : "", lit ? w->leds : "");
            strcpy(w->place_was, w->place);
            strcpy(w->leds_was, w->leds);
            if (!say(w, "frame", w->out)) {
                return false;
            }
        }
        if (xTaskGetTickCount() - beat > pdMS_TO_TICKS(500)) {
            beat = xTaskGetTickCount();         /* the watcher was slow: go on from here, don't catch up */
        }
        vTaskDelayUntil(&beat, pdMS_TO_TICKS(1000 / w->hz));
    }
}

static void leave(void) { portENTER_CRITICAL(&mux); watchers--; portEXIT_CRITICAL(&mux); }

static void run(void *arg)
{
    watcher_t *w = arg;
    feed(w);
    shutdown(httpd_req_to_sockfd(w->r), SHUT_RDWR);
    httpd_req_async_handler_complete(w->r);
    free(w);
    leave();
    vTaskDelete(NULL);
}

/* NULL when it runs on by itself, else why not */
const char *live_start(httpd_req_t *r, const char *cred, bool key, int hz)
{
    portENTER_CRITICAL(&mux);
    bool room = watchers < WATCHERS;
    watchers += room;
    portEXIT_CRITICAL(&mux);
    if (!room) {
        return "three programs are watching already";
    }
    watcher_t *w = calloc(1, sizeof *w);
    if (!w || httpd_req_async_handler_begin(r, &w->r) != ESP_OK) {
        free(w);
        leave();
        return "out of memory";
    }
    strlcpy(w->cred, cred, sizeof w->cred);
    w->key = key;
    w->hz = hz;
    httpd_resp_set_type(w->r, "text/event-stream");
    httpd_resp_set_hdr(w->r, "Cache-Control", "no-store");
    if (xTaskCreatePinnedToCore(run, "live", 5120, w, 3, NULL, 0) != pdPASS) {
        httpd_req_async_handler_complete(w->r);
        free(w);
        leave();
        return "out of memory";
    }
    return NULL;
}
