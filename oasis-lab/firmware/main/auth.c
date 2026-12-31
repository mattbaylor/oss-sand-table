/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* Sign-in. With no password, or after the button is held for 10 s, the ring blinks a one-time
 * code such as 4blue3green9red: whoever can see the table can sign in, and must then choose a
 * password. Programs get named keys, each of which can be cancelled alone.
 * Only salted hashes are stored. The page is HTTPS only (web.c). */
#include "oasis.h"
#include <ctype.h>
#include <stdio.h>
#include <string.h>
#include "esp_log.h"
#include "esp_random.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "mbedtls/constant_time.h"
#include "mbedtls/pkcs5.h"
#include "mbedtls/sha256.h"
#include "nvs.h"

#define PAIRS 3                 /* 27^3 = 19683 codes */
#define TRIES 5
#define WAIT_S 60
#define CODE_S 600
#define ROUNDS 10000
#define SESSIONS 12
#define SESSION_S (30 * 86400)

static SemaphoreHandle_t mu;
static struct { uint8_t salt[16], hash[32]; } pw;
static bool have_pw;
static struct { char name[17]; uint8_t hash[32]; } keys[KEYS];
/* Which keys may see and change the webhooks: the start of such a key's hash. Kept apart from the keys, so that those of an
 * earlier version still load, and so that a new key never takes over what a cancelled one was allowed. */
static uint8_t may[KEYS][8];
static struct { uint8_t hash[32]; access_t level; int64_t until; } ses[SESSIONS];
static char code[2 * PAIRS + 1];
static int64_t code_until, wait_until;
static int wrong;
#define LOCK() xSemaphoreTake(mu, portMAX_DELAY)
#define UNLOCK() xSemaphoreGive(mu)

static int64_t secs(void) { return esp_timer_get_time() / 1000000; }
static void sha(const char *s, uint8_t out[32]) { mbedtls_sha256((const uint8_t *)s, strlen(s), out, 0); }
static bool same(const void *a, const void *b, size_t n) { return !mbedtls_ct_memcmp(a, b, n); }

static void stretch(const char *text, const uint8_t salt[16], uint8_t out[32])
{
    ESP_ERROR_CHECK(mbedtls_pkcs5_pbkdf2_hmac_ext(MBEDTLS_MD_SHA256, (const uint8_t *)text, strlen(text),
                                                  salt, 16, ROUNDS, 32, out));
}

static void random_text(char out[33])
{
    uint8_t b[32];
    esp_fill_random(b, sizeof b);
    for (int i = 0; i < 32; i++) {
        out[i] = "abcdefghijkmnpqrstuvwxyz23456789"[b[i] & 31];
    }
    out[32] = 0;
}

static bool store(const char *key, const void *v, size_t n)
{
    nvs_handle_t h;
    if (nvs_open("oasis", NVS_READWRITE, &h) != ESP_OK) {
        return false;
    }
    bool ok = nvs_set_blob(h, key, v, n) == ESP_OK && nvs_commit(h) == ESP_OK;
    nvs_close(h);
    return ok;
}

static bool may_hook(int i) { return keys[i].name[0] && same(may[i], keys[i].hash, sizeof may[i]); }

static void new_code(void)
{
    for (int i = 0; i < PAIRS; i++) {
        uint32_t r;
        do {
            r = esp_random();
        } while (r >= 0xffffffffu / 27 * 27);           /* keep every code equally likely */
        code[2 * i] = '1' + r % 9;
        code[2 * i + 1] = "rgb"[r / 9 % 3];
    }
    code[2 * PAIRS] = 0;
    code_until = secs() + CODE_S;
    wrong = 0;
    led_code(code);
}

static void end_code(void)
{
    memset(code, 0, sizeof code);
    led_code(NULL);
}

/* Call with the lock held, before looking at the code. */
static void tidy(void)
{
    if (code[0] && secs() > code_until) {
        end_code();
    }
}

static void tidy_now(void *arg) { LOCK(); tidy(); UNLOCK(); }

void auth_show_code(void)
{
    LOCK();
    if (secs() >= wait_until) {
        new_code();
        ESP_LOGI("auth", "showing a sign-in code on the ring");
    }
    UNLOCK();
}

bool auth_has_password(void) { return have_pw; }
bool auth_code_showing(void) { return code[0]; }

static void open_session(access_t level, char session[33])
{
    int k = 0;
    for (int i = 0; i < SESSIONS; i++) {                /* a free place, or the oldest */
        if (ses[i].level == A_NONE || ses[i].until < secs()) {
            k = i;
            break;
        }
        k = ses[i].until < ses[k].until ? i : k;
    }
    random_text(session);
    sha(session, ses[k].hash);
    ses[k].level = level;
    ses[k].until = secs() + (level == A_FULL ? SESSION_S : CODE_S);
}

/* "4 Blue, 3 green 9red" -> "4b3g9r" */
static bool as_code(const char *s, char out[2 * PAIRS + 1])
{
    static const char *const names[] = { "red", "green", "blue" };
    char b[40];
    int n = 0, k = 0;
    for (; *s && n < (int)sizeof b - 1; s++) {
        if (isalnum((unsigned char)*s)) {
            b[n++] = tolower((unsigned char)*s);
        }
    }
    b[n] = 0;
    for (char *p = b; *p; k++) {
        int c = 0;
        if (k == PAIRS || *p < '1' || *p > '9') {
            return false;
        }
        out[2 * k] = *p++;
        while (c < 3 && strncmp(p, names[c], strlen(names[c]))) {
            c++;
        }
        if (c == 3) {
            return false;
        }
        out[2 * k + 1] = names[c][0];
        p += strlen(names[c]);
    }
    out[2 * PAIRS] = 0;
    return k == PAIRS;
}

login_t auth_login(const char *text, char session[33])
{
    char c[2 * PAIRS + 1];
    uint8_t h[32];
    login_t r = L_WRONG;
    LOCK();
    tidy();
    if (secs() < wait_until) {
        UNLOCK();
        return L_WAIT;
    }
    if (code[0] && as_code(text, c) && same(c, code, 2 * PAIRS)) {
        end_code();                                     /* works once */
        open_session(A_MUST_SET, session);
        r = L_OK;
    } else if (have_pw) {
        stretch(text, pw.salt, h);
        if (same(h, pw.hash, 32)) {
            open_session(A_FULL, session);
            r = L_OK;
        }
    }
    if (r == L_OK) {
        wrong = 0;
    } else if (++wrong >= TRIES) {
        wrong = 0;
        wait_until = secs() + WAIT_S;
        if (code[0]) {
            new_code();                                 /* earlier guesses no longer narrow it down */
        }
    }
    UNLOCK();
    return r;
}

access_t auth_session(const char *s)
{
    uint8_t h[32];
    access_t r = A_NONE;
    sha(s, h);
    LOCK();
    for (int i = 0; i < SESSIONS; i++) {
        if (ses[i].level != A_NONE && ses[i].until >= secs() && same(h, ses[i].hash, 32)) {
            r = ses[i].level;
        }
    }
    UNLOCK();
    return r;
}

void auth_logout(const char *s)
{
    uint8_t h[32];
    sha(s, h);
    LOCK();
    for (int i = 0; i < SESSIONS; i++) {
        if (same(h, ses[i].hash, 32)) {
            memset(&ses[i], 0, sizeof ses[i]);
        }
    }
    UNLOCK();
}

bool auth_set_password(const char *text, char session[33])
{
    char c[2 * PAIRS + 1];
    size_t n = strlen(text);
    if (n < 8 || n > 64 || as_code(text, c)) {          /* not something shaped like a code */
        return false;
    }
    LOCK();
    esp_fill_random(pw.salt, sizeof pw.salt);
    stretch(text, pw.salt, pw.hash);
    bool ok = store("pw", &pw, sizeof pw);
    if (ok) {
        have_pw = true;
        end_code();
        memset(ses, 0, sizeof ses);
        open_session(A_FULL, session);
    }
    UNLOCK();
    return ok;
}

bool auth_key(const char *key)
{
    uint8_t h[32];
    bool ok = false;
    sha(key, h);
    LOCK();
    for (int i = 0; i < KEYS; i++) {
        ok |= keys[i].name[0] && same(h, keys[i].hash, 32);
    }
    UNLOCK();
    return ok;
}

bool auth_key_hooks(const char *key)
{
    uint8_t h[32];
    bool ok = false;
    sha(key, h);
    LOCK();
    for (int i = 0; i < KEYS; i++) {
        ok |= may_hook(i) && same(h, keys[i].hash, 32);
    }
    UNLOCK();
    return ok;
}

/* Call with the lock held. */
static bool allow(int i, bool hooks)
{
    memset(may[i], 0, sizeof may[i]);
    if (hooks) {
        memcpy(may[i], keys[i].hash, sizeof may[i]);
    }
    bool ok = store("keys_may", may, sizeof may);
    if (!ok) {
        memset(may[i], 0, sizeof may[i]);       /* not saved: rather too little than too much */
    }
    return ok;
}

bool auth_key_allow(const char *name, bool hooks)
{
    bool ok = false;
    LOCK();
    for (int i = 0; i < KEYS; i++) {
        if (*name && !strcmp(keys[i].name, name)) {
            ok = allow(i, hooks);
        }
    }
    UNLOCK();
    return ok;
}

bool auth_key_add(const char *name, bool hooks, char key[33])
{
    int at = -1;
    size_t n = strlen(name);
    if (!n || n > 16 || strspn(name, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_") != n) {
        return false;
    }
    LOCK();
    for (int i = KEYS - 1; i >= 0; i--) {
        if (!strcmp(keys[i].name, name)) {
            UNLOCK();
            return false;
        }
        at = keys[i].name[0] ? at : i;
    }
    bool ok = at >= 0;
    if (ok) {
        random_text(key);
        strcpy(keys[at].name, name);
        sha(key, keys[at].hash);
        ok = store("keys", keys, sizeof keys);
        if (ok && hooks && !allow(at, true)) {
            ok = false;
        }
        if (!ok) {
            memset(&keys[at], 0, sizeof keys[at]);
            store("keys", keys, sizeof keys);
        }
    }
    UNLOCK();
    return ok;
}

bool auth_key_remove(const char *name)
{
    bool ok = false;
    LOCK();
    for (int i = 0; i < KEYS; i++) {
        if (*name && !strcmp(keys[i].name, name)) {
            memset(&keys[i], 0, sizeof keys[i]);        /* stops working now, saved or not */
            ok = store("keys", keys, sizeof keys);
        }
    }
    UNLOCK();
    return ok;
}

int auth_key_names(char names[KEYS][17], bool hooks[KEYS])
{
    int n = 0;
    LOCK();
    for (int i = 0; i < KEYS; i++) {
        if (keys[i].name[0]) {
            hooks[n] = may_hook(i);
            strcpy(names[n++], keys[i].name);
        }
    }
    UNLOCK();
    return n;
}

void auth_init(void)
{
    nvs_handle_t h;
    size_t n = sizeof pw, k = sizeof keys, m = sizeof may;
    mu = xSemaphoreCreateMutex();
    if (nvs_open("oasis", NVS_READONLY, &h) == ESP_OK) {
        have_pw = nvs_get_blob(h, "pw", &pw, &n) == ESP_OK && n == sizeof pw;
        if (nvs_get_blob(h, "keys", keys, &k) != ESP_OK || k != sizeof keys) {
            memset(keys, 0, sizeof keys);
        }
        if (nvs_get_blob(h, "keys_may", may, &m) != ESP_OK || m != sizeof may) {
            memset(may, 0, sizeof may);
        }
        nvs_close(h);
    }
    if (!have_pw) {
        auth_show_code();
    }
    esp_timer_handle_t t;
    const esp_timer_create_args_t a = { .callback = tidy_now, .name = "auth" };
    ESP_ERROR_CHECK(esp_timer_create(&a, &t));
    ESP_ERROR_CHECK(esp_timer_start_periodic(t, 5000000));
}
