/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* The 43-LED ring: solid, off, or lit from one side. */
#include "oasis.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "driver/rmt_tx.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "nvs.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

#define FPS 30
#define DIM_FRAMES 6
#define GAP (2 * 360.0f / NUM_LEDS)     /* with light all around, two dark LEDs on either side of the marker make it easy to find */

static SemaphoreHandle_t mu;
static led_t want = { L_SOLID, 90, 90, 1, 0.3f, 255, 180, 90, 0 };
static const char *const names[] = { "off", "solid", "arc", "follow" };

const char *led_mode_name(lmode_t m) { return names[m]; }
static thrl_scene_t scene;
static bool pattern;                /* the file's light is showing, not the one set by hand */
static float dim = 1;
static float led0 = LED0_DEG;
static bool power = true;
#define LOCK() xSemaphoreTake(mu, portMAX_DELAY)
#define UNLOCK() xSemaphoreGive(mu)
static double secs(void) { return esp_timer_get_time() * 1e-6; }

static char code[12];               /* pairs of a digit and r, g or b */
static double code_from;
static volatile int zone;

void led_code(const char *c) { LOCK(); strlcpy(code, c ? c : "", sizeof code); code_from = secs(); UNLOCK(); }
void led_zone(int z) { zone = z; }

/* The sign-in code: a white dot runs once round to mark the start, then each number is that
 * many blinks of its colour, with a longer dark gap between numbers. */
static void code_frame(double t, float out[NUM_LEDS][3])
{
    const double sweep = 1.2, gap = 1.6, on = 0.4, beat = 0.8;
    int n = strlen(code) / 2, blinks = 0;
    for (int i = 0; i < n; i++) {
        blinks += code[2 * i] - '0';
    }
    t = fmod(t, sweep + gap + blinks * beat + n * gap);
    memset(out, 0, sizeof(float) * NUM_LEDS * 3);
    if (t < sweep) {
        for (int k = 0; k < 4; k++) {
            float *p = out[((int)(t / sweep * NUM_LEDS) + k) % NUM_LEDS];
            p[0] = p[1] = p[2] = 0.3f;
        }
        return;
    }
    t -= sweep + gap;
    for (int i = 0; i < n && t >= 0; i++) {
        double len = (code[2 * i] - '0') * beat;
        if (t < len) {
            int c = code[2 * i + 1] == 'r' ? 0 : code[2 * i + 1] == 'g' ? 1 : 2;
            for (int k = 0; k < NUM_LEDS && fmod(t, beat) < on; k++) {
                out[k][c] = 0.35f;
            }
            return;
        }
        t -= len + gap;
    }
}

void led_set(const led_t *l) { LOCK(); want = *l; pattern = false; power = true; UNLOCK(); }
led_t led_get(void) { LOCK(); led_t l = want; UNLOCK(); return l; }
static double shown, shown_ms;      /* the place and the play clock the scene is lit for */
static bool live;                   /* the scene follows the ball */

void led_keep(void) { LOCK(); live = false; UNLOCK(); }

bool led_begin(const thrl_head_t *h)
{
    thrl_scene_t now = { .n = h->leds, .end = h->points - 1, .led = malloc(h->leds * sizeof(thrl_led_t)) };
    if (!now.led) {
        return false;
    }
    thrl_begin(&now);
    LOCK();
    thrl_led_t *old = scene.led;
    scene = now;
    shown = shown_ms = 0;
    live = pattern = true;
    UNLOCK();
    free(old);
    return true;
}
bool led_from_pattern(void) { return pattern; }
float led_dimmer(void) { return dim; }
void led_dim_now(float level) { dim = level; }
bool led_lit(void) { return power && dim > 0 && (pattern || want.mode != L_OFF); }

void led_power(bool on)
{
    LOCK();
    power = on;
    if (on && !pattern && want.mode == L_OFF) {
        want.mode = L_SOLID;
    }
    if (on && dim <= 0) {
        dim = 0.5f;
    }
    UNLOCK();
}

bool led_hand_back(void)
{
    LOCK();
    bool any = scene.led;
    if (any) {
        pattern = power = true;
    }
    UNLOCK();
    return any;
}

void led_row(const thrl_row_t *r, double ms)
{
    LOCK();
    thrl_apply(&scene, r, ms);
    UNLOCK();
}

void led_dim(float level)
{
    nvs_handle_t h;
    dim = level;
    if (nvs_open("oasis", NVS_READWRITE, &h) == ESP_OK) {
        nvs_set_u8(h, "dim", lroundf(level * 255));
        nvs_commit(h);
        nvs_close(h);
    }
}

bool led_parse(const char *s, led_t *out)
{
    char buf[128], *save;
    led_t l = *out;
    l.around = 0;
    strlcpy(buf, s, sizeof buf);
    for (char *w = strtok_r(buf, " \t\r\n&", &save); w; w = strtok_r(NULL, " \t\r\n&", &save)) {
        char *v = strchr(w, '=');
        if (v) {
            *v++ = 0;
        }
        if (!v || !strcmp(w, "mode")) {
            const char *n = v ? v : w;
            int i = 0;
            while (i < 4 && strcmp(n, names[i])) {
                i++;
            }
            if (i == 4) {
                return false;
            }
            l.mode = i;
        } else if (!strcmp(w, "color")) {
            unsigned r, g, b;
            if (sscanf(v + (*v == '#'), "%2x%2x%2x", &r, &g, &b) != 3) {
                return false;
            }
            l.r = r; l.g = g; l.b = b;
        } else {
            char *end;
            float f = strtof(v, &end);
            if (end == v || *end || !isfinite(f)) {
                return false;
            }
            if (!strcmp(w, "dir")) l.dir = f;
            else if (!strcmp(w, "width")) l.width = fminf(fmaxf(f, 1), 360);
            else if (!strcmp(w, "falloff")) l.falloff = fminf(fmaxf(f, 0), 1);
            else if (!strcmp(w, "bright")) l.bright = fminf(fmaxf(f, 0), 1);
            else return false;
        }
    }
    *out = l;
    return true;
}

/* The share of an arc's light that shows this many degrees from its middle: soft 0 is a hard edge, 1 fades all the way. */
static float weight(float off, float width, float soft)
{
    float d = fabsf(remainderf(off, 360)), h = width / 2, e = h * soft;
    return d <= h - e ? 1 : d >= h ? 0 : (h - d) / e;
}

static float sent[NUM_LEDS * 3];
static bool secret = true;              /* a program that watches must not learn the sign-in code */

bool led_sent(float out[NUM_LEDS * 3])
{
    LOCK();
    memcpy(out, sent, sizeof sent);
    bool ok = !secret;
    UNLOCK();
    return ok;
}

static void render(void *arg)
{
    rmt_channel_handle_t ch;
    rmt_encoder_handle_t enc;
    rmt_tx_channel_config_t cc = { .gpio_num = PIN_LED, .clk_src = RMT_CLK_SRC_DEFAULT,
                                   .resolution_hz = 10000000,
                                   /* all four blocks: 125 us of slack for a late refill */
                                   .mem_block_symbols = 192, .trans_queue_depth = 1, .intr_priority = 3 };
    rmt_bytes_encoder_config_t ec = { .bit0 = { .level0 = 1, .duration0 = 4, .level1 = 0, .duration1 = 9 },
                                      .bit1 = { .level0 = 1, .duration0 = 8, .level1 = 0, .duration1 = 5 },
                                      .flags.msb_first = 1 };
    ESP_ERROR_CHECK(rmt_new_tx_channel(&cc, &ch));
    ESP_ERROR_CHECK(rmt_new_bytes_encoder(&ec, &enc));
    ESP_ERROR_CHECK(rmt_enable(ch));
    static float now[NUM_LEDS][3];
    static uint8_t out[NUM_LEDS * 3];
    static float rest[NUM_LEDS * 3];
    for (int i = 0; i < NUM_LEDS * 3; i++) {
        rest[i] = fmodf(i * 0.618f, 1);         /* so that dim LEDs don't step together */
    }
    TickType_t last = xTaskGetTickCount();
    for (;;) {
        double ms, p = player_place(&ms);
        float goal[NUM_LEDS][3], total = 0;
        LOCK();
        led_t l = want;
        bool pat = pattern;
        shown = live ? p : shown;
        shown_ms = live ? ms : shown_ms;
        int special = zone ? 1 : code[0] ? 2 : 0;
        if (pat && !special) {
            thrl_ring(&scene, NUM_LEDS, led0, true, shown, shown_ms, goal);
        }
        if (special == 2) {
            code_frame(secs() - code_from, goal);
        }
        UNLOCK();
        if (l.mode == L_FOLLOW) {
            l.dir = motion_status().theta * 57.29578f;
        }
        const float hand[3] = { thrl_linear(l.r), thrl_linear(l.g), thrl_linear(l.b) };
        for (int i = 0; i < NUM_LEDS; i++) {
            float at = led0 - i * 360.0f / NUM_LEDS;
            if (special) {
                for (int c = 0; c < 3 && special == 1; c++) {
                    goal[i][c] = c == 2 || zone == 2 ? 0.2f : 0;
                }
            } else if (!pat) {
                float k = l.mode == L_OFF ? 0 : l.mode == L_SOLID ? 1 : weight(at - l.dir, l.width, l.falloff);
                for (int c = 0; c < 3; c++) {
                    goal[i][c] = l.around > 0 && fabsf(remainderf(at - l.dir, 360)) > l.width / 2 + GAP ? l.around : hand[c] * l.bright * k;
                }
            }
            total += goal[i][0] + goal[i][1] + goal[i][2];
        }
        /* About 20 mA per colour at full: dim the whole ring alike to stay inside the limit. */
        float level = special ? 1 : power ? dim : 0;         /* the code must be readable at any dimmer setting */
        bool dim_ones = false;
        float k = 255 * level * fminf(1, LED_MAX_MA / fmaxf(1, total * level * 20));
        for (int i = 0; i < NUM_LEDS; i++) {
            static const uint8_t wire[3] = { 1, 0, 2 };     /* GRB */
            for (int c = 0; c < 3; c++) {
                float g = goal[i][wire[c]] * k;
                now[i][c] += (g - now[i][c]) * (special || pat ? 1 : 0.15f);      /* light set by hand: about a quarter second */
                if (fabsf(g - now[i][c]) < 0.3f) {
                    now[i][c] = g;
                }
                dim_ones |= now[i][c] > 0.1f && now[i][c] < 8 && now[i][c] != floorf(now[i][c]);
            }
        }
        LOCK();
        secret = special == 2;
        for (int i = 0; i < NUM_LEDS; i++) {
            static const uint8_t rgb[3] = { 1, 0, 2 };
            for (int c = 0; c < 3; c++) {
                float v = now[i][rgb[c]];
                sent[i * 3 + c] = v <= 0.1f ? 0 : v < 8 ? v : lroundf(v);
            }
        }
        UNLOCK();
        /* An LED has 255 steps, and near dark one step is a big jump: #102040 at level 20 is less than half a step. So
         * dim ones switch between two steps, 200 times a second, in the right proportion. */
        for (int n = dim_ones ? DIM_FRAMES : 1, f = 0; f < n; f++) {
            for (int i = 0; i < NUM_LEDS * 3; i++) {
                float v = now[i / 3][i % 3];
                if (v < 8 && v > 0.1f) {
                    rest[i] += v;
                    out[i] = rest[i];
                    rest[i] -= out[i];
                } else {
                    out[i] = lroundf(v);
                }
            }
            rmt_transmit_config_t tc = { 0 };
            ESP_ERROR_CHECK_WITHOUT_ABORT(rmt_transmit(ch, enc, out, sizeof out, &tc));
            rmt_tx_wait_all_done(ch, 100);
            vTaskDelayUntil(&last, pdMS_TO_TICKS(1000 / FPS / n));
        }
    }
}

void led_place(float deg)
{
    nvs_handle_t h;
    LOCK();
    led0 = deg;
    UNLOCK();
    if (nvs_open("oasis", NVS_READWRITE, &h) == ESP_OK) {
        nvs_set_u16(h, "led0", lroundf(deg * 10));
        nvs_commit(h);
        nvs_close(h);
    }
}

float led_placed(void) { return led0; }

void led_init(void)
{
    mu = xSemaphoreCreateMutex();
    nvs_handle_t h;
    uint8_t d;
    uint16_t at;
    if (nvs_open("oasis", NVS_READONLY, &h) == ESP_OK) {
        if (nvs_get_u16(h, "led0", &at) == ESP_OK && at < 3600) {
            led0 = at / 10.0f;
        }
        if (nvs_get_u8(h, "dim", &d) == ESP_OK) {
            dim = d / 255.0f;
        }
        nvs_close(h);
    }
    xTaskCreatePinnedToCore(render, "led", 4096, NULL, 5, NULL, 0);
}
