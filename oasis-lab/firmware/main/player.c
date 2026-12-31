/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* Plays .thr and .thrl files. The light is tied to places on the line, so it stays with the ball at any speed. */
#include "oasis.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "esp_log.h"
#include <unistd.h>
#include "esp_littlefs.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

static const char *TAG = "player";
static char current[40];
static volatile bool playing, cancel, drawing;
static volatile uint32_t runs;
static volatile uint32_t began;         /* motion_epoch() at the start of this drawing */
static SemaphoreHandle_t start;

bool name_ok(const char *n)
{
    size_t len = strlen(n);
    if (len < 5 || len > 27 || n[0] == '.' || (strcmp(n + len - 4, ".thr") && (len < 6 || strcmp(n + len - 5, ".thrl")))) {
        return false;
    }
    return strspn(n, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-.") == len;
}

static thrl_head_t head;
static thrl_in_t line, light;           /* the track is read ahead of the light, so each has its own handle */
static thrl_row_t row;                  /* the next row, waiting for the ball */
static bool have;
static double last_row;
static FILE *ball_f;
static thrl_in_t ball_in;               /* the ball table is read along with the track */
static thrl_ball_t ball;                /* its next row, waiting for the track */
static thrl_ball_last_t last_ball;
static thrl_pace_t pace;
static bool have_ball, dark;            /* dark: the file's light can't be used */
static char note[104];                  /* why the file's light or pace isn't used */
static uint32_t npts;                   /* points sent, over all files, so numbers never repeat */
static volatile uint32_t first_n = 1;   /* number of this file's first point */

double player_place(double *ms)
{
    mstatus_t m = motion_status();
    bool there = m.arrived >= first_n;
    if (ms) {
        *ms = there ? m.played : 0;
    }
    return there ? m.place : 0;
}

static void next(void)                  /* the next good row */
{
    static int bad;
    bad = last_row > 0 ? bad : 0;
    while ((have = thrl_row(&light, &head, &last_row, &row)) && row.why) {
        if (bad++ < 5) {
            ESP_LOGW(TAG, "a light row before offset %ld ignored: %s", light.at, row.why);
        }
    }
}

/* Apply the light rows whose place the ball has reached. Called from every wait below, because the motion queue holds
 * many points and the ball is usually well behind the line being read. */
static void run_cues(void)
{
    static bool paused;
    double ms, p = player_place(&ms);
    bool now = motion_status().state == M_PAUSED;
    if (now != paused) {
        paused = now;
        if (!cancel) {                  /* stopping a paused drawing doesn't resume it */
            hooks_say(now ? "drawing.paused" : "drawing.resumed", current, p, "");
        }
    }
    while (have && row.point <= p && !cancel) {
        led_row(&row, ms);
        next();
    }
}

static void begin_light(void)
{
    led_keep();
    first_n = npts + 1;                 /* from here the place is 0 until the ball reaches the first point */
    last_row = 0;
    have = false;
    note[0] = 0;
    if (head.why[0]) {
        snprintf(note, sizeof note, "light ignored: %s", head.why);
    } else if (head.light && !led_begin(&head)) {
        snprintf(note, sizeof note, "light ignored: no memory for %d LEDs", head.leds);
    } else if (head.light) {
        next();
        run_cues();
    }
    dark = note[0];
    if (!dark && head.ball_why[0]) {
        snprintf(note, sizeof note, "speeds and rests ignored: %s", head.ball_why);
    }
    if (note[0]) {
        ESP_LOGW(TAG, "%s", note);
    }
}

static void next_ball(void)             /* the next good row of the ball table */
{
    while ((have_ball = have_ball && thrl_ball(&ball_in, &head, &last_ball, &ball)) && ball.why) {
        ESP_LOGW(TAG, "a ball row before offset %ld ignored: %s", ball_in.at, ball.why);
    }
}

static uint32_t take_ball(double at)    /* the rows at this place: the speed from here on, and how long to rest first */
{
    float rest = 0;
    for (; have_ball && ball.point <= at; next_ball()) {
        thrl_pace(&pace, &ball);
        rest = fmaxf(rest, ball.rest);  /* one row at most has any */
    }
    return lroundf(rest);
}

static void send(pt_t p)
{
    for (int r; !cancel && (r = motion_push(p)) <= 0;) {
        if (r < 0) {                    /* never set it back: a stop may have come while we waited */
            cancel = true;
        }
        run_cues();
    }
    run_cues();
}

#define TAU 6.283185307179586

static void draw(void)
{
    double x, x0 = 0, base = 0;
    float rho, rho0 = 0;
    uint32_t i = 0;
    for (int k; !cancel && (k = thrl_point(&line, &x, &rho));) {
        if (k < 0) {
            continue;
        }
        x = fmin(fmax(x, -1e7), 1e7);
        pt_t p = { .first = !i, .epoch = began };
        ++npts;
        if (!i) {                     /* no needless turns to reach the start */
            base = TAU * rint((motion_status().arm_theta - x) / TAU);
        } else if (fabs(x + base) > 16 * TAU) {
            p.wind = rint((x + base) / TAU);
            base -= p.wind * TAU;
        }
        p.turn = -base;
        /* The move is cut where a ball row is due and where a change of speed ends, so that in each piece the speed runs evenly. */
        double end = i, done = i ? i - 1 : 0;
        do {
            double to = have_ball && ball.point < end ? ball.point : end, over = pace.at + pace.over;
            to = pace.over > 0 && over > done + 1e-9 && over < to - 1e-9 ? over : to;
            float u = i ? to - (i - 1) : 1;
            p.from = done;
            p.to = to;
            p.theta = to < end ? x0 + (x - x0) * (to - (i - 1)) + base : x + base;
            p.rho = to < end ? rho0 + (rho - rho0) * u : rho;
            p.pace = i ? thrl_speed(&pace, done) / 100 : 1;
            p.pace_to = i ? thrl_speed(&pace, to) / 100 : 1;
            p.rest = take_ball(to);
            p.n = to < end ? 0 : npts;
            send(p);
            p.wind = 0;
            done = to;
        } while (done < end && !cancel);
        x0 = x;
        rho0 = rho;
        i++;
    }
    while (!cancel && !motion_drained()) {      /* until the ball has reached the last point */
        vTaskDelay(10);
        run_cues();
    }
    run_cues();
}

static void run(void *arg)
{
    for (;;) {
        xSemaphoreTake(start, portMAX_DELAY);
        char path[48];
        snprintf(path, sizeof path, FILES "/%s", current);
        FILE *f = fopen(path, "r"), *g = f ? fopen(path, "r") : NULL;
        ball_f = NULL;
        if (g) {
            thrl_scan(f, &head, &line);
            if (head.bad) {
                ESP_LOGW(TAG, "%d lines ignored: not points", head.bad);
            }
            thrl_open(&line, f, 0);
            thrl_open(&light, g, head.start);
            if (head.ball && !(ball_f = fopen(path, "r"))) {
                head.ball = false;
                strcpy(head.ball_why, "no memory");
            }
            pace = (thrl_pace_t){ 100, 100, 0, 0 };
            last_ball = (thrl_ball_last_t){ 0, -1 };
            if ((have_ball = head.ball)) {
                thrl_open(&ball_in, ball_f, head.ball_start);
                next_ball();
            }
            begin_light();
            runs++;
            drawing = true;
            if (motion_status().state == M_UNHOMED || motion_status().state == M_FAULT || motion_doubt()) {
                motion_home();
                vTaskDelay(100);
                while (motion_status().state == M_HOMING && !cancel) {
                    vTaskDelay(50);
                }
            }
        }
        for (int i = 0; i < 100 && motion_status().state == M_MOVING && !cancel; i++) {
            vTaskDelay(pdMS_TO_TICKS(20));      /* the arm counts as moving for a moment after the drawing before */
        }
        if (g && motion_status().state == M_IDLE && !cancel) {
            ESP_LOGI(TAG, "playing %s", current);
            hooks_say("drawing.started", current, 0, "");
            draw();
            ESP_LOGI(TAG, "%s %s", cancel ? "stopped" : "finished", current);
            bool stuck = motion_status().state == M_FAULT;
            hooks_say(stuck ? "arm.stalled" : cancel ? "drawing.stopped" : "drawing.finished", current, player_place(NULL), stuck ? motion_status().fault : "");
        } else if (g && cancel) {
            hooks_say("drawing.stopped", current, 0, "");
        } else {
            const char *why = g ? motion_status().fault : "the file can't be read";
            ESP_LOGE(TAG, "cannot play %s", current);
            hooks_say("table.error", current, 0, why ? why : "the arm isn't ready");
        }
        if (ball_f) fclose(ball_f);
        if (g) fclose(g);
        if (f) fclose(f);
        drawing = false;
        playing = false;
    }
}

typedef struct { thrl_in_t in; thrl_head_t h; thrl_row_t row; thrl_ball_t ball; } look_mem_t;

bool player_look(const char *path, look_t *l)
{
    look_mem_t *m = malloc(sizeof *m);
    FILE *f = m ? fopen(path, "r") : NULL;
    memset(l, 0, sizeof *l);
    if (f) {
        double last = 0;
        thrl_scan(f, &m->h, &m->in);
        *l = (look_t){ .points = m->h.points, .said = m->h.said, .bad = m->h.bad, .light = m->h.light };
        strlcpy(l->why, m->h.why, sizeof l->why);
        strlcpy(l->ball_why, m->h.ball_why, sizeof l->ball_why);
        if (m->h.light) {
            thrl_open(&m->in, f, m->h.start);
            while (thrl_row(&m->in, &m->h, &last, &m->row)) {
                l->bad_rows += m->row.why != NULL;
            }
        }
        if (m->h.ball) {
            thrl_ball_last_t at = { 0, -1 };
            thrl_open(&m->in, f, m->h.ball_start);
            while (thrl_ball(&m->in, &m->h, &at, &m->ball)) {
                l->twice += m->ball.twice;
                l->bad_ball += m->ball.why && !m->ball.twice;
            }
        }
        fclose(f);
    }
    free(m);
    return f != NULL;
}

bool player_usable(const char *path)
{
    thrl_in_t *in = malloc(sizeof *in);
    FILE *f = in ? fopen(path, "r") : NULL;
    int n = 0;
    if (f) {
        double theta;
        float rho;
        thrl_open(in, f, 0);
        for (int k; n < 2 && (k = thrl_point(in, &theta, &rho));) {
            n += k > 0;
        }
        fclose(f);
    }
    free(in);
    return n == 2;
}

bool player_play(const char *name)
{
    char path[48];
    snprintf(path, sizeof path, FILES "/%.39s", name);
    if (!name_ok(name) || playing || !player_usable(path)) {
        return false;
    }
    strlcpy(current, name, sizeof current);
    began = motion_epoch();             /* before the flag: a stop from here on is seen in one or the other */
    cancel = false;
    playing = true;
    xSemaphoreGive(start);
    return true;
}

drawing_t player_drawing(void)
{
    drawing_t d = { .run = runs, .on = drawing, .light = head.light && !dark, .points = head.points };
    strlcpy(d.name, current, sizeof d.name);
    strlcpy(d.note, note, sizeof d.note);
    if (!d.run) {
        d.light = false;
        d.points = d.name[0] = 0;
    }
    return d;
}

void player_stop(void) { cancel = true; motion_stop(); }

pstatus_t player_status(void)
{
    pstatus_t s = { .on = playing };
    if (s.on) {
        strlcpy(s.name, current, sizeof s.name);
        s.place = player_place(NULL);
        s.progress = head.points > 1 ? fmin(1, s.place / (head.points - 1)) : 0;
    }
    strlcpy(s.note, note, sizeof s.note);
    return s;
}

void player_init(void)
{
    /* Files survive a power cut in the middle of a write. Without storage the table still starts, so it can be seen and updated. */
    esp_vfs_littlefs_conf_t c = { .base_path = FILES, .partition_label = "storage", .format_if_mount_failed = true };
    esp_err_t e = esp_vfs_littlefs_register(&c);
    if (e != ESP_OK) {
        ESP_LOGE(TAG, "no storage: %s", esp_err_to_name(e));
    }
    unlink(UPLOAD);                     /* what a power cut left behind */
    unlink(FILES "/ai.tmp");
    start = xSemaphoreCreateBinary();
    xTaskCreatePinnedToCore(run, "player", 5120, NULL, 4, NULL, 0);
}
