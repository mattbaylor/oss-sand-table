/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include "setup.h"
#include "thrl.h"

/* ---- Board. The motor pins and directions were right on one table. BENCH.md has it. */
#define PIN_M0 { 7, 8, 9, 10 }      /* coil A+, A-, B+, B- : shoulder */
#define PIN_M1 { 1, 2, 3, 4 }       /* elbow */
#define PIN_NSLEEP0 14
#define PIN_NSLEEP1 34
#define PIN_HOME 13                 /* high: shoulder on its mark and elbow not folded over 460 steps past the centre */
#define PIN_LED 38
#define PIN_BUTTON 37               /* low while pressed */
#define NUM_LEDS 43
#define LED0_DEG 308.0f         /* where LED 0 is until /lights_at says otherwise: measured on one table. LEDs run clockwise */
#define LED_MAX_MA 500              /* whole ring; what any USB port gives, until the supply's label is read */

/* ---- Geometry of the Oasis Mini. */
/* Full steps per joint turn: 2048 x 5:1. WillyGarage measured 10237. */
#define STEPS_REV 10240.0f
#define COUPLE 0.2f                 /* the elbow belt runs over the shoulder */
#define ARM_MM 98.4f                /* the arm straight, two links of 49.2; not measured */
#define REACH_MIN 0.97f             /* rho 1 as a share of that, until the owner sets another (POST /reach) */
#define REACH_MAX 0.99f             /* the elbow is 16 degrees short of straight here. The last 1% would take all of those */

/* ---- kin.c: ball position <-> joints. Angles in radians, rho 0..1. */
typedef struct { float m0, m1; } joints_t;      /* motor positions, full steps from folded */
joints_t kin_inverse(float theta, float rho);
void kin_forward(joints_t j, float *theta, float *rho);
extern float kin_reach;                         /* changed by the motor task only, between drawings */

/* ---- motion.c */
typedef enum { M_UNHOMED, M_HOMING, M_IDLE, M_MOVING, M_PAUSED, M_FAULT } mstate_t;
void motion_init(void);
void motion_home(void);
/* Queue a point. 1 = queued, 0 = still full after 20 ms, -1 = not able to move. */
typedef struct {
    float theta, rho;
    float turn;                     /* the file's theta minus this one */
    int wind;                       /* first count the arm's position from this many turns further on */
    double from, to;                /* the file's places this move runs between: point numbers, with a fraction where a ball row cuts a move */
    float pace, pace_to;            /* share of the speed set, at both ends */
    uint32_t rest;                  /* milliseconds to stand still on arrival */
    bool first;                     /* the way to the file's first point: the drawing hasn't begun */
    uint32_t n;                     /* this point's number over all files, always rising; 0 when it ends between two points */
    uint32_t epoch;                 /* motion_epoch() when the drawing was started: a stop since then voids the point */
} pt_t;
int motion_push(pt_t p);
uint32_t motion_epoch(void);
void motion_pause(bool on);
void motion_stop(void);
bool motion_drained(void);
void motion_speed(float mm_s);
bool motion_reach(float share);                 /* REACH_MIN to REACH_MAX, remembered; false while the arm is busy */
typedef struct {
    mstate_t state;
    float theta, rho, speed;        /* theta as the file counts it, rho 0..1 */
    float arm_theta;                /* as given to motion_push */
    double place;                   /* the file's point number, with how far on to the next */
    uint32_t arrived;               /* n of the last point reached */
    double played;                  /* the play clock, in ms since the drawing's first point was reached: it stops while paused */
    bool resting;                   /* standing still because the file asks for it */
    const char *fault;
} mstatus_t;
mstatus_t motion_status(void);
bool motion_doubt(void);
bool motion_ball(float *theta, float *rho);     /* from where the motors are driven to, not from the plan; false while that isn't known */

/* The arm stays locked, on every table, until the first setup has been done there once. It locks itself again when the sensor doesn't
 * stop the elbow where it has to (refuse() in motion.c).
 *
 * THE CATCH. The elbow has a one-way catch past the centre that breaks loudly when forced. The figure, 0.336 rad = 19 degrees = 547 steps,
 * is in WillyGarage's firmware for another Oasis Mini. The calibration published with it has 0.303 rad = 494 steps for the same
 * catch. We go by the nearer one. Nobody measured ours:
 *   https://github.com/WillyGarage/oasis-sand-table/blob/2c2469caaf32003b62f67f8464b51cbd60289a96/firmware/our-fw/our-fw.ino#L13
 *   https://github.com/WillyGarage/oasis-sand-table/blob/2c2469caaf32003b62f67f8464b51cbd60289a96/firmware-notes/calibration.json   ("EF")
 *   https://github.com/WillyGarage/oasis-sand-table#the-snap-in-the-middle-of-the-night
 * The rule: draw to the centre, never through it. Only homing and the first setup go past it, about 460 steps, because the sensor lets go there.
 * motion.c says what keeps the elbow away from the catch, and what that can't cover.
 *
 * The arm can't be seen, only the ball. So the first setup asks a person what the ball did, and finds the middle by circles that get smaller. */
typedef enum { ASK_NOTHING, ASK_LIGHT, ASK_TOGETHER, ASK_DISTANCE, ASK_CLOSER, ASK_ROLL, ASK_PAIR, ASK_STILL, ASK_MIDDLE, ASK_FURTHER, ASK_RISK, ASK_BLIND, ASK_SHORT } ask_t;
#define SETUP_STEPS 7
typedef struct {
    bool unlocked, ready, can_unlock, once, busy, sensor, button;      /* once: a setup was finished on this table at some time, so the way out is known */
    bool known;                 /* the way out is known, so a first setup may begin with the ball anywhere */
    int let_go, fold;           /* steps past folded where the elbow switches the sensor off, and on again */
    int strayed;                /* steps the last homing found the elbow away from where the count had it */
    ask_t ask;
    int no, circles;            /* the question's number; circles drawn */
    int step;                   /* of the setup: 1 to SETUP_STEPS, and 0 while none runs. The page names them */
    bool quick;                 /* the sensor will say where the middle is, so the setup takes about 3 circles and skips step 6 */
    const char *doing;
    float part;                 /* of the move that runs now: how much is done, 0 to 1. Below 0 when none runs or it is over in a moment. A move that the sensor ends may stop early */
    char result[160];
} bench_t;
bench_t motion_bench(void);
int motion_input(int i, uint32_t n[3], float (*at)[3]);        /* the two unknown inputs: see motion.c */
bool motion_known(void);
typedef enum { BALL_OUT, BALL_LEFT, BALL_NEAR } ball_t;      /* at least halfway out; where the table left it, and nothing was taken apart; closer in, on a table that was set up before */
bool motion_setup(ball_t ball);
bool motion_light(int led);                     /* first question only: light this LED instead */
bool motion_answer(int no, answer_t a);         /* false when it doesn't fit the question, or that one was answered already */
bool motion_scan(void);                         /* unlocked only: map where the home sensor is on, about seven minutes */
int motion_map(int i, short out[4]);            /* how many rows; row i is elbow, shoulder, on, off in steps, 9999 for none */
bool motion_unlock(bool on);                    /* on needs a first setup done, and nothing wrong seen since */

/* ---- led.c. Directions are degrees, same sense as theta. */
typedef enum { L_OFF, L_SOLID, L_ARC, L_FOLLOW } lmode_t;
typedef struct { lmode_t mode; float dir, width, falloff, bright; uint8_t r, g, b; float around; } led_t;     /* around: this much white on the rest of the ring. Only the setup uses it */
void led_init(void);
void led_set(const led_t *l);       /* by hand: wins over the pattern until the next one starts */
led_t led_get(void);
void led_dim(float level);          /* owner's dimmer over everything, remembered */
void led_dim_now(float level);       /* the same, not remembered: for a fade */
float led_dimmer(void);
void led_place(float deg);         /* where LED 0 is on this table, in degrees of theta, remembered */
float led_placed(void);
void led_power(bool on);            /* off darkens a drawing's light too; light set by hand switches it on again */
bool led_lit(void);
bool led_from_pattern(void);
bool led_hand_back(void);           /* false when the pattern has no light */
void led_keep(void);                /* a new file starts: what shows now stays, until led_begin */
bool led_begin(const thrl_head_t *h);   /* it has light, so the ring is the file's; false when there is no memory for it */
void led_code(const char *code);     /* blink 4b3g9r over and over; NULL stops */
bool led_sent(float out[NUM_LEDS * 3]);  /* what the ring gets, as RGB, linear 0..255; false while it blinks a sign-in code */
void led_zone(int zone);            /* button held: 0 none, 1 WiFi (blue), 2 login code (white) */
void led_row(const thrl_row_t *r, double ms);  /* its place has been reached; ms: the play clock */
/* "arc dir=90 width=60 color=#ff8000 falloff=1 bright=0.5"; keys not named keep their value. */
bool led_parse(const char *s, led_t *out);
const char *led_mode_name(lmode_t m);

/* ---- player.c: .thr and .thrl files (format/THRL-1.1.md) */
#define FILES "/f"
#define UPLOAD FILES "/upload.tmp"
void player_init(void);
bool player_play(const char *name);
void player_stop(void);
/* A file looked through from end to end before it is used. False when there isn't memory for it. */
typedef struct { int points, said, bad, bad_rows, bad_ball, twice; bool light; char why[72], ball_why[72]; } look_t;     /* twice: rests where there is one already */
bool player_look(const char *path, look_t *l);
bool player_usable(const char *path);           /* two points or more: quick for any real drawing */
double player_place(double *ms);    /* the point the ball is at, with a fraction; ms: the play clock there, NULL when not wanted */
typedef struct { bool on; char name[40]; double place; float progress; char note[104]; } pstatus_t;     /* note: why the file's light or pace isn't used */
pstatus_t player_status(void);
bool name_ok(const char *name);
typedef struct { uint32_t run; bool on, light; int points; char name[40], note[104]; } drawing_t;
drawing_t player_drawing(void);     /* the one now, or the last; run counts them */

/* ---- net.c */
typedef struct { bool setup, joined, trying, failed; uint32_t ip; char ssid[33]; } net_info_t;
void net_start(void);
net_info_t net_info(void);
bool net_try(const char *ssid, const char *pass);       /* only while setup is open */
int net_scan(char names[][33], int max);

/* ---- auth.c: one owner password, browser sessions, and named keys for programs */
typedef enum { A_NONE, A_MUST_SET, A_FULL } access_t;
typedef enum { L_OK, L_WRONG, L_WAIT } login_t;
void auth_init(void);
void auth_show_code(void);                      /* from the button, or with no password set */
bool auth_has_password(void);
bool auth_code_showing(void);
login_t auth_login(const char *text, char session[33]);
access_t auth_session(const char *session);
bool auth_key(const char *key);
bool auth_set_password(const char *pw, char session[33]);       /* signs every browser out */
void auth_logout(const char *session);
#define KEYS 6
bool auth_key_hooks(const char *key);            /* may this key see and change the webhooks? The owner decides, key by key */
bool auth_key_add(const char *name, bool hooks, char key[33]);
bool auth_key_allow(const char *name, bool hooks);
bool auth_key_remove(const char *name);
int auth_key_names(char names[KEYS][17], bool hooks[KEYS]);

/* ---- cert.c: the table's own HTTPS certificate, DER */
bool cert_get(const uint8_t **cert, size_t *cert_n, const uint8_t **key, size_t *key_n);
void cert_fingerprint(char out[65]);            /* SHA-256, hex */

#ifdef ESP_PLATFORM                      /* the rest needs ESP-IDF; test_kin.c is built without it */
/* ---- web.c: HTTPS that a slow or broken connection can't hold up */
#include "esp_http_server.h"
httpd_handle_t web_start(httpd_config_t *c);
void web_answering(int fd, int ms);             /* a handler begins; 0 = the usual time */
void web_answered(void);
bool web_aside(httpd_req_t *r, esp_err_t (*run)(httpd_req_t *));       /* false when the worker is busy */
bool web_too_slow(int64_t began, size_t bytes);

/* ---- hooks.c: messages to the owner's other programs */
#define HOOKS 4
#define HOOK_URL 160
#define HOOK_SECRET 40
typedef struct { char name[17], url[HOOK_URL], last[48]; int64_t ago; } hook_t;         /* last: what came of the latest try */
void hooks_init(void);
void hooks_say(const char *type, const char *file, double point, const char *reason);   /* never waits */
bool hooks_add(const char *name, const char *url, char secret[HOOK_SECRET]);
bool hooks_change(const char *name, const char *url);   /* keeps the secret */
bool hooks_remove(const char *name);
bool hooks_test(const char *name);
bool hooks_get(int i, hook_t *out);

/* ---- api.c. The commands return NULL when done, else why not, with the HTTP status. */
#include "cJSON.h"
void api_start(void);
#define STATUS_MAX 1200
void api_status(char *b, size_t size);

/* ---- playlist.c */
typedef struct { char name[24], next[28]; const char *doing; int at, count, wait_s; } list_state_t;     /* doing: drawing, wipe, waiting, or "" with no list on */
void lists_init(void);
cJSON *lists_all(void);
const char *lists_save(const char *name, const cJSON *list);    /* NULL when done, else why not */
extern const char LISTS_PLAYING[];
const char *lists_remove(const char *name);     /* NULL when gone; one that plays is refused */
void lists_renamed(const char *was, const char *name);  /* one that plays goes on under its new name */
bool lists_play(const char *name);
bool lists_next(void);
void lists_stop(void);              /* no next one; what is drawn now goes on until player_stop */
bool lists_on(void);
list_state_t lists_now(void);
#define LIST_BODY 1400
const char *api_command(const char *name, const char *args, const char **status);       /* args as in an address: a=1&b=2 */
const char *api_delete(const char *file, const char **status);
cJSON *api_files(void);
cJSON *api_hooks(void);
bool api_may_hook(httpd_req_t *r);      /* the owner, or a key the owner allowed to change webhooks */
const char *api_state(mstate_t s);
cJSON *api_parse(const char *text);     /* refuses brackets nested too deep for our stack */

/* ---- live.c */
const char *live_start(httpd_req_t *r, const char *cred, bool key, int hz);

/* ---- matter.cpp, only in builds with OASIS_MATTER */
typedef struct { int homes, open_s; char code[16]; } matter_t;      /* how many homes it is paired with */
void matter_start(void);
bool matter_open(void);             /* let one home pair, with a new code, for 15 minutes */
void matter_close(void);
matter_t matter_info(void);
void matter_forget(void);           /* leave every home */

/* ---- mcp.c: the same, for AI programs */
esp_err_t mcp_post(httpd_req_t *r);
esp_err_t mcp_other(httpd_req_t *r);
#endif
