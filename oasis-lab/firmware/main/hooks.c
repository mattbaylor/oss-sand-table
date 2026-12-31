/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* Webhooks: tell the owner's other programs what the table does. Signed as standardwebhooks.com describes, so ready-made
 * libraries can check them. All of it runs in a task of its own; hooks_say only drops a note in a short queue. */
#include "oasis.h"
#include <ctype.h>
#include <stdio.h>
#include <string.h>
#include <time.h>
#include "esp_crt_bundle.h"
#include "esp_log.h"
#include "esp_random.h"
#include "esp_timer.h"
#include "esp_tls.h"
#include "mbedtls/base64.h"
#include "mbedtls/md.h"
#include "nvs.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

#define SECRET 24
#define WAIT_MS 5000                    /* to connect; then again for the answer */
#define KEPT 8
static const char *TAG = "hooks";
static const int again_s[] = { 10, 50 };        /* after the first and second try; then it is dropped */

typedef struct { char name[17], url[HOOK_URL]; uint8_t secret[SECRET]; } saved_t;
static saved_t hooks[HOOKS];            /* no name: free */
static struct { char text[48]; int64_t at; } last[HOOKS];
static SemaphoreHandle_t mu;
static QueueHandle_t q;
#define LOCK() xSemaphoreTake(mu, portMAX_DELAY)
#define UNLOCK() xSemaphoreGive(mu)

typedef struct { char type[20], file[40], reason[64], only[17]; double point; int64_t time; } note_t;
typedef struct {
    bool used;
    char id[32], body[360];
    struct { char name[17]; int tries; int64_t due; } to[HOOKS];       /* no name: nothing left to do */
} message_t;
static message_t kept[KEPT];

static int64_t clock_now(void) { time_t t = time(NULL); return t > 1767225600 ? t : 0; }        /* 0: not set yet */

static void say(const char *type, const char *file, double point, const char *reason, const char *only)
{
    note_t n = { .point = point, .time = clock_now() };
    strlcpy(n.type, type, sizeof n.type);
    strlcpy(n.file, file, sizeof n.file);
    strlcpy(n.reason, reason ? reason : "", sizeof n.reason);
    strlcpy(n.only, only, sizeof n.only);
    xQueueSend(q, &n, 0);               /* full: dropped, never waited for */
}

void hooks_say(const char *type, const char *file, double point, const char *reason) { say(type, file, point, reason, ""); }

static bool url_ok(const char *u)
{
    const char *h = !strncmp(u, "http://", 7) ? u + 7 : !strncmp(u, "https://", 8) ? u + 8 : NULL;
    size_t n = strlen(u);
    if (!h || n >= HOOK_URL || !isalnum((unsigned char)*h)) {
        return false;
    }
    for (; *u; u++) {
        if (*u <= ' ' || *u > '~' || strchr("\"\\<>@#", *u)) {
            return false;
        }
    }
    h += strcspn(h, ":/?");
    if (*h == ':') {
        size_t d = strspn(++h, "0123456789");
        if (!d || d > 5 || atoi(h) < 1 || atoi(h) > 65535 || (h[d] && !strchr("/?", h[d]))) {
            return false;
        }
    }
    return true;
}

static bool save(void)
{
    nvs_handle_t h;
    if (nvs_open("oasis", NVS_READWRITE, &h) != ESP_OK) {
        return false;
    }
    bool good = nvs_set_blob(h, "hooks", hooks, sizeof hooks) == ESP_OK && nvs_commit(h) == ESP_OK;
    nvs_close(h);
    return good;
}

static int find(const char *name)
{
    for (int i = 0; i < HOOKS; i++) {
        if (!strcmp(hooks[i].name, name)) {
            return i;
        }
    }
    return -1;
}

bool hooks_add(const char *name, const char *url, char secret[HOOK_SECRET])
{
    size_t n = strlen(name), out;
    if (!n || n > 16 || strspn(name, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-") != n || !url_ok(url)) {
        return false;
    }
    LOCK();
    int i = find(name) < 0 ? find("") : -1;
    bool good = false;
    if (i >= 0) {
        saved_t s = { 0 };
        strcpy(s.name, name);
        strcpy(s.url, url);
        esp_fill_random(s.secret, SECRET);
        hooks[i] = s;
        last[i].text[0] = 0;
        strcpy(secret, "whsec_");
        mbedtls_base64_encode((unsigned char *)secret + 6, HOOK_SECRET - 6, &out, s.secret, SECRET);
        good = save();
        if (!good) {
            hooks[i] = (saved_t){ 0 };
        }
    }
    UNLOCK();
    return good;
}

bool hooks_change(const char *name, const char *url)
{
    if (!*name || !url_ok(url)) {
        return false;
    }
    LOCK();
    int i = find(name);
    bool good = false;
    if (i >= 0) {
        saved_t was = hooks[i];
        memset(hooks[i].url, 0, sizeof hooks[i].url);
        strcpy(hooks[i].url, url);
        good = save();
        if (good) {
            last[i].text[0] = 0;
        } else {
            hooks[i] = was;
        }
        memset(was.secret, 0, sizeof was.secret);
    }
    UNLOCK();
    return good;
}

bool hooks_remove(const char *name)
{
    LOCK();
    int i = *name ? find(name) : -1;
    if (i >= 0) {
        hooks[i] = (saved_t){ 0 };
        save();
    }
    UNLOCK();
    return i >= 0;
}

bool hooks_test(const char *name)
{
    LOCK();
    bool any = *name && find(name) >= 0;
    UNLOCK();
    if (any) {
        say("table.test", "", 0, "", name);
    }
    return any;
}

bool hooks_get(int i, hook_t *out)
{
    LOCK();
    strcpy(out->name, hooks[i].name);
    strcpy(out->url, hooks[i].url);
    strcpy(out->last, last[i].text);
    out->ago = (esp_timer_get_time() - last[i].at) / 1000000;
    UNLOCK();
    return out->name[0];
}

/* Post it. What came of it goes into result; true when the other side answered 2xx. */
static bool post(const saved_t *h, const message_t *m, char *result, size_t size)
{
    bool tls = h->url[4] == 's', good = false;
    const char *host = h->url + (tls ? 8 : 7), *path = host + strcspn(host, "/?");
    size_t hn = strcspn(host, ":/?"), n = strlen(m->body), got = 0, b64;
    int port = host[hn] == ':' ? atoi(host + hn + 1) : tls ? 443 : 80;
    char stamp[24], req[1100], answer[16] = "";
    unsigned char mac[32], sig[48];
    snprintf(stamp, sizeof stamp, "%lld", (long long)clock_now());
    mbedtls_md_context_t md;
    mbedtls_md_init(&md);
    bool made = !mbedtls_md_setup(&md, mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), 1) && !mbedtls_md_hmac_starts(&md, h->secret, SECRET);
    const char *part[] = { m->id, ".", stamp, ".", m->body };
    for (int i = 0; i < 5 && made; i++) {
        made = !mbedtls_md_hmac_update(&md, (const unsigned char *)part[i], strlen(part[i]));
    }
    made = made && !mbedtls_md_hmac_finish(&md, mac) && !mbedtls_base64_encode(sig, sizeof sig, &b64, mac, sizeof mac);
    mbedtls_md_free(&md);
    int len = snprintf(req, sizeof req, "POST %s%s HTTP/1.1\r\nHost: %.*s\r\nUser-Agent: sandtable\r\nContent-Type: application/json\r\n"
                       "Content-Length: %u\r\nwebhook-id: %s\r\nwebhook-timestamp: %s\r\nwebhook-signature: v1,%s\r\nConnection: close\r\n\r\n%s",
                       *path == '/' ? "" : "/", path, (int)(path - host), host, (unsigned)n, m->id, stamp, sig, m->body);
    esp_tls_cfg_t c = { .timeout_ms = WAIT_MS, .is_plain_tcp = !tls, .crt_bundle_attach = tls ? esp_crt_bundle_attach : NULL };
    esp_tls_t *t = made && len < (int)sizeof req ? esp_tls_init() : NULL;
    if (!t) {
        strlcpy(result, "no memory", size);
        return false;
    }
    if (esp_tls_conn_new_sync(host, hn, port, &c, t) != 1) {
        strlcpy(result, tls ? "could not connect, or its certificate isn't trusted" : "could not connect", size);
    } else {
        int64_t until = esp_timer_get_time() + WAIT_MS * 1000LL;
        for (int sent = 0, k; sent < len && esp_timer_get_time() < until; sent += k) {
            k = esp_tls_conn_write(t, req + sent, len - sent);
            if (k == ESP_TLS_ERR_SSL_WANT_READ || k == ESP_TLS_ERR_SSL_WANT_WRITE) {
                k = 0;
            } else if (k <= 0) {
                break;
            }
        }
        while (got < 12 && esp_timer_get_time() < until) {      /* HTTP/1.1 200 */
            int k = esp_tls_conn_read(t, answer + got, 12 - got);
            if (k > 0) {
                got += k;
            } else if (k != ESP_TLS_ERR_SSL_WANT_READ && k != ESP_TLS_ERR_SSL_WANT_WRITE) {
                break;
            }
        }
        if (got < 12 || strncmp(answer, "HTTP/1.", 7)) {
            strlcpy(result, "no answer", size);
        } else {
            good = answer[9] == '2';
            snprintf(result, size, good ? "delivered" : "answered %.3s", answer + 9);
        }
    }
    esp_tls_conn_destroy(t);
    return good;
}

/* What the other side reads. Names of files and hooks hold no characters that JSON would need escaped, and reasons are our own. */
static void compose(const note_t *n)
{
    message_t *m = NULL;
    for (int i = 0; i < KEPT && !m; i++) {
        m = kept[i].used ? NULL : &kept[i];
    }
    if (!m) {
        return;                         /* eight are still being retried: drop this one */
    }
    static uint32_t boot, count;
    boot = boot ? boot : esp_random();
    char when[32] = "null", data[200] = "";
    if (n->time) {
        struct tm tm;
        time_t t = n->time;
        strftime(when, sizeof when, "\"%Y-%m-%dT%H:%M:%SZ\"", gmtime_r(&t, &tm));
    }
    int k = n->file[0] ? snprintf(data, sizeof data, "\"file\":\"%s\",\"point\":%.3f", n->file, n->point) : 0;
    if (n->reason[0]) {
        snprintf(data + k, sizeof data - k, "%s\"reason\":\"%s\"", k ? "," : "", n->reason);
    }
    memset(m, 0, sizeof *m);
    snprintf(m->id, sizeof m->id, "msg_%08lx%lu", (unsigned long)boot, (unsigned long)++count);
    snprintf(m->body, sizeof m->body, "{\"type\":\"%s\",\"timestamp\":%s,\"data\":{%s}}", n->type, when, data);
    LOCK();
    for (int i = 0; i < HOOKS; i++) {
        if (hooks[i].name[0] && (!n->only[0] || !strcmp(n->only, hooks[i].name))) {
            strcpy(m->to[i].name, hooks[i].name);
            m->used = true;
        }
    }
    UNLOCK();
}

/* Oldest first, one try at a time. */
static void send_due(void)
{
    for (int k = 0; k < KEPT; k++) {
        message_t *m = &kept[k];
        bool left = false;
        for (int i = 0; m->used && i < HOOKS; i++) {
            if (!m->to[i].name[0]) {
                continue;
            }
            if (esp_timer_get_time() < m->to[i].due) {
                left = true;
                continue;
            }
            saved_t h;
            char result[48];
            LOCK();
            h = hooks[i];
            UNLOCK();
            if (strcmp(h.name, m->to[i].name)) {
                m->to[i].name[0] = 0;   /* removed meanwhile */
                continue;
            }
            bool good = post(&h, m, result, sizeof result);
            memset(h.secret, 0, sizeof h.secret);
            LOCK();
            if (!strcmp(hooks[i].name, h.name)) {
                strcpy(last[i].text, result);
                last[i].at = esp_timer_get_time();
            }
            UNLOCK();
            if (good || m->to[i].tries == 2) {
                if (!good) {
                    ESP_LOGI(TAG, "%s: %s, given up", h.name, result);
                }
                m->to[i].name[0] = 0;
            } else {
                m->to[i].due = esp_timer_get_time() + again_s[m->to[i].tries++] * 1000000LL;
                left = true;
            }
        }
        m->used = left;
    }
}

static void run(void *arg)
{
    vTaskDelay(pdMS_TO_TICKS(3000));    /* let the network come up before the first try */
    for (;;) {
        note_t n;
        while (xQueueReceive(q, &n, pdMS_TO_TICKS(200))) {
            compose(&n);
        }
        send_due();
    }
}

void hooks_init(void)
{
    nvs_handle_t h;
    size_t n = sizeof hooks;
    if (nvs_open("oasis", NVS_READONLY, &h) == ESP_OK) {
        if (nvs_get_blob(h, "hooks", hooks, &n) != ESP_OK || n != sizeof hooks) {
            memset(hooks, 0, sizeof hooks);
        }
        nvs_close(h);
    }
    mu = xSemaphoreCreateMutex();
    q = xQueueCreate(8, sizeof(note_t));
    hooks_say("table.started", "", 0, "");
    xTaskCreatePinnedToCore(run, "hooks", 8192, NULL, 2, NULL, 0);
}
