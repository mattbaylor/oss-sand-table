/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* Coil drive, homing and path following. One task owns the motors, woken at 1 kHz.
 *
 * READ THIS BEFORE CHANGING ANYTHING HERE. This file can break the table, and it is written so that it doesn't.
 *
 * What can break: the elbow has a one-way catch a little past folded (past the point where the ball sits in the middle).
 * Another Oasis Mini was found to have it 494 to 547 steps past; forcing the elbow through it made a loud snap. oasis.h has
 * the source. Nothing in the arm reports a collision: there is no current sensing and no encoder, and the motors pull at full
 * strength. So the firmware has to know where the elbow is, or stop when it doesn't. The hardware is solid. What it can't do
 * is protect itself from firmware that drives it the wrong way.
 *
 * What keeps the elbow off the catch, in order:
 *  1. Drawing never folds past the middle at all: kin_inverse() gives no such angle, and segment() can't overshoot into one.
 *  2. Every other move goes through jog(), and jog() won't take the elbow beyond lowest(). Any new move must use jog().
 *  3. Homing folds past the middle on purpose, because that is where the sensor lets go. It has the sensor AND lowest().
 *  4. If the sensor hasn't let go by then, this firmware doesn't suit the table, or the arm isn't where we think. Either way
 *     we stop, lock the arm, and stay locked until the first setup has been done again (refuse()).
 *  5. The first setup knows nothing yet about where the elbow is. What keeps it off the catch there is written at look_for_middle().
 * What this can't cover is written at lowest(). */
#include "oasis.h"
#include "setup.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "driver/gpio.h"
#include "driver/gptimer.h"
#include "driver/ledc.h"
#include "esp_attr.h"
#include "esp_log.h"
#include "esp_ota_ops.h"
#include "esp_private/crosscore_int.h"
#include "esp_timer.h"
#include "esp_system.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "nvs.h"
#include "place.h"

#define HZ 1000
#define AMP 1000                /* of 1023; the drivers limit coil current. Full strength: whatever the arm runs into, it pushes hard */
#define JOINT_MAX 200.0f        /* full steps/s */
/* The most we try. DON'T raise it: 500 slipped on the real table. A slip breaks nothing by itself, but afterwards the elbow isn't where we count it,
 * and the count is what keeps it off the catch. 300 (15 mm/s) runs smoothly; 400 (20 mm/s) held, though a drawing may not come out right.
 * Each mm/s over 10 raises the limit by 20 steps/s. */
#define JOINT_FAST 400.0f
#define ACCEL 3.0f              /* fraction of full speed gained per second */
#define SEEK 180.0f
#define SEEK_SLOW 20.0f
#define CIRCLE 300.0f           /* the shoulder alone, for whole turns: its mark tells after each turn whether it slipped */
#define WATCHDOG_MS 1000        /* the motors powered and nobody steering: restart rather than wait longer */
#define MARGIN 40.0f            /* full steps the index may be off before it counts as lost */
#define LOST_MS 30              /* and for how long. A jammed motor pushes until this is noticed, so keep both small */
#define COIL_OFF_TICKS (2 * HZ) /* at rest the coils go off, or motors and drivers stay hot for nothing */

static const char *TAG = "motion";
static QueueHandle_t q;
static TaskHandle_t task;
static volatile mstate_t state = M_UNHOMED;
static volatile bool want_home, want_stop, want_pause, busy;
static volatile float want_reach;       /* 0 = as it is */
static volatile float mm_s = 6;       /* the motors allow 5 to 12 */
static float joint_max = JOINT_MAX;     /* where it stands now; follows mm_s gently */
static const char *volatile fault;
static volatile bool doubt;
static struct { float at, width; } win;         /* where the shoulder's mark shows. Width 0: not known */
static volatile bool unlocked;
static volatile bool held;              /* the table locked itself, and was set up before: only its setup unlocks it, not the owner */
static volatile bool ready;             /* set up once, and nothing wrong seen since: the owner may lock and unlock as they like */
static volatile int job;                /* 2 first setup, 4 scan */
#define PAST_MAX 480.0f         /* another Mini has its catch at 494 to 547 */
#define PAST_MORE 20.0f         /* once this table has homed: how far beyond the place where its own sensor let go */
#define PAST_END 490.0f         /* and never further than this, wherever its sensor lets go */
#define LEARN_MORE 40.0f        /* the same for the setup's own homing, which may find the sensor a little further in than look() did. With 20 a real table stopped
                                 * 1 or 2 steps short of it on 2027-01-01. Never beyond LOOK_PAST, which look() may use as well */
#define LOOK_PAST 475.0f        /* the first setup looks for that place no further than this past the middle that a person saw */
#define PAST_ROUGH 475.0f       /* nor than this when the count may be off by TRACK */
static float fold = 460;        /* from where the elbow lets the sensor come on to folded. The first setup measures it. It was built in before that */
static bool searching;          /* the first setup, before the middle is known: then only this limit holds, set anew for every move */
static float search_low;
static volatile ask_t asking;           /* the question on the page. Nothing moves until it is answered, except with ASK_ROLL: there the answer stops the ball */
static volatile answer_t given;
static float went;              /* how far in a first setup that was broken off had taken the elbow, below 0. 0 = nothing to go back from */
static bool limited;
static volatile float part = -1;        /* how much of this move is done, 0 to 1, for the page. Below 0: too short to say */
static char result[160] = "";
/* True while elbow() really is the angle from folded. Homing makes it true. It survives a power cut through the flash (settle()).
 * It becomes false whenever a motor may have slipped or jammed, because then we count steps the arm never made. */
static bool sure;
static float edge;              /* the elbow angle where the sensor let go at the last good homing, below 0. 0 = never homed */
static bool noted;                      /* the flash holds the elbow's resting place, so it must be wiped before the arm moves */
static float pos[2];            /* commanded, full steps; zero = folded, once homed */
static float zero[2];           /* coil phase at position zero */
static float cur_theta, cur_rho, cur_turn, scale, pace = 1;
static double place;                /* point number with its fraction, as THRL counts */
static uint32_t arrived;
static double played, played_from;  /* ms played, over all drawings, and where this one's first point was */
static volatile bool resting;
static portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;      /* what is read together changes together */
static volatile uint32_t epoch;     /* raised by stop: points queued before it are void */

static float elbow(void) { return pos[1] - COUPLE * pos[0]; }

/* THE LIMIT. The furthest in the elbow may fold, as an elbow() angle. Folding is downwards: 0 is folded, the catch may be as near as -494.
 *
 * The sensor lets go at about -460. The limit is 20 steps beyond where it did so on this table, or PAST_MAX when that isn't known, and never
 * beyond PAST_END. A sound table doesn't get here. DON'T raise these to make a table pass: one that needs more is one this firmware can break.
 *
 * With nothing to count from, the elbow doesn't fold at all: home() refuses, locks the arm and asks for the first setup, with a person watching.
 * Until 2026-12-31 it went in by half a turn with only the sensor to stop it. That is so after a fault. After a power cut the place is known, to
 * some 16 steps: while the arm moves, track() writes it down.
 * After a run fast enough to slip (motion_doubt()) the count may be a little off. It still holds as the limit, and the next homing counts anew.
 * And if someone turns the arm by hand while the power is off, the count is wrong and nothing here can tell. */
static bool learning;           /* the setup's own homing at its end: the count is right, so this run tells what `fold` is */
static bool kept;               /* a setup on a table that knew its arm's place: the count goes on, so a power cut meanwhile doesn't lose it */
static float tight;             /* the power went while the place was being written, so it may be this much older: that much less far in, until the next homing */
static float lowest(void)
{
    if (searching) {
        return search_low;
    }
    if (!sure) {
        return INFINITY;
    }
    if (learning) {
        return -fminf(LOOK_PAST, LEARN_MORE - edge);
    }
    float far = edge < 0 ? PAST_MORE - edge : PAST_MAX;
    return -(doubt ? fminf(PAST_ROUGH, far + 5) - tight : fminf(PAST_END, far));
}

/* How far the shoulder stands from the middle of its mark: half a turn at most, either way. */
static float from_mark(void) { return remainderf(pos[0] - win.at - win.width / 2, STEPS_REV); }

/* The arm's place, kept through a power cut, so that the first homing afterwards has a limit too, and the short way to go.
 * It is only true while the arm stands still. So: written once the arm has come to rest and the coils are off, and wiped BEFORE
 * the coils come on again. A power cut in between finds nothing here, which is right: then we don't know. */
#define NOWHERE INT16_MIN
static void note(int16_t at, int16_t in)          /* in: the same for a first setup that hasn't found the middle yet (went) */
{
    nvs_handle_t h;
    bool ok = nvs_open("oasis", NVS_READWRITE, &h) == ESP_OK;
    if (ok) {
        int16_t turn = at != NOWHERE && win.width ? lroundf(from_mark()) : NOWHERE;
        ok = nvs_set_i16(h, "elbow", at) == ESP_OK && nvs_set_i16(h, "shoulder", turn) == ESP_OK && (at == NOWHERE || nvs_set_i16(h, "edge", lroundf(edge)) == ESP_OK) && nvs_set_i16(h, "in", in) == ESP_OK && nvs_set_u8(h, "doubt", doubt) == ESP_OK && nvs_commit(h) == ESP_OK;
        nvs_close(h);
    }
    if (!ok) {
        ESP_LOGE(TAG, "the arm's place could not be saved");
    }
    noted = at != NOWHERE || in;              /* also when it failed: the next move then tries to wipe it again */
}

/* And while it moves: see place.c. Written every 14 steps, and the arm gets about 2 further until it is. After a power cut the count is then off by 16 steps at most, and by the few the arm coasts. lowest() allows 5 more for that, so
 * that a sound table isn't locked, but never more than PAST_ROUGH: with a failed sensor the elbow then ends at 491 at most, and the catch is at 494. More often would wear the flash, more seldom reach the catch. */
#define TRACK 14
static void track(bool now)
{
    static float at;
    if (!sure && !kept) {
        place_lost();
        at = INFINITY;
    } else if (now || fabsf(elbow() - at) >= TRACK) {
        place_put(elbow());
        at = elbow();
    }
}

static void settle(void)
{
    if (sure && !noted) {
        note(lroundf(elbow()), 0);
    }
}

static void coils(int m, float p, float strength)
{
    float a = fmodf(p + zero[m], 4) * (float)M_PI_2, v[2] = { cosf(a) * strength, sinf(a) * strength };
    for (int c = 0; c < 2; c++) {
        int d = lroundf(v[c]);
        for (int k = 0; k < 2; k++) {
            ledc_channel_t ch = m * 4 + c * 2 + k;
            ledc_set_duty(LEDC_LOW_SPEED_MODE, ch, k == (d < 0) ? abs(d) : 0);
            ledc_update_duty(LEDC_LOW_SPEED_MODE, ch);
        }
    }
}

static void energize(bool on)
{
    static bool is_on;
    if (on == is_on) {
        return;
    }
    is_on = on;
    if (on) {
        place_wait();
        place_room();
        track(true);
        place_wait();
        if (noted) {
            note(NOWHERE, 0);              /* first this, then power: from here on the saved place is no longer true */
        }
        gpio_set_level(PIN_NSLEEP0, 1);
        gpio_set_level(PIN_NSLEEP1, 1);
        /* Build current at the held phase rather than in one jolt. */
        for (int i = 0; i <= 50; i++) {
            coils(0, pos[0], AMP * i / 50.0f);
            coils(1, pos[1], AMP * i / 50.0f);
            vTaskDelay(1);
        }
    } else {
        coils(0, 0, 0);
        coils(1, 0, 0);
        gpio_set_level(PIN_NSLEEP0, 0);
        gpio_set_level(PIN_NSLEEP1, 0);
    }
}

/* The one position check there is while drawing: the shoulder's mark must show where homing found it, and
 * nowhere else. A jammed, slipping, swapped or reversed motor breaks that within a turn. The elbow has no such
 * check: the sensor only tells about it past the centre, where a drawing never goes. */
static bool lost(void)
{
    static int bad;
    float d = fabsf(from_mark()) - win.width / 2;
    bool high = gpio_get_level(PIN_HOME);
    bad = (high && d >= MARGIN) || (!high && d < -MARGIN) ? bad + 1 : 0;
    if (bad < LOST_MS * HZ / 1000) {
        return false;
    }
    bad = 0;
    return true;
}

/* During the first setup one light goes round with the ball. The person puts it there once; from then on it follows the count. */
static float lit, lit_at[2];            /* its angle when it was put there, and the joints then */
static void follow(void)
{
    if (searching) {
        cur_theta = lit + (pos[0] - lit_at[0] + (elbow() - lit_at[1]) / 2) / STEPS_REV * 2 * (float)M_PI;
    }
}

/* GPIO 5 and 11 are inputs on this board, and nobody knows what for: a sensor at the elbow, the motor drivers' fault lines, or nothing. They are only
 * ever read, and nothing depends on them. For each: how often it was seen high and low, and the last changes with the joints' places, for GET /bench. */
static const int UNKNOWN[2] = { 5, 11 };
static struct { uint32_t high, low, changes; struct { float shoulder, elbow; bool on; } last[12]; } seen_in[2];
static void look_at_inputs(void)
{
    static int8_t was[2] = { -1, -1 }, now[2] = { -1, -1 }, same[2];
    for (int i = 0; i < 2; i++) {
        int8_t v = gpio_get_level(UNKNOWN[i]);
        v ? seen_in[i].high++ : seen_in[i].low++;
        same[i] = v == now[i] ? (same[i] < 9 ? same[i] + 1 : 9) : 0;
        now[i] = v;
        if (same[i] == 3 && v != was[i]) {          /* steady for four looks: a change, and not a spark from the motor lines */
            if (was[i] >= 0) {
                int k = seen_in[i].changes++ % 12;
                seen_in[i].last[k].shoulder = pos[0];
                seen_in[i].last[k].elbow = elbow();
                seen_in[i].last[k].on = v;
            }
            was[i] = v;
        }
    }
}
int motion_input(int i, uint32_t n[3], float (*at)[3])
{
    n[0] = seen_in[i].high;
    n[1] = seen_in[i].low;
    n[2] = seen_in[i].changes;
    int c = n[2] < 12 ? n[2] : 12;
    for (int k = 0; k < c; k++) {
        int j = (n[2] - c + k) % 12;
        at[k][0] = seen_in[i].last[j].shoulder;
        at[k][1] = seen_in[i].last[j].elbow;
        at[k][2] = seen_in[i].last[j].on;
    }
    return UNKNOWN[i];
}

static volatile uint32_t beats;

/* Everything here moves on this tick. If it ever stops, the arm would stand powered and deaf to Stop: start afresh. */
static void tick(void)
{
    static int64_t last;
    static uint32_t last_beats;
    uint32_t n = ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(WATCHDOG_MS));
    int64_t now = esp_timer_get_time();
    look_at_inputs();
    track(false);
    if (state != M_PAUSED) {
        portENTER_CRITICAL(&mux);
        played += n * 1000.0 / HZ;
        portEXIT_CRITICAL(&mux);
    }
    if (last && now - last > 100000) {
        ESP_LOGW(TAG, "late by %lld ms: %lu wake-ups waiting, %lu beats of the clock", (now - last) / 1000, (unsigned long)n, (unsigned long)(beats - last_beats));
    }
    last = now;
    last_beats = beats;
    if (!n) {
        ESP_LOGE(TAG, "the motor clock stopped: restarting");
        gpio_set_level(PIN_NSLEEP0, 0);
        gpio_set_level(PIN_NSLEEP1, 0);
        esp_restart();
    }
}

/* Move one joint by dist, stopping early when the home pin reads `until` (-1 = never). Turning the shoulder
 * takes the elbow motor along, so that the elbow keeps its angle.
 * Every move that isn't a drawing comes through here, because here is where the elbow is kept off its catch.
 * 1 = pin seen, 0 = distance done, -1 = stop requested, 2 = a person said that the ball is in the middle (roll_to() only). */
static int jog(int m, float dist, float speed, int until)
{
    float done = 0, v = 0, len = fabsf(dist), dir = dist < 0 ? -1 : 1, from[2] = { pos[0], pos[1] };
    int seen = 0;
    part = len / speed < 3 ? -1 : 0;
    while (done < len) {
        tick();
        part = part < 0 ? part : done / len;
        if (want_stop) {
            return -1;
        }
        if (asking == ASK_ROLL && given) {
            return 2;
        }
        if (until >= 0) {
            seen = gpio_get_level(PIN_HOME) == until ? seen + 1 : 0;
            if (seen >= 3) {
                return 1;
            }
        }
        v = fminf(fminf(speed, v + speed * 4 / HZ), sqrtf(2 * speed * 4 * (len - done)) + 2);
        bool in = m == 1 && dir < 0;
        float low = lowest();
        if (in) {                       /* slower towards the limit: time to press Stop or pull the plug, and no momentum at the end */
            v = fminf(v, fmaxf(30, 30 + 0.6f * (elbow() - low - 250)));
        }
        float d = fminf(v / HZ, len - done);
        if (in && elbow() - d < low) {     /* the step that would go too far is never made */
            limited = true;
            return -1;
        }
        done += d;
        pos[m] = from[m] + dir * done;      /* from the start, not bit by bit: far from zero a float would lose a little of every step */
        coils(m, pos[m], AMP);
        if (m == 0) {
            pos[1] = from[1] + COUPLE * dir * done;
            coils(1, pos[1], AMP);
        }
        follow();
    }
    return 0;
}

static const char STOPPED[] = "stopped";     /* by a person: nothing is wrong. Compared by its address */

/* Turn the shoulder once round with the sensor watched all the way. */
static const char *whole_turn(float speed)
{
    float from[2] = { pos[0], pos[1] }, v = 0;
    for (float done = 0; done < STEPS_REV;) {
        tick();
        part = done / STEPS_REV;
        if (want_stop) {
            return STOPPED;
        }
        v = fminf(fminf(speed, v + speed * 2 / HZ), sqrtf(2 * speed * 2 * (STEPS_REV - done)) + 2);
        done = fminf(STEPS_REV, done + v / HZ);
        pos[0] = from[0] + done;
        pos[1] = from[1] + COUPLE * done;
        coils(0, pos[0], AMP);
        coils(1, pos[1], AMP);
        follow();
        if (lost()) {
            return "sensor in the wrong place while the shoulder turned";
        }
    }
    return NULL;
}

/* With the shoulder on its mark: open the elbow and close it again, then find the place where the sensor
 * goes off. It must be where homing met it. Never goes further than that. */
static const char *elbow_returns(void)
{
    if (jog(1, STEPS_REV / 8, SEEK, -1) || jog(1, -STEPS_REV / 8, SEEK, -1)) {
        return STOPPED;
    }
    float from = pos[1];
    int r = jog(1, -(fold - MARGIN), SEEK, 0);
    if (!r) {
        r = jog(1, -2 * MARGIN, SEEK_SLOW, 0) == 1 ? 0 : -2;
    }
    return want_stop ? STOPPED : r || jog(1, from - pos[1], SEEK, -1) ? "the elbow is not where it should be" : NULL;
}

/* The sensor is on only with the shoulder on its mark and the elbow not folded too far past the centre. So:
 * shoulder to its mark, elbow in until the sensor goes off, back out until it comes on, and
 * `fold` more is folded, with the ball at the centre.
 *
 * The order matters. Before the elbow goes in, the shoulder steps have seen the sensor go off, on, off and on again. So a sensor
 * that is dead or stuck is found while nothing can break yet. Keep those checks in front of the elbow move. */
static const char NOT_REACHED[] = "the elbow never reached its mark";
static float let_go;            /* where that was, in the count of the moment */
static int strayed;             /* how many steps the last homing found the elbow away from where the count had it. 0 would be perfect */

/* When the arm's place is known: first the elbow outwards, then the shoulder the short way to its mark.
 *
 * WHY THE BALL GOES OUT FIRST. The elbow's belt runs over the shoulder. If one of the motors sticks while the shoulder turns, the elbow is folded or
 * opened by a fifth of that turn, and the sensor can't tell. The short way is half a turn at most, so 1024 steps for the elbow. From CLEAR that
 * ends 384 past the middle, and the catch is at 494 or more, whichever motor sticks and whichever way the shoulder goes. From the middle it would
 * end far beyond. It costs a short line in the sand. DON'T make CLEAR smaller to be rid of it. */
#define CLEAR 640.0f            /* 19 mm from the middle */
static const char *to_mark(void)
{
    if ((elbow() < CLEAR && jog(1, CLEAR - elbow(), SEEK, -1)) || jog(0, -from_mark(), SEEK, -1)) {
        return "stopped";
    }
    if (!gpio_get_level(PIN_HOME)) {        /* a motor stuck, or a person turned the arm. No search from here: that could be another whole turn */
        return "the arm isn't where it was left, so it is locked. Do the arm's setup again, under Settings";
    }
    return jog(0, -700, SEEK, 0) == 1 ? NULL : "home sensor stuck on";
}

/* When it isn't known, or not for sure: up to a whole turn until the mark shows. Nothing here helps against a motor that sticks. */
static const char *search_mark(void)
{
    if (jog(1, fmaxf(160, CLEAR - elbow()), SEEK, -1)) {
        return "stopped";
    }
    if (gpio_get_level(PIN_HOME) && jog(0, -700, SEEK, 0) != 1) {
        return "home sensor stuck on";
    }
    return jog(0, STEPS_REV * 1.1f, SEEK, 1) == 1 ? NULL : "home sensor never seen";
}

/* One motor step further in, and then a rest in which the sensor is read. As jog(): 1 = it responded, 0 = it didn't, -1 = stop requested or the limit. */
static int one_step_in(void)
{
    int r = jog(1, -1, SEEK_SLOW, 0);
    for (int i = 0, off = 0; i < HZ / 5 && !r; i++) {
        tick();
        off = gpio_get_level(PIN_HOME) ? 0 : off + 1;
        r = want_stop ? -1 : off >= 3;
    }
    return r;
}

/* The sensor should have responded by now. In the setup, a person decides whether the elbow goes on: FURTHER steps for each yes, one by one. `end` is the limit
 * that holds anyway, so a yes never buys more than that: with a failed sensor, whoever always says yes still ends short of the catch. */
#define LAST_BIT 30             /* steps, 0.9 mm: three times yes at most */
#define FURTHER 10
static answer_t ask(ask_t what);
static int ask_further(float end, float origin)
{
    int r = 0;
    while (!r && elbow() - 1 > end - .01f) {
        if (searching) {
            went = elbow() - origin;
        }
        if (ask(ASK_FURTHER) != SAID_YES) {
            return want_stop ? -1 : 0;
        }
        for (int i = 0; i < FURTHER && !r && elbow() - 1 > end - .01f; i++) {
            r = one_step_in();
        }
    }
    return r;
}

/* Where that question comes, for a table that knows its sensor: FURTHER steps beyond the place it let go at, or LAST_BIT before the limit if that is further in.
 * After a restart only `fold` is left of that place. Without it a sound table whose sensor lets go beyond 445 would be asked each time. */
static float ask_from(float end) { return fmaxf(end, fminf(end + LAST_BIT, (edge < 0 ? edge : -fold) - FURTHER)); }

static const char *find_marks(void)
{
    const char *err = sure && !doubt && win.width ? to_mark() : search_mark();
    if (err) {
        return err;
    }
    if (jog(0, -100, SEEK, -1) != 0 || gpio_get_level(PIN_HOME)) {
        return "home sensor did not clear";
    }
    if (jog(0, 160, SEEK_SLOW * 2, 1) != 1) {
        return "home sensor lost on slow approach";
    }
    win.at = pos[0];
    if (jog(0, 400, SEEK_SLOW * 3, 0) != 1) {
        return "home sensor mark too wide";
    }
    win.width = pos[0] - win.at;
    if (win.width < 2 * MARGIN + 20) {
        return "home sensor mark too narrow";
    }
    if (jog(0, -win.width / 2, SEEK, -1) != 0 || !gpio_get_level(PIN_HOME)) {
        return "home sensor lost";
    }
    /* THE DANGEROUS MOVE: inwards, past the middle, towards the catch. The sensor should end it where it did in the first setup. If the elbow doesn't
     * switch the sensor on this table, only lowest() ends it. So it must be able to
     * get that far, from wherever the elbow is: half a turn was too short from the rim. */
    if (learning) {                     /* the one homing with a person beside it, who is asked before the last stretch */
        int r = jog(1, ask_from(lowest()) - elbow(), SEEK, 0);
        if (r != 1 && (r || ask_further(lowest(), 0) != 1)) {
            return NOT_REACHED;
        }
    } else if (jog(1, lowest() - elbow() - 1, SEEK, 0) != 1) {
        return NOT_REACHED;
    }
    let_go = elbow();
    if (jog(1, 100, SEEK_SLOW, 1) != 1) {
        return "the elbow lost its mark";
    }
    if (learning) {
        fold = -elbow();
    } else if (sure) {
        strayed = lroundf(-elbow() - fold);
    }
    return jog(1, fold, SEEK, -1) ? "stopped" : NULL;
}

/* The sensor didn't end the elbow's move where it has to. This table isn't built the way we think, or its sensor has failed, or
 * the arm is not where we left it. To try again would be to drive at the catch again, now without knowing where the elbow is. So the arm is
 * locked, for good: through restarts too, until a person has gone through the first setup again. */
#define REFUSED "the sensor did not stop the elbow, so this firmware may not suit this table. The arm is locked"
#define LOCKED_REFUSED 2                /* "arm_ok" in the flash: 1 unlocked, anything else locked, this one for that reason */
#define LOCKED_ITSELF 3                 /* this one because the arm's place is lost or the sensor moved. An older version takes it for an arm the owner locked */
static void refuse(const char *why)
{
    nvs_handle_t h;
    unlocked = ready = sure = false;
    bool ok = nvs_open("oasis", NVS_READWRITE, &h) == ESP_OK;
    if (ok) {
        ok = nvs_set_u8(h, "arm_ok", LOCKED_REFUSED) == ESP_OK && nvs_commit(h) == ESP_OK;
        nvs_close(h);
    }
    ESP_LOGE(TAG, "locked: %s%s", why, ok ? "" : ", but only until the next restart: saving failed");
}

/* The arm's place is lost: locked too, but the sensor wasn't at fault. So the setup may take its short way, with a person watching. */
#define LOST_PLACE "the table lost track of its arm, so the arm is locked. Do the arm's setup again, under Settings"
static void lock(void)
{
    nvs_handle_t h;
    unlocked = sure = false;
    held = true;
    bool ok = nvs_open("oasis", NVS_READWRITE, &h) == ESP_OK;
    if (ok) {
        ok = (!ready || nvs_set_i16(h, "fold", lroundf(fold)) == ESP_OK) && nvs_set_u8(h, "arm_ok", LOCKED_ITSELF) == ESP_OK && nvs_commit(h) == ESP_OK;
        nvs_close(h);
    }
    ESP_LOGE(TAG, "locked: the arm's place isn't known%s", ok ? "" : ", but only until the next restart: saving failed");
}

/* Folded: call this zero without moving, so remember the coil phase here. The shoulder stands in the middle of its mark. */
static void folded_here(void)
{
    edge = let_go - elbow();
    win.at -= pos[0];
    for (int m = 0; m < 2; m++) {
        zero[m] = fmodf(zero[m] + pos[m], 4);
        pos[m] = 0;
    }
    joints_t j = { pos[0], pos[1] };
    kin_forward(j, &cur_theta, &cur_rho);
    cur_rho = cur_turn = 0;
    doubt = false;
    sure = true;                        /* from here elbow() is the angle from folded, and lowest() has something to count from */
    went = 0;
}

static void home(void)
{
    limited = false;
    xQueueReset(q);
    if (!sure) {                        /* then nothing but the sensor would keep the elbow off its catch */
        fault = LOST_PLACE;
        state = M_FAULT;
        want_stop = false;
        lock();
        return;
    }
    state = M_HOMING;
    fault = NULL;
    energize(true);
    const char *err = find_marks();
    if (err) {
        fault = limited ? REFUSED : want_stop ? "stopped while homing" : err;
        ESP_LOGE(TAG, "homing: %s", fault);
        energize(false);
        if (limited) {
            refuse(REFUSED);
        } else if (!want_stop) {
            lock();                     /* something jammed or slipped, or the sensor failed: the count can't be trusted any more */
        }
        state = want_stop && !limited ? M_UNHOMED : M_FAULT;
        want_stop = false;
        return;
    }
    folded_here();
    state = M_IDLE;
    ESP_LOGI(TAG, "homed; the sensor let go %.0f steps past folded", -edge);
}

static void reached(double at, uint32_t n)
{
    portENTER_CRITICAL(&mux);
    place = at;
    arrived = n ? n : arrived;
    portEXIT_CRITICAL(&mux);
}

/* The file wants the ball to stand still here. Pausing also pauses that. False when stopped. */
static bool stand(uint32_t ms)
{
    double left = ms;
    scale = 0;                          /* it sets off gently again */
    resting = true;
    while (left > 0 && !want_stop) {
        double before = played;
        state = want_pause ? M_PAUSED : M_MOVING;
        tick();
        left -= played - before;
        if (ms - left > COIL_OFF_TICKS * 1000.0 / HZ) {
            energize(false);            /* as when idle: the coils needn't be warm for ten minutes */
            settle();                   /* and as when idle: a rest can last many minutes, and the table may be switched off in it */
        }
    }
    resting = false;
    if (want_stop) {
        return false;
    }
    energize(true);
    return true;
}

/* Follow one straight-in-(theta,rho) segment, as .thr defines them. */
static bool segment(pt_t to)
{
    if (to.wind) {                      /* the same spot, counted from fewer turns: long spirals would lose precision */
        cur_theta -= to.wind * 2 * (float)M_PI;
    }
    portENTER_CRITICAL(&mux);           /* so motion_ball() never sees half of it */
    pos[0] -= to.wind * STEPS_REV;
    pos[1] -= to.wind * STEPS_REV * COUPLE;
    cur_turn = to.turn;
    portEXIT_CRITICAL(&mux);
    float t0 = cur_theta, r0 = cur_rho, dt = to.theta - t0, dr = to.rho - r0;
    double u = 0;                       /* a very slow ball would stand still in a float */
    reached(to.from, 0);
    while (u < 1) {
        tick();
        if (want_stop) {
            return false;
        }
        bool full = place_full(), hold = want_pause || full;
        scale += (hold ? -1 : 1) * ACCEL / HZ;
        scale = scale > 1 ? 1 : scale < 0 ? 0 : scale;
        if (hold && scale == 0) {
            if (full) {                 /* once in some fifty ways from the rim to the middle: a second's rest */
                place_wait();
                place_room();
                continue;
            }
            state = M_PAUSED;
            continue;
        }
        state = M_MOVING;
        pace += fminf(ACCEL / HZ, fmaxf(-ACCEL / HZ, to.pace + (to.pace_to - to.pace) * u - pace));
        /* Advance by ball travel, then slow down if a joint would go too fast. */
        float rho = r0 + dr * u, len = ARM_MM * kin_reach * hypotf(rho * dt, dr);
        float du = len > 1e-4f ? mm_s * pace * scale / HZ / len : 1;
        float cap = fminf(JOINT_FAST, fmaxf(JOINT_MAX, mm_s * 20));
        joint_max += fmaxf(-0.3f, fminf(0.3f, cap - joint_max));       /* 300 steps/s more or less in a second */
        doubt |= joint_max > 310;
        float lim = joint_max * scale / HZ;
        joints_t j = { 0 };
        for (int k = 0; k < 6; k++) {
            float un = fminf(1, u + du);
            j = kin_inverse(t0 + dt * un, r0 + dr * un);
            float worst = fmaxf(fabsf(j.m0 - pos[0]), fabsf(j.m1 - pos[1]));
            if (worst <= lim * 1.02f) {
                break;
            }
            du *= lim / worst;
        }
        /* Never jump, even if the search above did not settle (a turn at the centre). Slow both motors ALIKE: the
         * elbow angle then stays between where it is and where it should go, so it can't swing past the centre.
         * Limit each motor by itself and that is lost: the elbow is the difference of the two, and it would fold towards the catch. */
        float want[2] = { j.m0, j.m1 };
        float far = fmaxf(fabsf(want[0] - pos[0]), fabsf(want[1] - pos[1]));
        bool there = far <= lim * 1.05f;
        for (int m = 0; m < 2; m++) {
            pos[m] += there ? want[m] - pos[m] : (want[m] - pos[m]) * lim / far;
            coils(m, pos[m], AMP);
        }
        if (lost()) {
            fault = "the arm is not where it should be: jammed or knocked";
            ESP_LOGE(TAG, "%s", fault);
            energize(false);
            xQueueReset(q);
            state = M_FAULT;
            sure = false;               /* it has made fewer steps than we counted */
            busy = false;
            return false;
        }
        if (there) {
            u = fmin(1, u + du);
            cur_theta = t0 + dt * u;
            cur_rho = r0 + dr * u;
            if (u < 1) {
                reached(to.from + (to.to - to.from) * u, 0);
            }
        }
    }
    portENTER_CRITICAL(&mux);
    played_from = to.first ? played : played_from;
    portEXIT_CRITICAL(&mux);
    reached(to.to, to.n);
    return !to.rest || stand(to.rest);
}

/* ---- The first setup. A person looks, setup.c decides, this moves. */

static int color;                       /* what the marker shows now: see show() */
static volatile int ask_no;             /* its number, so that a second tap doesn't answer the next one */
static volatile int pick;               /* the light the person chose */
static const char *volatile doing = "";
static volatile int circles;
static volatile int step;               /* 1 the light, 2 an eighth, 3 the first circle, 4 smaller ones, 5 until the ball stands still, 6 until it just moves, 7 past the middle */
static volatile bool as_left;           /* nothing was taken apart, so the ball may be anywhere: we know the way out */
static bool once;                      /* a setup has been finished on this table at some time, so the way out is known, whatever went wrong since */
static volatile bool near;              /* the place is lost, and the ball is too close to the middle to begin there */

static void light_at(int led)
{
    lit = (led_placed() - led * 360.0f / NUM_LEDS) / 180 * (float)M_PI;
    lit_at[0] = pos[0];
    lit_at[1] = elbow();
    follow();
}

/* The ring during the setup: soft white all around, so that a person sees the sand, and a marker beside the ball. At most 450 mA, under the ring's limit. */
static void mark(int leds, uint8_t r, uint8_t g, uint8_t b)
{
    led_set(&(led_t){ .mode = L_FOLLOW, .width = leds * 360.0f / NUM_LEDS, .bright = 1, .r = r, .g = g, .b = b, .around = 0.15f });
}
#define PINK 255, 0, 160

/* The marker's color says what to look at: pink for the ball itself, yellow and blue for the circles in turn, green for a ball that may stand still.
 * Before a new color the whole ring shows it. People who didn't notice the change answered the old question. */
static void show(ask_t what, bool blue)
{
    static const uint8_t colors[4][3] = { { PINK }, { 255, 170, 0 }, { 0, 90, 255 }, { 0, 255, 0 } };
    int is = what == ASK_PAIR ? 1 + blue : what == ASK_STILL ? 3 : 0;
    const uint8_t *c = colors[is];
    if (is != color) {
        led_set(&(led_t){ .mode = L_SOLID, .bright = 0.3f, .r = c[0], .g = c[1], .b = c[2] });
        for (int i = 0; i < HZ && !want_stop; i++) {
            tick();
        }
    }
    color = is;
    mark(is == 1 || is == 2 ? 5 : 3, c[0], c[1], c[2]);
}

static answer_t ask(ask_t what)
{
    track(true);                        /* it may stand here for a long time, so to the step */
    energize(false);
    if (went) {
        note(NOWHERE, lroundf(went));
    }
    given = SAID_NONE;
    ask_no++;
    part = -1;
    asking = what;
    for (int led = -1; !given && !want_stop;) {
        tick();
        if (what == ASK_LIGHT && pick != led) {
            light_at(led = pick);
        }
    }
    asking = ASK_NOTHING;
    if (want_stop) {
        return SAID_NONE;
    }
    energize(true);
    return given;
}

/* Did the ball go where it was sent? `wrong`: the person says no, so the table is at fault. */
static const char *as_sent(bool *wrong)
{
    for (ask_t q = ASK_TOGETHER; q <= ASK_DISTANCE; q++) {
        answer_t a = ask(q);
        if (a != SAID_YES) {
            *wrong = a == SAID_NO;
            return a == SAID_NO ? "the ball didn't go where it should, so this firmware doesn't suit this table" : STOPPED;
        }
    }
    return NULL;
}

/* The shoulder's first whole turn, with the elbow still: the sensor must come on once and go off once.
 * In two halves, with the questions after each, because of this: the elbow's belt runs over the shoulder. If the elbow's motor sticks while the
 * shoulder turns, the shoulder folds the elbow, by 2048 steps in a whole turn. The sensor can't tell. A whole turn could reach the catch even from
 * halfway out, half a turn can't, and then a person sees that the ball has come closer. DON'T join the halves. */
static const char *learn_mark(bool *wrong)
{
    float v = 0, on = 0, off = 0, from[2] = { pos[0], pos[1] };
    int ons = 0, offs = 0, same = 0;
    bool was = gpio_get_level(PIN_HOME);
    for (float done = 0, end = STEPS_REV / 2; done < STEPS_REV;) {
        tick();
        part = done / STEPS_REV;
        if (want_stop) {
            return STOPPED;
        }
        v = fminf(fminf(SEEK, v + SEEK * 4 / HZ), sqrtf(2 * SEEK * 4 * (end - done)) + 2);
        done = fminf(end, done + v / HZ);
        pos[0] = from[0] + done;
        pos[1] = from[1] + COUPLE * done;
        coils(0, pos[0], AMP);
        coils(1, pos[1], AMP);
        follow();
        same = gpio_get_level(PIN_HOME) == was ? 0 : same + 1;
        if (same >= 3) {
            same = 0;
            was = !was;
            was ? (on = pos[0], ons++) : (off = pos[0], offs++);
        }
        if (done == end) {
            const char *err = as_sent(wrong);
            if (err) {
                return err;
            }
            end = STEPS_REV;
            v = 0;
        }
    }
    win.at = on;
    win.width = off - on + (off < on ? STEPS_REV : 0);
    if (ons != 1 || offs != 1 || win.width < 2 * MARGIN + 20 || win.width > 400) {
        ESP_LOGE(TAG, "in one turn the sensor came on %d times and went off %d times; mark %.0f steps wide", ons, offs, win.width);
        *wrong = true;
        return "the sensor didn't come on once and go off once in a turn, so this firmware doesn't suit this table";
    }
    if (jog(0, remainderf(win.at + win.width / 2 - pos[0], STEPS_REV), CIRCLE, -1)) {       /* the short way: half a turn at most, as above */
        return STOPPED;
    }
    *wrong = !gpio_get_level(PIN_HOME);
    return *wrong ? "the shoulder's mark isn't where it was a moment ago, so this firmware doesn't suit this table" : NULL;
}

/* The elbow to a place counted from where the setup began. The shoulder stands on its mark, so the sensor watches too: it lets go long
 * before the catch, unless this table's elbow doesn't switch it. And search_low ends the move where it was meant to end.
 * The last bit is always outwards, as in homing: belts and gears have play, and the middle would differ with the side we came from. */
#define PLAY 40.0f
#define LET_GO "the sensor let go before the middle was found, so an answer was wrong or this firmware doesn't suit this table"
static const char *elbow_to(float origin, float at)
{
    float to[2] = { at - PLAY, at };
    for (int i = elbow() - origin > to[0] ? 0 : 1; i < 2; i++) {
        search_low = origin + to[i] - 1;
        int r = jog(1, origin + to[i] - elbow(), SEEK, 0);
        if (r < 0) {
            limited = false;
            return want_stop ? STOPPED : "the elbow is not where it should be";
        }
        if (r > 0 || !gpio_get_level(PIN_HOME)) {
            return LET_GO;
        }
    }
    return NULL;
}

/* Slowly further in, until the person says that the ball is in the middle, or to the end. It stops within a step of the answer. The sensor watches, as in elbow_to(). */
#define ROLL 60.0f
static const char *roll_to(float origin, find_t *f, bool heed, answer_t *a)
{
    float way = origin + f->at - elbow();
    search_low = origin + f->at - 1;
    given = SAID_NONE;
    if (heed) {
        ask_no++;
        asking = ASK_ROLL;
    }
    int r = way < 0 ? jog(1, way, ROLL, 0) : 0;
    asking = ASK_NOTHING;
    went = f->proven ? elbow() - origin : 0;
    limited = false;
    if (r == 1 || !gpio_get_level(PIN_HOME)) {
        return want_stop ? STOPPED : LET_GO;
    }
    if (r == -1) {
        return want_stop ? STOPPED : "the elbow is not where it should be";
    }
    *a = given;
    if (given) {
        f->at = elbow() - origin;
    }
    return NULL;
}

static const char *circle_at(float origin, float at, bool proven)
{
    const char *err = elbow_to(origin, at);
    went = proven ? elbow() - origin : 0;
    if (!err) {
        circles++;
        err = whole_turn(CIRCLE);
    }
    return err;
}

/* How far from the sensor's place the middle is, when this table's elbow is known to switch the sensor: because a first setup has been done on it, and nothing
 * wrong was seen since. Then the setup needs about 3 circles. Else 0, and a person has to find the middle with some 24, because on a table whose sensor doesn't
 * notice the elbow, sense() would fold the arm into its catch. So never let this say anything but 0 for a table that nobody has measured. */
static bool circles_first;      /* in this setup the person chose the circles instead */
static float sensor_fold(void) { return ready && !circles_first ? fold : 0; }

/* DANGEROUS, like homing, and for the same reason allowed only after sensor_fold() said yes: inwards, past the middle, until the sensor responds. */
/* The shoulder comes to its mark from the side homing comes from. On a real table the elbow let the sensor go 17 to 19 steps sooner after a whole turn forwards. */
static bool same_side(void)
{
    float way = fminf(50, win.width / 4);
    return jog(0, way, SEEK_SLOW * 3, -1) || jog(0, -way, SEEK_SLOW * 3, -1);
}

static float sense_low;         /* as lowest(), when the place was known as the setup began. Else half a turn from there, and as far past the middle as look() goes */

/* The same for a table that has lost its arm's place: there is no limit to count to, only the sensor stops the arm. So the person taps as the ball passes the middle,
 * hears what is at stake, and says yes before the ball goes on to about where the sensor should be, and again for every BLIND steps after that. A tap is no
 * measure: it may come a hundred steps late. So after BLINDS yeses, or a no, it is 0 and the circles find the middle, and then the limit of look() holds.
 * Nobody taps: the ball rolls no further than it can without coming near the catch, and stops with a question. From halfway out that is the way to the middle. After
 * `near` it is a little more, because the ball has just come 2200 steps out from the catch at the worst. Who says that it isn't at the middle yet has seen that
 * it has PIECE steps left and more. Who says that it has gone past, gets the circles. So without a yes the arm never comes near its catch, whatever the sensor does. */
#define PIECE 350
#define CATCH 494
#define BLIND 17
#define BLINDS 5
static int past_a_tap(float origin)
{
    float way = near ? 2200 - CATCH + PIECE : STEPS_REV / 6;
    int r;
    for (;;) {
        ask_no++;
        given = SAID_NONE;
        asking = ASK_ROLL;
        r = jog(1, fmaxf(-way, sense_low - elbow() - 1), ROLL, 0);
        asking = ASK_NOTHING;
        if (r) {
            break;
        }
        went = elbow() - origin;
        if (elbow() <= sense_low || ask(ASK_SHORT) != SAID_YES) {
            return want_stop ? -1 : 0;
        }
        way = PIECE;
    }
    if (r != 2) {
        return r;
    }
    went = elbow() - origin;
    float to = elbow() - fminf(400, fold - LAST_BIT);
    if (ask(ASK_RISK) != SAID_YES) {
        return want_stop ? -1 : 0;
    }
    search_low = to - 1;
    r = jog(1, to - elbow(), SEEK, 0);
    for (int n = 0; n < BLINDS && !r; n++) {
        went = elbow() - origin;
        if (ask(ASK_BLIND) != SAID_YES) {
            return want_stop ? -1 : 0;
        }
        search_low = elbow() - BLIND - 1;
        for (int i = 0; i < BLIND && !r; i++) {
            r = one_step_in();
        }
    }
    return r;
}

static const char *sense(float origin, find_t *f, answer_t *a)
{
    search_low = sense_low;
    if (same_side()) {
        return STOPPED;
    }
    int r;
    if (kept) {                         /* the count is known, so the limit is too, and the last stretch takes a yes */
        r = jog(1, ask_from(sense_low) - elbow(), 2 * ROLL, 0);
        r = r ? r : ask_further(sense_low, origin);
    } else {
        r = past_a_tap(origin);
        if (!r) {
            went = elbow() - origin;
            limited = false;
            circles_first = true;
            *a = SAID_NO;
            return NULL;
        }
    }
    *a = SAID_YES;
    const char *err = r == 1 ? NULL : "the sensor didn't respond where it should. It may not be working, and going further could damage the table, so this firmware doesn't suit this table";
    if (!err) {         /* back out to where it comes on again, because fold counts from there, and then clear of that edge: elbow_to() takes an off for a mistake */
        err = jog(1, 100, SEEK_SLOW, 1) == 1 ? NULL : "the elbow lost its mark";
        f->at = elbow() - origin;
        if (!err && jog(1, MARGIN, SEEK, -1)) {
            err = STOPPED;
        }
    }
    went = elbow() - origin;
    limited = false;
    return want_stop ? STOPPED : err;
}

/* From the middle on: where does the elbow switch the sensor? This is homing's dangerous move, with the middle seen by a person.
 * It ends f->reach beyond the middle, and setup.c asks for no more than LOOK_PAST. Found: the arm stays there. Not found: back to the middle. */
static const char *look(float origin, find_t *f, answer_t *a)
{
    const char *err = elbow_to(origin, f->at);
    if (err) {
        return err;
    }
    if (same_side()) {
        return STOPPED;
    }
    float middle = elbow(), reach = fminf(f->reach, LOOK_PAST);
    search_low = middle - reach - 1;
    float from = middle - reach + LAST_BIT;
    if (f->fold > 0) {                  /* the sensor has already responded in this setup: f->from is the middle it gave. No question before it is late for that */
        from = fmaxf(middle - reach, fminf(from, origin + f->from - f->fold - FURTHER));
    }
    int r = jog(1, from - elbow(), SEEK, 0);
    r = r ? r : ask_further(middle - reach, origin);
    went = elbow() - origin;
    limited = false;
    if (want_stop) {
        return STOPPED;
    }
    if (r == 1 && elbow() > middle - 300) {
        return "the elbow switched the sensor off too early, so this firmware doesn't suit this table";
    }
    *a = r == 1 ? SAID_YES : SAID_NO;
    if (r != 1 && jog(1, middle - elbow(), SEEK, -1)) {
        return want_stop ? STOPPED : "the elbow is not where it should be";
    }
    return NULL;
}

/* THE OTHER DANGEROUS PART. Nobody knows yet where the elbow is, so there is no limit to hold on to, and a mistake here folds the arm into its
 * catch. What stands between the two, one behind the other:
 *  - the ball begins at least halfway out, which a person sees;
 *  - an eighth of a turn, and two questions, before anything larger. Crossed or reversed motors show there, and from halfway out an eighth of
 *    a turn can't reach the catch however the motors are connected. A whole turn could, so the first one is made in halves, with the questions again;
 *  - the elbow only moves with the shoulder on its mark, so on a table like ours the sensor ends any mistake at about 460;
 *  - no move is larger than setup.c asks for, and it doesn't ask for more than is safe if someone just taps (test_setup.c);
 *  - the search for the place where the sensor lets go ends LOOK_PAST beyond the middle.
 * `wrong` is set when the table is at fault. When the person stopped it, or the answers don't fit together, nothing is known to be broken. */
static const char *look_for_middle(bool *wrong)
{
    const char *err;
    doing = "Moving the ball out";
    if (as_left) {                      /* the way out is known: from the middle, or back the way a broken-off setup came in */
        float way = sure ? STEPS_REV / 6 - elbow() : -went;
        if (way > 0 && jog(1, way, SEEK, -1)) {
            return STOPPED;
        }
    }
    /* Outwards is safe from wherever the ball is near the middle: from the sensor's place at the worst, to halfway out. Only for a table that has been set up
     * before, because there we know which way is out. */
    if (near && jog(1, 2200, SEEK, -1)) {
        return STOPPED;
    }
    float origin = elbow();
    went = 0;
    circles_first = false;
    sense_low = as_left && sure ? lowest() : origin - STEPS_REV / 2 - LOOK_PAST;
    kept = as_left && sure;
    sure = false;
    searching = true;
    search_low = origin - 1;
    if (ask(ASK_LIGHT) != SAID_YES) {
        return STOPPED;
    }
    light_at(pick);
    step = 2;
    doing = "Moving the ball an eighth of the way round";
    if (jog(0, STEPS_REV / 8, 100, -1)) {
        return STOPPED;
    }
    if ((err = as_sent(wrong))) {
        return err;
    }
    step = 3;
    doing = "Drawing the first circle, half at a time";
    circles = 1;
    show(ASK_PAIR, false);
    if ((err = learn_mark(wrong))) {
        return err;
    }
    find_t f;
    for (find_do_t next = find_begin(&f, sensor_fold()); next != F_FOUND;) {
        answer_t a = SAID_NONE;
        int now = next == F_LOOK ? 7 : next == F_SENSE ? 4 : f.part == P_NEAR || f.part == P_SENSE ? 5 : f.part == P_OUT || f.part == P_BACK ? 6 : 4;
        step = now > step || f.part == P_AFRESH ? now : step;   /* it may have to look again, but a check on the page stays, unless the ball goes all the way back out */
        switch (next) {
        case F_ROLL:
            doing = f.proven ? "The ball rolls inwards" : "The ball rolls a little way inwards";
            show(ASK_ROLL, false);
            err = roll_to(origin, &f, f.proven, &a);
            break;
        case F_CLOSER:
            a = ask(ASK_CLOSER);
            break;
        case F_SENSE:
            doing = "The ball rolls in and a little past the middle, until the sensor responds";
            show(ASK_ROLL, false);
            err = sense(origin, &f, &a);
            break;
        case F_LOOK:
            doing = "Looking for the sensor's place past the middle";
            show(ASK_MIDDLE, false);
            err = look(origin, &f, &a);
            break;
        case F_FAILED:
            *wrong = f.wrong;
            return f.why;
        default:
            do {
                ask_t what = next == F_STILL ? ASK_STILL : ASK_PAIR;
                doing = f.part == P_AFRESH && circles_first && f.again == 1 ? "Going back out to find the middle with circles"
                      : f.part == P_AFRESH ? "Going back out to larger circles, because the answers don't fit together yet"
                      : next == F_STILL ? "Turning once, close to the middle" : f.blue ? "Drawing a blue circle" : "Drawing a yellow circle";
                show(what, f.blue);
                err = circle_at(origin, f.at, f.proven);
                a = err || next == F_DRAW ? SAID_NONE : ask(what);
            } while (a == SAID_AGAIN);
        }
        if (err) {
            *wrong = err != STOPPED;
            return err;
        }
        if (want_stop) {
            return STOPPED;
        }
        next = find_next(&f, a);
    }
    /* look() found where the elbow switches the sensor off, and stands there. From this place everything is counted. */
    float middle = origin + f.at;
    let_go = elbow();
    if (jog(1, 100, SEEK_SLOW, 1) != 1) {
        *wrong = !want_stop;
        return want_stop ? STOPPED : "the elbow lost its mark";
    }
    fold = middle - elbow();
    if (jog(1, fold, SEEK, -1)) {
        return STOPPED;
    }
    /* All is known now: this is folded, and the light's angle here tells where the ring begins. */
    float was = cur_theta;
    searching = false;
    folded_here();
    float ring = fmodf(led_placed() + (cur_theta - was) * 180 / (float)M_PI, 360);
    led_place(ring < 0 ? (ring + 360 >= 359.95f ? 0 : ring + 360) : ring >= 359.95f ? 0 : ring);
    doing = "Turning once around the middle";
    circles++;
    if ((err = whole_turn(CIRCLE))) {
        *wrong = want_stop ? false : true;
        return err;
    }
    answer_t a = ask(ASK_MIDDLE);
    if (a != SAID_YES) {
        *wrong = a == SAID_NO;
        return a == SAID_NO ? "the ball doesn't stay in the middle. The arm may be loose, or this firmware doesn't suit this table" : STOPPED;
    }
    /* look() came to the sensor's place its own way. On a real table that differed by 17 to 19 steps from sense(), so each setup moved the middle by half a
     * millimeter. What counts is what homing will find, so home once, as always, and keep that: afterwards it ends where the person saw the ball stand still. */
    doing = "Finding the middle the way it will from now on";
    float seen = fold;
    learning = true;
    err = find_marks();
    learning = false;
    if (!err && fabsf(fold - seen) > 60) {
        err = "the elbow is not where it should be";
    }
    if (!err) {
        folded_here();
        doing = "Testing the outer arm";
        err = elbow_returns();
    }
    *wrong = err && !want_stop;
    return err;
}

static bool keep(void)
{
    nvs_handle_t h;
    if (nvs_open("oasis", NVS_READWRITE, &h) != ESP_OK) {
        return false;
    }
    bool ok = nvs_set_i16(h, "fold", lroundf(fold)) == ESP_OK && nvs_set_u8(h, "arm_ok", 1) == ESP_OK && nvs_commit(h) == ESP_OK;
    nvs_close(h);
    return ok;
}

static void setup(void)
{
    float old_fold = fold, old_ring = led_placed();
    bool wrong = false, dark = !led_lit(), was = sure && as_left;     /* else it may have been pushed, so what we knew is worth nothing */
    led_t old = led_get();
    float dimmer = led_dimmer();
    limited = false;
    fault = NULL;
    circles = 0;
    color = 0;
    step = 1;
    strcpy(result, "");
    sure = was;
    state = M_HOMING;
    xQueueReset(q);
    led_dim_now(1);                     /* whatever the dimmer says, a person has to see the sand */
    mark(1, PINK);
    energize(true);
    const char *err = look_for_middle(&wrong);
    bool responded = !searching;        /* it got to the end, so the sensor has responded to the elbow more than once: it isn't the sensor that failed */
    bool moved = responded && ready && err == NOT_REACHED;      /* but it may have moved. After any other failure nothing is taken for granted */
    /* Never leave the ball near the middle with the arm locked: the next setup on a new table has to begin halfway out, and nobody could bring it there. */
    if (err && err != STOPPED && !want_stop && (responded || went < 0)) {
        doing = "Bringing the ball back out";
        float way = responded ? STEPS_REV / 6 - elbow() : -went;
        if (way > 0 && !jog(1, way, SEEK, -1)) {
            went = 0;
        }
        limited = false;
    }
    energize(false);
    searching = false;
    if (err) {
        bool stopped = err == STOPPED || want_stop;
        err = stopped ? STOPPED : err;
        fold = old_fold;
        if (led_placed() != old_ring) {
            led_place(old_ring);
        }
        if (wrong && !stopped) {
            if (moved) {
                bool counted = sure;
                lock();                 /* so the short way stays open. The middle was seen and counted from, so the count still holds, and it
                                         * must: without it only the sensor would stop the next try, and that one may have moved */
                sure = counted;
            } else {
                refuse(err);
            }
            fault = err;
        } else {
            sure = sure || was;             /* nothing slipped, so what we knew before still holds */
            if (!sure && went) {
                note(NOWHERE, lroundf(went));   /* so that the next try can go back out */
            }
        }
        state = M_UNHOMED;
    } else if (!keep()) {
        err = "it went well, but saving failed. Start over";
        state = M_UNHOMED;
    } else {
        unlocked = ready = once = true;
        held = false;
        state = M_IDLE;
    }
    kept = false;
    if (!sure) {
        place_lost();
    }
    led_dim_now(dimmer);
    dark ? led_power(false) : led_set(&old);
    want_stop = limited = false;
    color = 0;
    step = 0;
    doing = "";
    snprintf(result, sizeof result, "%s", err ? err : "done");
    ESP_LOGI(TAG, "first setup: %s; %d circles, folded %.0f steps from the sensor, mark %.0f steps wide", result, circles, fold, win.width);
}

/* Where the home sensor is on, over both joints, so the true middle can be looked for in its shape instead of by eye. First, for elbow angles
 * on both sides of folded, where the shoulder's mark begins and ends; then, across that mark, where the elbow switches it off. Homes first
 * and stays inside what homing does. About seven minutes. */
#define ROWS 32
#define NONE 9999
static struct { short elbow, shoulder, on, off; } map[ROWS];
static volatile int rows;

static const char *look_round(void)
{
    for (int e = 440; e >= -440 && e > lowest() + 5; e -= 40) {
        int on = NONE, off = NONE, r = jog(1, e - elbow(), SEEK, -1) || jog(0, -260 - pos[0], SEEK, -1) ? -1 : jog(0, 520, 60, 1);
        if (r > 0) {
            on = lroundf(pos[0]);
            r = jog(0, 260 - pos[0], 60, 0);
            off = r > 0 ? lroundf(pos[0]) : NONE;
        }
        if (r < 0) return STOPPED;
        map[rows].elbow = e;
        map[rows].shoulder = NONE;
        map[rows].on = on;
        map[rows++].off = off;
    }
    for (int s = -80; s <= 80; s += 20) {
        if (jog(1, -elbow(), SEEK, -1) || jog(0, s - pos[0], SEEK, -1)) return STOPPED;
        int r = gpio_get_level(PIN_HOME) ? jog(1, -480, 60, 0) : 0;
        if (r < 0) return STOPPED;
        map[rows].elbow = NONE;
        map[rows].shoulder = s;
        map[rows].on = NONE;
        map[rows++].off = r ? lroundf(elbow()) : NONE;
    }
    return jog(1, -elbow(), SEEK, -1) || jog(0, -pos[0], SEEK, -1) ? STOPPED : NULL;
}

static void scan(void)
{
    rows = 0;
    strcpy(result, "running");
    home();
    const char *err = fault;
    if (state == M_IDLE) {
        state = M_HOMING;
        err = look_round();
        state = err ? M_UNHOMED : M_IDLE;
    }
    if (err) {
        energize(false);
    }
    want_stop = false;
    snprintf(result, sizeof result, "%s", err ? err : "scanned");
}

static bool IRAM_ATTR on_tick(gptimer_handle_t t, const gptimer_alarm_event_data_t *e, void *c)
{
    BaseType_t woke = pdFALSE;
    beats++;
    vTaskNotifyGiveFromISR(task, &woke);
    return woke;
}

/* Called by the motor task, so that the clock interrupts the task's own core. With the clock on the other core, waking the task took a
 * signal between the cores, and in the emulator that sometimes got lost: the arm stood still for up to a second. */
static void start_clock(void)
{
    gptimer_handle_t g;
    gptimer_config_t gc = { .clk_src = GPTIMER_CLK_SRC_DEFAULT, .direction = GPTIMER_COUNT_UP, .resolution_hz = 1000000 };
    ESP_ERROR_CHECK(gptimer_new_timer(&gc, &g));
    gptimer_event_callbacks_t cb = { .on_alarm = on_tick };
    ESP_ERROR_CHECK(gptimer_register_event_callbacks(g, &cb, NULL));
    gptimer_alarm_config_t al = { .alarm_count = 1000000 / HZ, .flags.auto_reload_on_alarm = true };
    ESP_ERROR_CHECK(gptimer_set_alarm_action(g, &al));
    ESP_ERROR_CHECK(gptimer_enable(g));
    ESP_ERROR_CHECK(gptimer_start(g));
}

static void run(void *arg)
{
    task = xTaskGetCurrentTaskHandle();
    start_clock();
    int idle = 0;
    for (;;) {
        tick();
        if (job) {
            want_stop = want_pause = want_home = false;
            job == 2 ? setup() : scan();
            job = 0;
            continue;
        }
        if (want_home) {
            want_home = false;
            if (!unlocked) {
                fault = "the arm is locked until it is set up";
                continue;
            }
            want_stop = want_pause = false;
            home();
            continue;
        }
        if (want_stop) {
            want_stop = false;
            xQueueReset(q);
            busy = false;
            scale = 0;
            if (state == M_MOVING || state == M_PAUSED) {
                state = M_IDLE;
            }
        }
        if (want_reach) {               /* the ball stays where it is; only its rho is another number now */
            float theta;
            kin_reach = want_reach;
            want_reach = 0;
            kin_forward((joints_t){ pos[0], pos[1] }, &theta, &cur_rho);
            cur_rho = fminf(1, fmaxf(0, cur_rho));
        }
        pt_t p;
        if ((state == M_IDLE || state == M_MOVING || state == M_PAUSED) && xQueueReceive(q, &p, 0)) {
            if (p.epoch != epoch) {
                continue;
            }
            idle = 0;
            busy = true;
            energize(true);
            if (!segment(p)) {
                continue;           /* want_stop is handled above */
            }
            busy = false;
        } else {
            if (++idle == 100 && state == M_MOVING) {   /* not just a gap between points */
                state = M_IDLE;
                scale = 0;
            }
            if (idle > COIL_OFF_TICKS) {
                energize(false);
                settle();               /* at rest: write down where the elbow is */
            }
        }
    }
}


void motion_init(void)
{
    ledc_timer_config_t t = { .speed_mode = LEDC_LOW_SPEED_MODE, .duty_resolution = LEDC_TIMER_10_BIT,
                              .timer_num = LEDC_TIMER_0, .freq_hz = 20000, .clk_cfg = LEDC_USE_APB_CLK };
    ESP_ERROR_CHECK(ledc_timer_config(&t));
    const int pins[8] = { 7, 8, 9, 10, 1, 2, 3, 4 };
    for (int i = 0; i < 8; i++) {
        ledc_channel_config_t c = { .gpio_num = pins[i], .speed_mode = LEDC_LOW_SPEED_MODE,
                                    .channel = i, .timer_sel = LEDC_TIMER_0, .duty = 0 };
        ESP_ERROR_CHECK(ledc_channel_config(&c));
    }
    gpio_config_t out = { .pin_bit_mask = BIT64(PIN_NSLEEP0) | BIT64(PIN_NSLEEP1), .mode = GPIO_MODE_OUTPUT };
    gpio_config_t in = { .pin_bit_mask = BIT64(PIN_HOME), .mode = GPIO_MODE_INPUT };
    ESP_ERROR_CHECK(gpio_config(&out));
    ESP_ERROR_CHECK(gpio_config(&in));
    in.pin_bit_mask = BIT64(5) | BIT64(11);             /* inputs, with the chip's weak pull-up, so that a pin that is connected to nothing reads high */
    in.pull_up_en = GPIO_PULLUP_ENABLE;
    ESP_ERROR_CHECK(gpio_config(&in));
    nvs_handle_t h;
    uint8_t ok = 0;
    if (nvs_open("oasis", NVS_READONLY, &h) == ESP_OK) {
        int16_t at, in;
        float by;
        bool cut, moving = place_load(&by, &cut);
        esp_ota_img_states_t age;
        bool fresh = esp_ota_get_state_partition(esp_ota_get_running_partition(), &age) == ESP_OK && age == ESP_OTA_IMG_PENDING_VERIFY;
        if (nvs_get_i16(h, "in", &in) == ESP_OK && in < 0) {
            noted = true;
            went = fresh ? 0 : in;
        }
        if (nvs_get_i16(h, "elbow", &at) == ESP_OK && at != NOWHERE) {
            noted = true;
            int16_t was = 0;
            nvs_get_i16(h, "edge", &was);
            edge = was;
            if (nvs_get_i16(h, "shoulder", &was) == ESP_OK && was != NOWHERE) {
                pos[0] = was;
                win.at = -89;       /* its middle at 0. The next homing measures it */
                win.width = 178;
            }
            pos[1] = at + COUPLE * pos[0];
            sure = true;
            uint8_t slipped = 0;
            nvs_get_u8(h, "doubt", &slipped);
            doubt = slipped;
        } else if (moving) {         /* it was moving when the power went */
            pos[1] = by;
            sure = doubt = true;
            tight = cut ? TRACK : 0;
        }
        if (nvs_get_i16(h, "edge", &in) == ESP_OK) {
            edge = in;
        }
        nvs_get_u8(h, "arm_ok", &ok);
        /* Unlocked by an older version, which had no first setup but a check of its own: its built-in `fold` holds. */
        once = nvs_get_i16(h, "fold", &in) == ESP_OK || ok == 1;
        ready = (nvs_get_i16(h, "fold", &in) == ESP_OK ? (fold = in, true) : ok == 1) && ok != LOCKED_REFUSED;
        uint16_t v;
        if (nvs_get_u16(h, "speed", &v) == ESP_OK && v >= 10 && v <= 200) {
            mm_s = v / 10.0f;
        }
        if (nvs_get_u16(h, "reach", &v) == ESP_OK && v >= lroundf(REACH_MIN * 1000) && v <= lroundf(REACH_MAX * 1000)) {
            kin_reach = v / 1000.0f;
        }
        nvs_close(h);
    }
    unlocked = ok == 1;
    held = ok == LOCKED_ITSELF;
    fault = ok == LOCKED_REFUSED ? REFUSED : NULL;
    q = xQueueCreate(64, sizeof(pt_t));
    xTaskCreatePinnedToCore(run, "motion", 6144, NULL, configMAX_PRIORITIES - 3, &task, 1);
    /* Core 1 starts it on a signal from this core. In the emulator that signal was once lost, and nothing repeats it. */
    for (int i = 0; !beats; i++) {
        vTaskDelay(20);
        if (!beats) {
            ESP_LOGW(TAG, "not started yet: signalling again (%d)", i + 1);
            esp_crosscore_int_send_yield(1);
        }
    }
}

bench_t motion_bench(void)
{
    bench_t b = { .unlocked = unlocked, .ready = ready, .can_unlock = ready && !held, .once = once, .busy = job != 0, .sensor = gpio_get_level(PIN_HOME), .button = !gpio_get_level(PIN_BUTTON), .known = motion_known(),
                  .let_go = lroundf(-edge), .strayed = strayed, .fold = lroundf(fold), .ask = asking, .no = ask_no, .circles = circles, .step = step, .quick = sensor_fold() > 0, .doing = doing,
                  .part = state == M_HOMING && (!asking || asking == ASK_ROLL) ? part : -1 };
    strlcpy(b.result, result, sizeof b.result);
    return b;
}

static bool start_job(int j)
{
    if (job || busy || state == M_HOMING || state == M_MOVING || state == M_PAUSED) {
        return false;
    }
    job = j;
    return true;
}

int motion_map(int i, short out[4])
{
    if (i < rows) memcpy(out, &map[i], sizeof map[i]);
    return rows;
}
bool motion_scan(void) { return unlocked && start_job(4); }

bool motion_known(void) { return sure || went < 0; }

bool motion_setup(ball_t ball)
{
    if ((ball == BALL_LEFT && !motion_known()) || (ball == BALL_NEAR && !once)) {
        return false;
    }
    as_left = ball == BALL_LEFT;
    near = ball == BALL_NEAR;
    pick = 0;
    return start_job(2);
}

bool motion_light(int led)
{
    if (asking != ASK_LIGHT || led < 0 || led >= NUM_LEDS) {
        return false;
    }
    pick = led;
    return true;
}

bool motion_answer(int no, answer_t a)
{
    ask_t w = asking;
    bool fits = w == ASK_PAIR ? a == SAID_AGAIN || (a >= SAID_YELLOW2 && a <= SAID_BLUE2)
              : w == ASK_ROLL ? a == SAID_THERE
              : w == ASK_LIGHT ? a == SAID_YES
              : w == ASK_STILL ? a == SAID_YES || a == SAID_NO || a == SAID_AGAIN : a == SAID_YES || a == SAID_NO;
    if (w == ASK_NOTHING || no != ask_no || !fits) {
        return false;
    }
    given = a;
    return true;
}

bool motion_unlock(bool on)
{
    nvs_handle_t h;
    if (held) {
        return !on;                     /* it is locked already, and the reason stays */
    }
    if ((on && !ready) || job || nvs_open("oasis", NVS_READWRITE, &h) != ESP_OK) {
        return false;
    }
    bool saved = (!ready || nvs_set_i16(h, "fold", lroundf(fold)) == ESP_OK) && (!ready || nvs_set_u8(h, "arm_ok", on) == ESP_OK) && nvs_commit(h) == ESP_OK;
    nvs_close(h);
    if (saved || !on) {
        unlocked = on;
    }
    return saved;
}

void motion_home(void) { want_stop = state == M_MOVING || state == M_PAUSED; want_home = true; }
void motion_pause(bool on) { want_pause = on; }
uint32_t motion_epoch(void) { return epoch; }
void motion_stop(void) { epoch++; want_pause = false; want_stop = true; }
/* Remembered, so that a power cut doesn't bring back the slow start value. */
void motion_speed(float v)
{
    nvs_handle_t h;
    mm_s = v < 1 ? 1 : v > 20 ? 20 : v;
    if (nvs_open("oasis", NVS_READWRITE, &h) == ESP_OK) {
        nvs_set_u16(h, "speed", lroundf(mm_s * 10));    /* writes nothing when it is the same */
        nvs_commit(h);
        nvs_close(h);
    }
}
/* How far out rho 1 is. Drawings grow with it. */
bool motion_reach(float v)
{
    nvs_handle_t h;
    if (!(v >= REACH_MIN - 1e-4f && v <= REACH_MAX + 1e-4f) || job || !motion_drained() || state == M_HOMING || state == M_MOVING || state == M_PAUSED) {
        return false;
    }
    v = lroundf(v * 1000) / 1000.0f;
    want_reach = v;
    for (int i = 0; i < 50 && want_reach; i++) {
        vTaskDelay(pdMS_TO_TICKS(10));
    }
    if (nvs_open("oasis", NVS_READWRITE, &h) == ESP_OK) {
        nvs_set_u16(h, "reach", lroundf(v * 1000));
        nvs_commit(h);
        nvs_close(h);
    }
    return true;
}
/* A joint has been turned faster than 15 mm/s asks for. The elbow has no sensor to tell a slip, so find the marks again
 * before the next drawing: a slip there would show most near the middle. */
bool motion_doubt(void) { return doubt; }
bool motion_drained(void) { return !busy && uxQueueMessagesWaiting(q) == 0; }

int motion_push(pt_t p)
{
    if (p.epoch != epoch || state == M_UNHOMED || state == M_FAULT || want_stop) {
        return -1;
    }
    return xQueueSend(q, &p, pdMS_TO_TICKS(20)) == pdTRUE;
}

bool motion_ball(float *theta, float *rho)
{
    portENTER_CRITICAL(&mux);
    joints_t j = { pos[0], pos[1] };
    float turn = cur_turn;
    bool known = state == M_IDLE || state == M_MOVING || state == M_PAUSED;
    portEXIT_CRITICAL(&mux);
    kin_forward(j, theta, rho);
    *theta += turn;
    *rho = fmaxf(*rho, 0);
    return known;
}

mstatus_t motion_status(void)
{
    mstatus_t m = { .state = state, .theta = cur_theta + cur_turn, .rho = cur_rho, .speed = mm_s, .arm_theta = cur_theta,
                    .fault = fault };
    portENTER_CRITICAL(&mux);
    m.place = place;
    m.arrived = arrived;
    m.played = played - played_from;
    m.resting = resting;
    portEXIT_CRITICAL(&mux);
    return m;
}
