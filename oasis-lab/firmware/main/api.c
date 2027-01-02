/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* Web page and API, over HTTPS only. For the local network; never expose it beyond that.
 * Everything but the page and sign-in needs the owner's session or a program's key. */
#include "oasis.h"
#include "place.h"
#include <dirent.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>
#include "cJSON.h"
#include "esp_heap_caps.h"
#include "esp_http_server.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "esp_app_desc.h"
#include "esp_app_format.h"
#include "esp_ota_ops.h"
#include "esp_https_ota.h"
#include "esp_crt_bundle.h"
#include "esp_log.h"
#include "esp_netif_ip_addr.h"
#include "esp_littlefs.h"
#include "mbedtls/pem.h"

static esp_err_t fail(httpd_req_t *r, const char *status, const char *why)
{
    httpd_resp_set_status(r, status);
    char b[200];
    snprintf(b, sizeof b, "{\"error\":\"%s\"}", why);
    httpd_resp_set_type(r, "application/json");
    return httpd_resp_sendstr(r, b);
}

static esp_err_t ok(httpd_req_t *r)
{
    httpd_resp_set_type(r, "application/json");
    return httpd_resp_sendstr(r, "{\"ok\":true}");
}

const char *api_state(mstate_t s)
{
    static const char *const st[] = { "unhomed", "homing", "idle", "moving", "paused", "fault" };
    return st[s];
}

/* Why the table last started, so that nobody has to guess after an arm was found unhomed. */
const char *why_started(void)
{
    switch (esp_reset_reason()) {
    case ESP_RST_POWERON: return "power on";        /* also when a program on the USB port resets the chip */
    case ESP_RST_BROWNOUT: return "power too low";
    case ESP_RST_SW: return "restarted by itself";
    case ESP_RST_PANIC: return "crash";
    case ESP_RST_INT_WDT: case ESP_RST_TASK_WDT: case ESP_RST_WDT: return "hung";
    case ESP_RST_USB: return "usb";
    default: return "other";
    }
}

/* Which update file fits this program, and where the table gets it when its owner presses Install. */
#define RELEASES "https://github.com/mattbaylor/oss-sand-table/releases/download"
#define UPDATE_FILE "table-update.bin"
#if CONFIG_ETH_USE_OPENETH
#define BUILT_FOR "emulator"
#ifndef OASIS_RELEASES
#undef RELEASES
#define RELEASES "http://10.0.2.100"            /* harness/qemu/install_test.py */
#endif
#elif defined(OASIS_MATTER)
#define BUILT_FOR "matter"
#undef UPDATE_FILE
#define UPDATE_FILE "table-matter-update.bin"
#else
#define BUILT_FOR "table"
#endif

static volatile bool updating;          /* new firmware is going on: nothing may move the arm until that is over */
static const char UPDATING[] = "the table is being updated";

void api_status(char *b, size_t size)
{
    mstatus_t m = motion_status();
    led_t l = led_get();
    pstatus_t p = player_status();
    list_state_t q = lists_now();
    snprintf(b, size, "{\"state\":\"%s\",\"fault\":\"%s\",\"playing\":\"%s\",\"progress\":%.4f,\"point\":%.3f,\"resting\":%s,\"note\":\"%s\","
             "\"theta\":%.4f,\"rho\":%.4f,\"speed\":%.1f,\"reach\":%.1f,\"led\":{\"mode\":\"%s\",\"dir\":%.1f,\"width\":%.1f,"
             "\"falloff\":%.2f,\"bright\":%.2f,\"color\":\"#%02x%02x%02x\",\"dim\":%.2f,\"on\":%s},"
             "\"locked\":%s,\"version\":\"%s\",\"build\":\"" BUILT_FOR "\",\"started\":\"%s\",\"up\":%lld,\"list\":{\"name\":\"%s\",\"doing\":\"%s\",\"at\":%d,\"count\":%d,\"next\":\"%s\",\"wait_s\":%d},\"time\":%lld,\"heap_low\":%u,\"heap\":%u}", api_state(m.state), m.fault ? m.fault : "",
             p.name, p.progress, p.place, m.resting ? "true" : "false", p.note, m.theta, m.rho, m.speed, kin_reach * 100, led_from_pattern() ? "pattern" : led_mode_name(l.mode),
             l.dir, l.width, l.falloff, l.bright, l.r, l.g, l.b, led_dimmer(), led_lit() ? "true" : "false",
             motion_bench().unlocked ? "false" : "true", esp_app_get_description()->version, why_started(), esp_timer_get_time() / 1000000, q.name, q.doing, q.at, q.count, q.next, q.wait_s,
             time(NULL) > 1767225600 ? (long long)time(NULL) : 0,         /* 0 until the clock is set */
             (unsigned)heap_caps_get_minimum_free_size(MALLOC_CAP_INTERNAL), (unsigned)esp_get_free_heap_size());
}

static esp_err_t get_status(httpd_req_t *r)
{
    char b[STATUS_MAX];
    api_status(b, sizeof b);
    httpd_resp_set_type(r, "application/json");
    return httpd_resp_sendstr(r, b);
}

/* Web pages elsewhere must not reach the table through a visitor's browser. Browsers name the
 * page's own site in Origin, and a site that points its name at the table shows up in Host. */
static bool from_here(httpd_req_t *r)
{
    char host[80] = "", org[96];
    if (httpd_req_get_hdr_value_str(r, "Host", host, sizeof host) != ESP_OK) {
        return false;
    }
    char name[80];
    strlcpy(name, host, sizeof name);
    name[strcspn(name, ":")] = 0;
    size_t n = strlen(name);
    bool plain = n && strspn(name, "0123456789.") == n;
    if (!plain && strcasecmp(name, "localhost") && strcasecmp(name, "sandtable") && strcasecmp(name, "sandtable.local")) {
        return false;
    }
    if (!httpd_req_get_hdr_value_len(r, "Origin")) {
        return true;                            /* not a browser, or the page's own read */
    }
    return httpd_req_get_hdr_value_str(r, "Origin", org, sizeof org) == ESP_OK && !strncmp(org, "https://", 8) &&
           !strcasecmp(org + 8, host);
}

typedef enum { ANYONE, SESSION, OWNER, OWNER_OR_KEY } who_t;
typedef struct { esp_err_t (*run)(httpd_req_t *); who_t who; } route_t;

static access_t access_of(httpd_req_t *r)
{
    char s[33];
    size_t n = sizeof s;
    return httpd_req_get_cookie_val(r, "s", s, &n) == ESP_OK ? auth_session(s) : A_NONE;
}

/* What follows "Bearer ", or NULL. */
static const char *bearer(httpd_req_t *r, char *b, size_t n)
{
    return httpd_req_get_hdr_value_str(r, "Authorization", b, n) == ESP_OK && !strncmp(b, "Bearer ", 7) ? b + 7 : NULL;
}

bool api_may_hook(httpd_req_t *r)
{
    char b[48];
    const char *k = access_of(r) == A_FULL ? NULL : bearer(r, b, sizeof b);
    return k ? auth_key_hooks(k) : access_of(r) == A_FULL;
}

static esp_err_t allowed(httpd_req_t *r)
{
    const route_t *g = r->user_ctx;
    char b[48];
    httpd_resp_set_hdr(r, "Cache-Control", "no-store");
    httpd_resp_set_hdr(r, "X-Content-Type-Options", "nosniff");
    if (!from_here(r)) {
        return fail(r, "403 Forbidden", "wrong site");
    }
    if (g->who == ANYONE) {
        return g->run(r);
    }
    access_t a = access_of(r);
    if (a == A_FULL || (a == A_MUST_SET && g->who == SESSION)) {
        return g->run(r);
    }
    if (a == A_MUST_SET) {
        return fail(r, "403 Forbidden", "choose a password first");
    }
    const char *k = bearer(r, b, sizeof b);
    if (k && auth_key(k)) {
        return g->who == OWNER_OR_KEY ? g->run(r) : fail(r, "403 Forbidden", "a program's key cannot do this");
    }
    return fail(r, "401 Unauthorized", "sign in first");
}

static esp_err_t live(httpd_req_t *r)
{
    char q[48], v[8], cred[48];
    size_t n = sizeof cred;
    int hz = 20;
    if (httpd_req_get_url_query_str(r, q, sizeof q) == ESP_OK && httpd_query_key_value(q, "hz", v, sizeof v) == ESP_OK) {
        hz = atoi(v);
        if (hz < 1 || hz > 30) return fail(r, "400 Bad Request", "hz must be 1 to 30");
    }
    bool key = access_of(r) != A_FULL;      /* allowed() has checked one or the other */
    if (key ? httpd_req_get_hdr_value_str(r, "Authorization", cred, sizeof cred) : httpd_req_get_cookie_val(r, "s", cred, &n)) {
        return fail(r, "401 Unauthorized", "sign in first");
    }
    const char *why = live_start(r, key ? cred + 7 : cred, key, hz);
    return why ? fail(r, "503 Service Unavailable", why) : ESP_OK;
}

static esp_err_t guarded(httpd_req_t *r)
{
    web_answering(httpd_req_to_sockfd(r), strncmp(r->uri, "/wifi/scan", 10) ? 0 : 15000);
    esp_err_t e = allowed(r);
    web_answered();
    return e;
}

static esp_err_t send_json(httpd_req_t *r, cJSON *j)
{
    char *s = cJSON_PrintUnformatted(j);
    cJSON_Delete(j);
    if (!s) return fail(r, "500 Internal Server Error", "out of memory");
    httpd_resp_set_type(r, "application/json");
    esp_err_t e = httpd_resp_sendstr(r, s);
    free(s);
    return e;
}

/* cJSON goes one call deeper for each bracket, and 400 of them, which anyone could send to /login, are enough to run out of stack. */
cJSON *api_parse(const char *s)
{
    int depth = 0;
    bool quoted = false;
    for (const char *c = s; *c; c++) {
        if (quoted) {
            if (*c == '\\' && c[1]) c++;
            else quoted = *c != '"';
        } else if (*c == '"') {
            quoted = true;
        } else if (*c == '[' || *c == '{') {
            if (++depth > 12) return NULL;
        } else if (*c == ']' || *c == '}') {
            depth--;
        }
    }
    return cJSON_Parse(s);
}

static cJSON *body(httpd_req_t *r)
{
    char b[LIST_BODY];
    size_t got = 0;
    if (r->content_len >= sizeof b) {
        return NULL;
    }
    web_answering(httpd_req_to_sockfd(r), 2000);        /* plenty for so little */
    while (got < r->content_len) {
        int n = httpd_req_recv(r, b + got, r->content_len - got);
        if (n <= 0) {
            return NULL;
        }
        got += n;
    }
    web_answering(httpd_req_to_sockfd(r), 0);
    b[got] = 0;
    cJSON *j = api_parse(b);
    memset(b, 0, sizeof b);
    return j;
}

static const char *text(cJSON *j, const char *key)
{
    const char *s = cJSON_GetStringValue(cJSON_GetObjectItem(j, key));
    return s ? s : "";
}

static esp_err_t get_root(httpd_req_t *r)
{
    extern const char page[] asm("_binary_app_html_gz_start"), end[] asm("_binary_app_html_gz_end");      /* page/, built and packed */
    httpd_resp_set_hdr(r, "Content-Encoding", "gzip");
    httpd_resp_set_hdr(r, "Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; "
                       "img-src data: blob:; connect-src 'self' https://api.github.com/repos/mattbaylor/oss-sand-table/releases/latest; "     /* only to look for a newer version: page/src/updates.ts */
                       "form-action 'none'; base-uri 'none'; frame-ancestors 'none'");
    return httpd_resp_send(r, page, end - page);
}

/* The certificate, for programs that check it. Every visitor is shown it anyway. */
static esp_err_t get_cert(httpd_req_t *r)
{
    const uint8_t *der, *key;
    size_t n, key_n, out;
    unsigned char pem[2048];
    if (!cert_get(&der, &n, &key, &key_n) || mbedtls_pem_write_buffer("-----BEGIN CERTIFICATE-----\n", "-----END CERTIFICATE-----\n", der, n, pem, sizeof pem, &out)) {
        return fail(r, "500 Internal Server Error", "no certificate");
    }
    httpd_resp_set_type(r, "application/x-pem-file");
    httpd_resp_set_hdr(r, "Content-Disposition", "attachment; filename=\"sandtable.pem\"");
    return httpd_resp_sendstr(r, (char *)pem);
}

static esp_err_t get_session(httpd_req_t *r)
{
    static const char *const names[] = { "none", "must_set", "full" };
    cJSON *j = cJSON_CreateObject();
    cJSON_AddStringToObject(j, "access", names[access_of(r)]);
    cJSON_AddBoolToObject(j, "code", auth_code_showing());
    cJSON_AddBoolToObject(j, "has_password", auth_has_password());
    return send_json(r, j);
}

static esp_err_t signed_in(httpd_req_t *r, const char *session)
{
    char c[110];
    snprintf(c, sizeof c, "s=%s; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Strict", session);
    httpd_resp_set_hdr(r, "Set-Cookie", c);
    return ok(r);
}

static login_t try_login(cJSON *j, const char *key, char session[33])
{
    const char *p = text(j, key);
    return strlen(p) > 64 ? L_WRONG : auth_login(p, session);
}

static esp_err_t no_login(httpd_req_t *r, login_t l)
{
    ESP_LOGW("api", "a sign-in was refused: %s", l == L_WAIT ? "too many wrong tries" : "wrong password or code");
    return l == L_WAIT ? fail(r, "429 Too Many Requests", "too many wrong tries: wait a minute")
                       : fail(r, "403 Forbidden", "wrong password or code");
}

static esp_err_t post_login(httpd_req_t *r)
{
    char s[33];
    cJSON *j = body(r);
    login_t l = try_login(j, "password", s);
    cJSON_Delete(j);
    return l == L_OK ? signed_in(r, s) : no_login(r, l);
}

/* A change of password needs the old one, unless the owner just signed in with a code. */
static esp_err_t post_password(httpd_req_t *r)
{
    char s[33];
    cJSON *j = body(r);
    login_t l = access_of(r) == A_MUST_SET ? L_OK : try_login(j, "old", s);
    bool set = l == L_OK && auth_set_password(text(j, "password"), s);
    cJSON_Delete(j);
    return l != L_OK ? no_login(r, l) : set ? signed_in(r, s)
         : fail(r, "400 Bad Request", "need 8 to 64 characters, and not like a ring code");
}

static esp_err_t post_logout(httpd_req_t *r)
{
    char s[33];
    size_t n = sizeof s;
    if (httpd_req_get_cookie_val(r, "s", s, &n) == ESP_OK) {
        auth_logout(s);
    }
    httpd_resp_set_hdr(r, "Set-Cookie", "s=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict");
    return ok(r);
}

static esp_err_t keys(httpd_req_t *r)
{
    char names[KEYS][17], key[33], fp[65];
    bool may[KEYS];
    if (r->method == HTTP_GET) {        /* the names, and which of them may change the webhooks */
        cJSON *j = cJSON_CreateObject(), *a = cJSON_AddArrayToObject(j, "keys"), *m = cJSON_AddArrayToObject(j, "webhooks");
        for (int i = 0, n = auth_key_names(names, may); i < n; i++) {
            cJSON_AddItemToArray(a, cJSON_CreateString(names[i]));
            if (may[i]) {
                cJSON_AddItemToArray(m, cJSON_CreateString(names[i]));
            }
        }
        return send_json(r, j);
    }
    bool add = !strcmp(r->uri, "/keys/add"), allow = !strcmp(r->uri, "/keys/allow");
    if (!add && !allow && strcmp(r->uri, "/keys/remove")) {
        return fail(r, "404 Not Found", "unknown command");
    }
    cJSON *j = body(r);
    const char *name = text(j, "name");
    const cJSON *hooks = cJSON_GetObjectItem(j, "webhooks");
    bool good = add ? auth_key_add(name, cJSON_IsTrue(hooks), key) : allow ? cJSON_IsBool(hooks) && auth_key_allow(name, cJSON_IsTrue(hooks)) : auth_key_remove(name);
    cJSON_Delete(j);
    if (!good) {
        return fail(r, "400 Bad Request", add ? "need a new name of letters, digits, _ or -, 16 at most, and 6 keys at most" : "no such key");
    }
    if (!add) {
        return ok(r);
    }
    cert_fingerprint(fp);
    j = cJSON_CreateObject();
    cJSON_AddStringToObject(j, "key", key);
    cJSON_AddStringToObject(j, "fingerprint", fp);
    return send_json(r, j);
}

cJSON *api_hooks(void)
{
    cJSON *a = cJSON_CreateArray();
    for (int i = 0; i < HOOKS; i++) {
        hook_t h;
        if (hooks_get(i, &h)) {
            cJSON *o = cJSON_CreateObject();
            cJSON_AddStringToObject(o, "name", h.name);
            cJSON_AddStringToObject(o, "url", h.url);
            cJSON_AddStringToObject(o, "last", h.last);
            cJSON_AddNumberToObject(o, "seconds_ago", h.last[0] ? h.ago : 0);
            cJSON_AddItemToArray(a, o);
        }
    }
    return a;
}

static esp_err_t webhooks(httpd_req_t *r)
{
    char secret[HOOK_SECRET];
    if (r->method == HTTP_GET) {
        cJSON *j = cJSON_CreateObject();
        cJSON_AddItemToObject(j, "hooks", api_hooks());
        return send_json(r, j);
    }
    const char *what = r->uri + strlen("/hooks/");
    bool add = !strcmp(what, "add"), test = !strcmp(what, "test");
    if (!add && !test && strcmp(what, "remove")) {
        return fail(r, "404 Not Found", "unknown command");
    }
    cJSON *j = body(r);
    const char *name = text(j, "name");
    bool good = add ? hooks_add(name, text(j, "url"), secret) : test ? hooks_test(name) : hooks_remove(name);
    cJSON_Delete(j);
    if (!good) {
        return fail(r, "400 Bad Request", add ? "need a new name of letters, digits, _ or -, 16 at most, an http:// or https:// address, and 4 at most" : "no such name");
    }
    if (!add) {
        return ok(r);
    }
    j = cJSON_CreateObject();
    cJSON_AddStringToObject(j, "secret", secret);
    memset(secret, 0, sizeof secret);
    return send_json(r, j);
}

/* A new version goes into the slot that isn't running. If it doesn't stay up for half a minute, the table goes back to this one. */
static void restart(void *arg) { esp_restart(); }

static void restart_soon(void)
{
    esp_timer_handle_t t;
    const esp_timer_create_args_t a = { .callback = restart, .name = "restart" };
    if (esp_timer_create(&a, &t) == ESP_OK) {
        esp_timer_start_once(t, 1500000);
    }
}

static bool still(void)
{
    mstate_t s = motion_status().state;
    return !player_status().on && !lists_on() && !motion_bench().busy && motion_drained() && s != M_HOMING && s != M_MOVING && s != M_PAUSED;
}

/* From here on nothing starts that moves the arm. False when something does already. After a drawing the arm counts as moving for a moment more. */
static bool keep_still(void)
{
    updating = true;
    vTaskDelay(pdMS_TO_TICKS(200));     /* a command that was let in just before shows by now */
    for (int i = 0; i < 20 && !still() && !player_status().on && !lists_on() && !motion_bench().busy; i++) {
        vTaskDelay(pdMS_TO_TICKS(100));
    }
    return updating = still();
}

static esp_err_t update(httpd_req_t *r)
{
    const esp_partition_t *to = esp_ota_get_next_update_partition(NULL);
    esp_ota_handle_t h;
    static char b[1024];                /* only the one worker comes here */
    int64_t began = esp_timer_get_time();
    size_t left = r->content_len;
    if (!to || !left || left > to->size) {
        fail(r, "413 Payload Too Large", "empty or too big");
        return ESP_FAIL;
    }
    if (!keep_still()) {
        fail(r, "409 Conflict", "stop the drawing first");
        return ESP_FAIL;
    }
    if (esp_ota_begin(to, OTA_WITH_SEQUENTIAL_WRITES, &h) != ESP_OK) {
        updating = false;
        fail(r, "409 Conflict", "wait half a minute after a restart, then try again");
        return ESP_FAIL;
    }
    const char *why = "it didn't arrive whole";
    bool first = true;
    for (int idle = 0; left;) {
        size_t have = 0, want = left < sizeof b ? left : sizeof b;
        while (have < want) {
            int n = httpd_req_recv(r, b + have, want - have);
            if (n == HTTPD_SOCK_ERR_TIMEOUT && ++idle < 3) continue;
            if (n <= 0 || web_too_slow(began, r->content_len - left)) break;
            idle = 0;
            have += n;
        }
        if (have < want) break;
        if (first) {
            const esp_app_desc_t *d = (void *)(b + sizeof(esp_image_header_t) + sizeof(esp_image_segment_header_t));
            if (want < sizeof b || (uint8_t)b[0] != ESP_IMAGE_HEADER_MAGIC || d->magic_word != ESP_APP_DESC_MAGIC_WORD || strncmp(d->project_name, "oasis", sizeof d->project_name)) {
                why = "that isn't a program for this table";
                break;
            }
            first = false;
        }
        if (esp_ota_write(h, b, want) != ESP_OK) {
            why = "it could not be written";
            break;
        }
        left -= want;
    }
    if (left) {
        esp_ota_abort(h);
        updating = false;
        fail(r, "400 Bad Request", why);
        return ESP_FAIL;
    }
    if (esp_ota_end(h) != ESP_OK || esp_ota_set_boot_partition(to) != ESP_OK) {
        updating = false;
        return fail(r, "400 Bad Request", "it is damaged");
    }
    restart_soon();
    return ok(r);
}

static bool query(httpd_req_t *r, const char *key, char *out, size_t n);

/* A release's number, such as 1.1 or 1.0.2, and nothing else: it becomes part of an address. */
static bool release_ok(const char *v)
{
    int dots = 0;
    for (const char *p = v; *p; p++) {
        if (*p == '.' ? p == v || p[-1] == '.' || !p[1] || ++dots > 2 : *p < '0' || *p > '9') {
            return false;
        }
    }
    return dots > 0;
}

/* Why it can't be had. NULL when it is in its slot and the next start runs it. Says how far it is, a line of JSON now and then. */
static const char *fetch(httpd_req_t *r, const char *version)
{
    char url[160], line[48];
    snprintf(url, sizeof url, RELEASES "/v%s/" UPDATE_FILE, version);
    const esp_http_client_config_t web = { .url = url, .timeout_ms = 10000, .buffer_size = 4096, .buffer_size_tx = 2048, .user_agent = "sandtable",      /* GitHub sends us on to a very long address */
                                           .crt_bundle_attach = esp_crt_bundle_attach, .keep_alive_enable = true };
    const esp_https_ota_config_t c = { .http_config = &web };
    esp_https_ota_handle_t h = NULL;
    esp_app_desc_t d;
    int64_t began = esp_timer_get_time(), told = 0, moved = began;
    if (esp_https_ota_begin(&c, &h) != ESP_OK) {
        return "it couldn't get the file from GitHub";
    }
    const char *why = NULL;
    int size = esp_https_ota_get_image_size(h);
    if (esp_https_ota_get_img_desc(h, &d) != ESP_OK || strncmp(d.project_name, "oasis", sizeof d.project_name)) {
        why = "that isn't a program for this table";
    } else if (strncmp(d.version, version, sizeof d.version)) {
        why = "the file is of another version";
    }
    int had = 0;
    for (esp_err_t e = ESP_ERR_HTTPS_OTA_IN_PROGRESS; !why && e == ESP_ERR_HTTPS_OTA_IN_PROGRESS;) {
        e = esp_https_ota_perform(h);
        int got = esp_https_ota_get_image_len_read(h);
        if (got > had) {
            had = got;
            moved = esp_timer_get_time();
        }
        if ((e != ESP_OK && e != ESP_ERR_HTTPS_OTA_IN_PROGRESS) || esp_timer_get_time() - moved > 15000000) {      /* a silent line counts as going on, over there */
            why = "it didn't arrive whole";
        } else if (web_too_slow(began, got)) {
            why = "it came too slowly";
        } else if (esp_timer_get_time() - told > 400000 || e == ESP_OK) {
            told = esp_timer_get_time();
            snprintf(line, sizeof line, "{\"got\":%d,\"of\":%d}\n", got, size);
            if (httpd_resp_send_chunk(r, line, HTTPD_RESP_USE_STRLEN) != ESP_OK) {
                why = "nobody is waiting for it any more";
            }
        }
    }
    if (!why && !esp_https_ota_is_complete_data_received(h)) {
        why = "it didn't arrive whole";
    }
    if (!why && !still()) {
        why = "the arm is moving";
    }
    if (why) {
        esp_https_ota_abort(h);
        return why;
    }
    return esp_https_ota_finish(h) == ESP_OK ? NULL : "it is damaged";       /* checks the program's own checksum */
}

/* POST /update?version=1.1: the table gets that release from GitHub by itself, because its owner asked for it. Nothing else ever starts this. */
static esp_err_t install(httpd_req_t *r)
{
    char v[16], line[120];
    esp_ota_img_states_t age;
    if (!query(r, "version", v, sizeof v) || !release_ok(v)) {
        return fail(r, "400 Bad Request", "version is required, such as 1.1");
    }
    if (esp_ota_get_state_partition(esp_ota_get_running_partition(), &age) == ESP_OK && age == ESP_OTA_IMG_PENDING_VERIFY) {
        return fail(r, "409 Conflict", "wait half a minute after a restart, then try again");
    }
    if (!keep_still()) {
        return fail(r, "409 Conflict", "stop the drawing first");
    }
    ESP_LOGI("api", "getting version %s", v);
    httpd_resp_set_type(r, "application/x-ndjson");
    const char *why = fetch(r, v);
    if (why) {
        ESP_LOGW("api", "version %s: %s", v, why);
        updating = false;
        snprintf(line, sizeof line, "{\"error\":\"%s\"}\n", why);
    } else {
        restart_soon();
    }
    return httpd_resp_send_chunk(r, why ? line : "{\"ok\":true}\n", HTTPD_RESP_USE_STRLEN) == ESP_OK && httpd_resp_send_chunk(r, NULL, 0) == ESP_OK ? ESP_OK : ESP_FAIL;
}

static esp_err_t post_update(httpd_req_t *r)
{
    return web_aside(r, install) ? ESP_OK : fail(r, "503 Service Unavailable", "a file is on its way: try again in a moment");
}

static esp_err_t put_update(httpd_req_t *r)
{
    if (web_aside(r, update)) {
        return ESP_OK;
    }
    fail(r, "503 Service Unavailable", "a file is on its way: try again in a moment");
    return ESP_FAIL;
}

/* Half a minute without a crash, and the page is up: this version may stay. */
static void settled(void *arg)
{
    esp_ota_mark_app_valid_cancel_rollback();
    ESP_LOGI("api", "running from %s", esp_ota_get_running_partition()->label);
}

static const char *const ASKS[] = { "", "light", "together", "distance", "closer", "roll", "pair", "still", "middle" };      /* as ask_t */
static const char *const ANSWERS[] = { "", "yes", "no", "yellow2", "yellow", "same", "blue", "blue2", "there", "again" };     /* as answer_t */

/* What the table wrote down, oldest first, also from before it restarted. For the owner alone: it names the WiFi network and what was drawn. */
static esp_err_t get_log(httpd_req_t *r)
{
    char piece[512];
    uint32_t at = log_begin(), end = at + 64 * 1024;
    esp_err_t e = httpd_resp_set_type(r, "text/plain; charset=utf-8");
    for (size_t n; !e && at < end && (n = log_read(&at, piece, sizeof piece));) {
        e = httpd_resp_send_chunk(r, piece, n);
    }
    return e ? e : httpd_resp_send_chunk(r, NULL, 0);
}

static esp_err_t get_bench(httpd_req_t *r)
{
    bench_t b = motion_bench();
    cJSON *j = cJSON_CreateObject();
    cJSON_AddBoolToObject(j, "unlocked", b.unlocked);
    cJSON_AddBoolToObject(j, "once", b.once);
    cJSON_AddBoolToObject(j, "ready", b.ready);
    cJSON_AddBoolToObject(j, "busy", b.busy);
    cJSON_AddBoolToObject(j, "sensor", b.sensor);
    cJSON_AddBoolToObject(j, "button", b.button);
    cJSON_AddBoolToObject(j, "known", b.known);
    cJSON_AddNumberToObject(j, "place_us", place_us);
    cJSON_AddNumberToObject(j, "place_behind", place_behind);
    cJSON_AddNumberToObject(j, "strayed", b.strayed);
    cJSON_AddNumberToObject(j, "let_go", b.let_go);      /* how far past folded the sensor let go, in steps; 0 = not homed yet */
    cJSON_AddNumberToObject(j, "fold", b.fold);
    cJSON_AddStringToObject(j, "ask", ASKS[b.ask]);
    cJSON_AddNumberToObject(j, "no", b.no);
    cJSON_AddNumberToObject(j, "step", b.step);
    cJSON_AddNumberToObject(j, "circles", b.circles);
    cJSON_AddBoolToObject(j, "quick", b.quick);
    cJSON_AddStringToObject(j, "doing", b.doing);
    cJSON_AddStringToObject(j, "result", b.result);
    cJSON *in = cJSON_AddObjectToObject(j, "inputs");
    for (int i = 0; i < 2; i++) {
        uint32_t n[3];
        float at[12][3];
        char name[8];
        snprintf(name, sizeof name, "gpio%d", motion_input(i, n, at));
        cJSON *p = cJSON_AddObjectToObject(in, name), *l;
        cJSON_AddNumberToObject(p, "high", n[0]);
        cJSON_AddNumberToObject(p, "low", n[1]);
        cJSON_AddNumberToObject(p, "changes", n[2]);
        l = cJSON_AddArrayToObject(p, "last");                          /* [shoulder, elbow, high] in motor steps */
        for (int k = 0; k < 12 && k < n[2]; k++) {
            cJSON_AddItemToArray(l, cJSON_CreateIntArray((int[]){ lroundf(at[k][0]), lroundf(at[k][1]), at[k][2] }, 3));
        }
    }
    short m[4];
    cJSON *a = motion_map(0, m) ? cJSON_AddArrayToObject(j, "map") : NULL;       /* [elbow, shoulder, on, off] in motor steps, 9999 for none */
    for (int i = 0; i < motion_map(i, m); i++) {
        cJSON *w = cJSON_CreateArray();
        for (int k = 0; k < 4; k++) cJSON_AddItemToArray(w, cJSON_CreateNumber(m[k]));
        cJSON_AddItemToArray(a, w);
    }
    return send_json(r, j);
}

static esp_err_t post_bench(httpd_req_t *r)
{
    char m[8], s[8];
    const char *c = r->uri + strlen("/bench/");
    if (updating && strcmp(c, "stop") && strcmp(c, "lock")) {
        return fail(r, "409 Conflict", UPDATING);
    }
    if (!strncmp(c, "setup?", 6)) {
        if (!query(r, "ball", s, sizeof s) || (strcmp(s, "left") && strcmp(s, "out") && strcmp(s, "near"))) {
            return fail(r, "400 Bad Request", "ball=out (at least halfway out), near (closer in) or left (as the table left it) is required");
        }
        if (!strcmp(s, "left") && !motion_known()) {
            return fail(r, "409 Conflict", "the table doesn't know where the arm is. The ball has to be at least halfway out");
        }
        if (*s == 'n' && !motion_bench().once) {
            return fail(r, "409 Conflict", "this table was never set up, so it doesn't know which way is out. The ball has to be at least halfway out");
        }
        return motion_setup(*s == 'l' ? BALL_LEFT : *s == 'n' ? BALL_NEAR : BALL_OUT) ? ok(r) : fail(r, "409 Conflict", "the arm is busy");
    }
    if (!strncmp(c, "light?", 6)) {
        char *e;
        long led = query(r, "led", m, sizeof m) ? strtol(m, &e, 10) : -1;
        return led >= 0 && e != m && !*e && motion_light(led) ? ok(r) : fail(r, "409 Conflict", "led=0 to 42, while the setup asks where the ball is");
    }
    if (!strncmp(c, "answer?", 7)) {
        int a = 0;
        if (query(r, "no", m, sizeof m) && query(r, "is", s, sizeof s)) {
            for (int i = 1; i < sizeof ANSWERS / sizeof *ANSWERS; i++) a = strcmp(s, ANSWERS[i]) ? a : i;
        }
        return a && motion_answer(atoi(m), a) ? ok(r) : fail(r, "409 Conflict", "that doesn't answer the question on the table now");
    }
    if (!strcmp(c, "scan")) {
        return motion_scan() ? ok(r) : fail(r, "409 Conflict", "only while unlocked and still");
    }
    if (!strcmp(c, "stop")) {
        motion_stop();
        return ok(r);
    }
    if (!strcmp(c, "lock") || !strcmp(c, "unlock")) {
        return motion_unlock(*c == 'u') ? ok(r) : fail(r, "409 Conflict", "the arm has to be set up first");
    }
    return fail(r, "404 Not Found", "unknown command");
}

static esp_err_t get_wifi(httpd_req_t *r)
{
    cJSON *j;
    if (!strncmp(r->uri, "/wifi/scan", 10)) {
        static char names[20][33];              /* the server handles one request at a time */
        if (!net_info().setup) return fail(r, "403 Forbidden", "hold the button for 5 seconds first");
        int n = net_scan(names, 20);
        j = cJSON_CreateArray();
        for (int i = 0; i < n; i++) cJSON_AddItemToArray(j, cJSON_CreateString(names[i]));
        return send_json(r, j);
    }
    net_info_t n = net_info();
    char ip[16];
    snprintf(ip, sizeof ip, IPSTR, IP2STR(&(esp_ip4_addr_t){ n.ip }));
    j = cJSON_CreateObject();
    cJSON_AddBoolToObject(j, "setup", n.setup);
    cJSON_AddBoolToObject(j, "joined", n.joined);
    cJSON_AddBoolToObject(j, "trying", n.trying);
    cJSON_AddBoolToObject(j, "failed", n.failed);
    cJSON_AddStringToObject(j, "ssid", n.ssid);
    cJSON_AddStringToObject(j, "ip", n.joined ? ip : "");
    return send_json(r, j);
}

static esp_err_t post_wifi(httpd_req_t *r)
{
    if (!net_info().setup) return fail(r, "403 Forbidden", "hold the button for 5 seconds first");
    if (r->content_len >= 400) return fail(r, "413 Payload Too Large", "too long");
    cJSON *j = body(r);
    const char *s = cJSON_GetStringValue(cJSON_GetObjectItem(j, "ssid")), *p = cJSON_GetStringValue(cJSON_GetObjectItem(j, "pass"));
    bool good = s && p && net_try(s, p);
    cJSON_Delete(j);
    return good ? ok(r) : fail(r, "400 Bad Request", "need a name of 1 to 32 bytes and a password of 8 to 63, or none");
}

static bool query(httpd_req_t *r, const char *key, char *out, size_t n)
{
    char qs[256];
    return httpd_req_get_url_query_str(r, qs, sizeof qs) == ESP_OK && httpd_query_key_value(qs, key, out, n) == ESP_OK;
}

#ifdef OASIS_MATTER
/* Pair, stop waiting, or leave every home. The code lets a home control the light, so only the owner sees it. */
static esp_err_t matter(httpd_req_t *r)
{
    const char *what = r->uri + strlen("/matter");
    if (r->method == HTTP_POST) {
        if (!strcmp(what, "/open")) {
            if (!matter_open()) return fail(r, "503 Service Unavailable", "Matter isn't ready: try again in a moment");
        } else if (!strcmp(what, "/close")) {
            matter_close();
        } else if (!strcmp(what, "/forget")) {
            matter_forget();
        } else {
            return fail(r, "404 Not Found", "unknown command");
        }
    }
    matter_t m = matter_info();
    cJSON *j = cJSON_CreateObject();
    cJSON_AddNumberToObject(j, "homes", m.homes);
    cJSON_AddNumberToObject(j, "open_seconds", m.open_s);
    cJSON_AddStringToObject(j, "code", m.code);
    return send_json(r, j);
}
#endif

/* The commands that both the API and AI programs give. NULL when done, else why not, with the HTTP status. */
const char *api_command(const char *c, const char *qs, const char **status)
{
    char v[48];
    bool on = player_status().on;
    size_t n = strcspn(c, "?");
#define IS(s) (n == sizeof(s) - 1 && !strncmp(c, s, n))
#define ARG(key) (httpd_query_key_value(qs, key, v, sizeof v) == ESP_OK)
#define NO(st, why) return *status = st, why
    static const char *const bad = "400 Bad Request", *const conflict = "409 Conflict", *const missing = "404 Not Found";
    if ((IS("home") || IS("play") || IS("reach")) && updating) {
        NO(conflict, UPDATING);
    }
    if ((IS("home") || IS("play")) && !motion_bench().unlocked) {
        NO(conflict, "the arm is locked until it is set up");
    }
    if ((IS("home") || IS("play")) && motion_bench().busy) {
        NO(conflict, "the arm is busy");
    }
    if (IS("home")) {
        if (on || lists_on()) NO(conflict, "stop the drawing first");
        motion_home();
    } else if (IS("play")) {
        bool many = ARG("list");
        if (!many && !ARG("file")) NO(bad, "file is required");
        if (on) NO(conflict, "already playing");
        lists_stop();                   /* one that waits gives way */
        for (int i = 0; i < 50 && lists_on(); i++) {
            vTaskDelay(pdMS_TO_TICKS(10));
        }
        if (many) {
            if (!lists_play(v)) NO(missing, "no such playlist");
            return NULL;
        }
        if (!player_play(v)) {
            char path[48];
            struct stat s;
            snprintf(path, sizeof path, FILES "/%.39s", v);
            if (name_ok(v) && !stat(path, &s) && !player_usable(path)) NO(bad, "there is no drawing in that file");
            NO(missing, "no such file");
        }
    } else if (IS("pause")) {
        motion_pause(true);
    } else if (IS("resume")) {
        motion_pause(false);
    } else if (IS("next")) {
        if (!lists_next()) NO(conflict, "no playlist is on");
    } else if (IS("stop")) {
        lists_stop();
        player_stop();
        for (int i = 0; i < 300 && (player_status().on || lists_on()); i++) {
            vTaskDelay(pdMS_TO_TICKS(10));      /* so that whatever is sent next isn't refused */
        }
    } else if (IS("speed")) {
        char *e;
        if (!ARG("mm_s")) NO(bad, "mm_s is required");
        float f = strtof(v, &e);
        if (e == v || *e || !isfinite(f)) NO(bad, "mm_s must be a number");
        motion_speed(f);
    } else if (IS("reach")) {
        char *e;
        if (!ARG("percent")) NO(bad, "percent is required");
        float f = strtof(v, &e);
        if (e == v || *e || !(f >= 97 && f <= 99)) NO(bad, "percent must be 97 to 99");
        if (on || !motion_reach(f / 100)) NO(conflict, "stop the drawing first");
    } else if (IS("dim")) {
        char *e;
        if (!ARG("level")) NO(bad, "level is required");
        float f = strtof(v, &e);
        if (e == v || *e || !(f >= 0 && f <= 1)) NO(bad, "level must be 0 to 1");
        led_dim(f);
    } else if (IS("lights_at")) {
        char *e;
        if (!ARG("deg")) NO(bad, "deg is required");
        float f = strtof(v, &e);
        if (e == v || *e || !(f >= 0 && f < 359.95f)) NO(bad, "deg must be 0 to 359.9");
        led_place(f);
    } else if (IS("led")) {
        led_t l = led_get();
        if (ARG("mode") && !strcmp(v, "pattern")) {
            if (!led_hand_back()) NO(conflict, "this pattern has no light");
            return NULL;
        }
        if (!led_parse(qs, &l)) NO(bad, "bad light setting");
        led_set(&l);
    } else {
        NO(missing, "unknown command");
    }
    return NULL;
}

static esp_err_t post_cmd(httpd_req_t *r)
{
    char qs[160] = "";
    const char *status, *why;
    size_t n = httpd_req_get_url_query_len(r);
    if (n && httpd_req_get_url_query_str(r, qs, sizeof qs) != ESP_OK) {
        return fail(r, "400 Bad Request", "too long");
    }
    why = api_command(r->uri + 1, qs, &status);
    return why ? fail(r, status, why) : ok(r);
}

cJSON *api_files(void)
{
    char path[48];
    cJSON *a = cJSON_CreateArray();
    DIR *d = opendir(FILES);
    for (struct dirent *e; d && (e = readdir(d));) {
        struct stat s = { 0 };
        if (!name_ok(e->d_name)) continue;
        snprintf(path, sizeof path, FILES "/%.39s", e->d_name);
        stat(path, &s);
        cJSON *o = cJSON_CreateObject();
        cJSON_AddStringToObject(o, "name", e->d_name);
        cJSON_AddNumberToObject(o, "size", s.st_size);
        cJSON_AddNumberToObject(o, "changed", s.st_mtime);      /* so that a browser can keep what it has read */
        cJSON_AddItemToArray(a, o);
    }
    if (d) closedir(d);
    return a;
}

/* Take a file away. NULL when done. */
const char *api_delete(const char *name, const char **status)
{
    char path[48];
    pstatus_t p = player_status();
    if (p.on && !strcmp(p.name, name)) NO("409 Conflict", "that file is playing");
    snprintf(path, sizeof path, FILES "/%.39s", name);
    if (!name_ok(name)) NO("404 Not Found", "no such file");
    SAVING;
    for (int i = 0; unlink(path); i++) {            /* can't go while someone reads it, such as the page making its picture */
        struct stat s;
        if (stat(path, &s)) NO("404 Not Found", "no such file");
        if (i == 20) NO("409 Conflict", "that file is being read, try again");
        vTaskDelay(pdMS_TO_TICKS(100));
    }
    return NULL;
}

#define OUTLINE "?outline"
static esp_err_t file(httpd_req_t *r);
static esp_err_t outline(httpd_req_t *r);
static esp_err_t aside(httpd_req_t *r);
static esp_err_t file_busy(httpd_req_t *r);

static esp_err_t files(httpd_req_t *r)
{
    const char *name = r->uri + strlen("/files");
    if (r->method == HTTP_GET && (!*name || !strcmp(name, "/"))) {
        return send_json(r, api_files());
    }
    const char *q = strchr(name, '?');
    if (r->method == HTTP_GET && q && !strcmp(q, OUTLINE)) {
        return web_aside(r, outline) ? ESP_OK : file_busy(r);
    }
    if (*name++ != '/' || !name_ok(name)) {
        return fail(r, "400 Bad Request", "name must be letters, digits, _ or -, ending .thr or .thrl, 27 at most");
    }
    if (r->method == HTTP_DELETE) {
        const char *status, *why = api_delete(name, &status);
        return why ? fail(r, status, why) : ok(r);
    }
    return aside(r);
}

static esp_err_t lists(httpd_req_t *r)
{
    const char *name = r->uri + strlen("/lists");
    if (r->method == HTTP_GET) {
        return *name ? fail(r, "404 Not Found", "ask for /lists") : send_json(r, lists_all());
    }
    if (*name++ != '/') return fail(r, "400 Bad Request", "which playlist?");
    if (r->method == HTTP_DELETE) {
        /* ?playing=stop also ends it when it plays; ?renamed=NEW, after NEW is saved, lets it play on under that name */
        char was[24], q[48] = "", to[24];
        const char *st = NULL;
        strlcpy(was, name, sizeof was);
        was[strcspn(was, "?")] = 0;
        httpd_req_get_url_query_str(r, q, sizeof q);
        if (httpd_query_key_value(q, "renamed", to, sizeof to) == ESP_OK) {
            lists_renamed(was, to);
        } else if (httpd_query_key_value(q, "playing", to, sizeof to) == ESP_OK && !strcmp(to, "stop") && *was && !strcmp(lists_now().name, was)) {
            api_command("stop", "", &st);
        }
        const char *no = lists_remove(was);
        return !no ? ok(r) : fail(r, no == LISTS_PLAYING ? "409 Conflict" : "404 Not Found", no);
    }
    cJSON *j = body(r);
    const char *why = j ? lists_save(name, j) : "not a playlist";
    cJSON_Delete(j);
    return why ? fail(r, "400 Bad Request", why) : ok(r);
}

/* What someone should know of a file that can be drawn. Empty when all is well. */
static void remarks(const look_t *l, char *b, size_t size)
{
    int n = 0;
    b[0] = 0;
    if (l->bad) n = snprintf(b, size, "%d line%s can't be read and will be skipped", l->bad, l->bad == 1 ? "" : "s");
    if (l->why[0]) {
        snprintf(b + n, size - n, "%sits light won't be used: %s", n ? "; " : "", l->why);
    } else if (l->bad_rows) {
        snprintf(b + n, size - n, "%s%d light change%s can't be read and will be skipped", n ? "; " : "", l->bad_rows, l->bad_rows == 1 ? "" : "s");
    }
    n = strlen(b);
    if (l->ball_why[0]) {
        snprintf(b + n, size - n, "%sits speeds and rests won't be used: %s", n ? "; " : "", l->ball_why);
    } else if (l->bad_ball) {
        snprintf(b + n, size - n, "%s%d speed or rest line%s can't be read and will be skipped", n ? "; " : "", l->bad_ball, l->bad_ball == 1 ? "" : "s");
    }
    n = strlen(b);
    if (l->twice) {
        snprintf(b + n, size - n, "%s%d time%s it asks for a second rest at one place: only the first rest there counts", n ? "; " : "", l->twice, l->twice == 1 ? "" : "s");
    }
}

/* Each piece costs three encrypted writes, so small ones are slow. */
#define PIECE 8192

static esp_err_t file_busy(httpd_req_t *r) { return fail(r, "503 Service Unavailable", "another file is on its way: try again in a moment"); }

typedef struct { httpd_req_t *r; int64_t began; size_t sent, n; thrl_outline_t o; char buf[PIECE]; } outline_t;

static bool flush(outline_t *o)
{
    bool ok = !o->n || (!web_too_slow(o->began, o->sent) && httpd_resp_send_chunk(o->r, o->buf, o->n) == ESP_OK);
    o->sent += o->n;
    o->n = 0;
    return ok;
}

static bool gather(void *to, const void *data, int n)
{
    outline_t *o = to;
    if (o->n + n > PIECE && !flush(o)) {
        return false;
    }
    memcpy(o->buf + o->n, data, n);
    o->n += n;
    return true;
}

/* What the page needs for a card: the file's own words and a line thinned out, see thrl.h. */
static esp_err_t outline(httpd_req_t *r)
{
    char name[48], path[48];
    strlcpy(name, r->uri + strlen("/files/"), sizeof name);
    name[strcspn(name, "?")] = 0;
    if (r->uri[strlen("/files")] != '/' || !name_ok(name)) return fail(r, "400 Bad Request", "no such name");
    snprintf(path, sizeof path, FILES "/%.39s", name);
    FILE *f = fopen(path, "r");
    if (!f) return fail(r, "404 Not Found", "no such file");
    outline_t *o = malloc(sizeof *o);
    if (!o) {
        fclose(f);
        return fail(r, "500 Internal Server Error", "out of memory");
    }
    o->r = r;
    o->began = esp_timer_get_time();
    o->sent = o->n = 0;
    httpd_resp_set_type(r, "application/octet-stream");
    bool ok = thrl_outline(f, &o->o, gather, o) && flush(o);
    free(o);
    fclose(f);
    return ok ? httpd_resp_send_chunk(r, NULL, 0) : ESP_FAIL;
}

static esp_err_t aside(httpd_req_t *r)
{
    if (web_aside(r, file)) {
        return ESP_OK;
    }
    file_busy(r);
    return r->method == HTTP_GET ? ESP_OK : ESP_FAIL;   /* close, and don't wait for the file */
}

static esp_err_t file(httpd_req_t *r)
{
    bool page = !strncmp(r->uri, "/editor", 7);     /* the light editor: built in, unless the owner has put another one here */
    const char *name = page ? "editor.html" : r->uri + strlen("/files/");
    char path[48], buf[512];
    int64_t began = esp_timer_get_time();
    pstatus_t p = player_status();
    if (r->method != HTTP_GET && p.on && !strcmp(p.name, name)) {
        return fail(r, "409 Conflict", "that file is playing");
    }
    snprintf(path, sizeof path, FILES "/%.39s", name);
    if (r->method == HTTP_GET) {
        FILE *f = fopen(path, "r");
        if (!f && !page) return fail(r, "404 Not Found", "no such file");
        httpd_resp_set_type(r, page ? "text/html; charset=utf-8" : "text/plain");
        if (page) {
            httpd_resp_set_hdr(r, "Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; font-src data:; "
                               "worker-src blob:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'");
        }
        if (!f) {
            extern const char editor[] asm("_binary_editor_html_gz_start"), editor_end[] asm("_binary_editor_html_gz_end");
            httpd_resp_set_hdr(r, "Content-Encoding", "gzip");
            return httpd_resp_send(r, editor, editor_end - editor);
        }
        char *big = malloc(PIECE);
        esp_err_t e = big ? ESP_OK : ESP_ERR_NO_MEM;
        size_t sent = 0;
        for (size_t n; e == ESP_OK && (n = fread(big, 1, PIECE, f)) > 0; sent += n) {
            e = web_too_slow(began, sent) ? ESP_FAIL : httpd_resp_send_chunk(r, big, n);
        }
        free(big);
        fclose(f);
        return e == ESP_OK ? httpd_resp_send_chunk(r, NULL, 0) : e;
    }
    /* PUT: write aside, then rename, so a dropped upload never leaves half a track. */
    size_t total = 0, used = 0;
    esp_littlefs_info("storage", &total, &used);
    if (r->content_len == 0 || r->content_len + 65536 > total - used) {
        fail(r, "413 Payload Too Large", "empty or too big for the space left");
        return ESP_FAIL;
    }
    SAVING;
    FILE *f = fopen(UPLOAD, "w");
    if (!f) return fail(r, "500 Internal Server Error", "cannot write");
    size_t left = r->content_len;
    int idle = 0;
    const char *why = "the storage refused the end of it";
    while (left) {
        int n = httpd_req_recv(r, buf, left < sizeof buf ? left : sizeof buf);
        if (n == HTTPD_SOCK_ERR_TIMEOUT && ++idle < 3) continue;
        if (n <= 0 || web_too_slow(began, r->content_len - left)) {
            why = n <= 0 ? "it stopped arriving" : "it came too slowly";
            break;
        }
        if (fwrite(buf, 1, n, f) != (size_t)n) {
            why = "the storage refused it";
            break;
        }
        idle = 0;
        left -= n;
    }
    if (fclose(f) || left) {
        ESP_LOGW("api", "upload failed with %u of %u bytes left after %lld ms: %s", (unsigned)left, (unsigned)r->content_len, (esp_timer_get_time() - began) / 1000, why);
        unlink(UPLOAD);
        fail(r, "500 Internal Server Error", why);
        return ESP_FAIL;
    }
    look_t l;
    char say[260] = "";
    if (!page && player_look(UPLOAD, &l)) {         /* a file that can't be looked at for want of memory is taken as it is */
        if (l.points < 2) {
            why = "there is no drawing in it";
        } else if (l.said > l.points) {
            snprintf(say, sizeof say, "it seems cut short: it says %d points and has %d", l.said, l.points);
            why = say;
        } else {
            why = NULL;
        }
        if (why) {
            unlink(UPLOAD);
            return fail(r, "400 Bad Request", why);
        }
        remarks(&l, say, sizeof say);
    }
    if (rename(UPLOAD, path)) return fail(r, "500 Internal Server Error", "cannot rename");
    if (!say[0]) return ok(r);
    snprintf(buf, sizeof buf, "{\"ok\":true,\"warning\":\"%s\"}", say);
    httpd_resp_set_type(r, "application/json");
    return httpd_resp_sendstr(r, buf);
}

/* The same look at a file that is already here. */
static esp_err_t check(httpd_req_t *r)
{
    char q[64], name[40], path[48], say[260] = "", b[340];
    look_t l;
    if (httpd_req_get_url_query_str(r, q, sizeof q) != ESP_OK || httpd_query_key_value(q, "file", name, sizeof name) != ESP_OK || !name_ok(name)) {
        return fail(r, "400 Bad Request", "file is required");
    }
    snprintf(path, sizeof path, FILES "/%.39s", name);
    if (!player_look(path, &l)) return fail(r, "404 Not Found", "no such file");
    if (l.points < 2) {
        strcpy(say, "there is no drawing in it");
    } else {
        remarks(&l, say, sizeof say);
    }
    snprintf(b, sizeof b, "{\"points\":%d,\"light\":%s,\"warning\":\"%s\"}", l.points, l.light ? "true" : "false", say);
    httpd_resp_set_type(r, "application/json");
    return httpd_resp_sendstr(r, b);
}

static esp_err_t check_aside(httpd_req_t *r)      /* a long file takes a moment, and Stop must not wait for it */
{
    return web_aside(r, check) ? ESP_OK : fail(r, "503 Service Unavailable", "another file is on its way: try again in a moment");
}

/* Plain HTTP only points at HTTPS. */
static esp_err_t to_https(httpd_req_t *r)
{
    char host[80], to[96];
    if (!from_here(r) || httpd_req_get_hdr_value_str(r, "Host", host, sizeof host) != ESP_OK) {
        return fail(r, "403 Forbidden", "wrong site");
    }
    host[strcspn(host, ":")] = 0;
    snprintf(to, sizeof to, "https://%s/", host);
    httpd_resp_set_status(r, "302 Found");
    httpd_resp_set_hdr(r, "Location", to);
    return httpd_resp_send(r, NULL, 0);
}

void api_start(void)
{
    httpd_handle_t s, plain;
    httpd_config_t c = HTTPD_DEFAULT_CONFIG();
    c.server_port = 443;
    c.uri_match_fn = httpd_uri_match_wildcard;
    c.stack_size = 10240;
    c.core_id = 0;                      /* core 1 is for the motors */
    c.max_uri_handlers = 36;
    c.max_open_sockets = 7;             /* each one costs about 25 kB */
    c.lru_purge_enable = true;
    if (!(s = web_start(&c))) {
        return;
    }
    static const struct { const char *uri; httpd_method_t method; route_t to; } u[] = {
        { "/", HTTP_GET, { get_root, ANYONE } },
        { "/session", HTTP_GET, { get_session, ANYONE } },
        { "/sandtable.pem", HTTP_GET, { get_cert, ANYONE } },
        { "/login", HTTP_POST, { post_login, ANYONE } },
        { "/password", HTTP_POST, { post_password, SESSION } },
        { "/logout", HTTP_POST, { post_logout, SESSION } },
        { "/keys", HTTP_GET, { keys, OWNER } },
        { "/keys/*", HTTP_POST, { keys, OWNER } },
        { "/hooks", HTTP_GET, { webhooks, OWNER } },
        { "/hooks/*", HTTP_POST, { webhooks, OWNER } },
#ifdef OASIS_MATTER
        { "/matter", HTTP_GET, { matter, OWNER } },
        { "/matter/*", HTTP_POST, { matter, OWNER } },
#endif
        { "/update", HTTP_PUT, { put_update, OWNER } },
        { "/update", HTTP_POST, { post_update, OWNER } },
        { "/log", HTTP_GET, { get_log, OWNER } },
        { "/bench", HTTP_GET, { get_bench, OWNER_OR_KEY } },
        { "/bench/*", HTTP_POST, { post_bench, OWNER } },
        { "/wifi*", HTTP_GET, { get_wifi, OWNER } },
        { "/wifi", HTTP_POST, { post_wifi, OWNER } },
        { "/live", HTTP_GET, { live, OWNER_OR_KEY } },
        { "/editor", HTTP_GET, { aside, ANYONE } },
        { "/editor", HTTP_PUT, { aside, OWNER } },
        { "/status", HTTP_GET, { get_status, OWNER_OR_KEY } },
        { "/mcp", HTTP_POST, { mcp_post, OWNER_OR_KEY } },
        { "/mcp", HTTP_GET, { mcp_other, OWNER_OR_KEY } },
        { "/mcp", HTTP_DELETE, { mcp_other, OWNER_OR_KEY } },
        { "/files*", HTTP_GET, { files, OWNER_OR_KEY } },
        { "/files*", HTTP_PUT, { files, OWNER_OR_KEY } },
        { "/files*", HTTP_DELETE, { files, OWNER_OR_KEY } },
        { "/check", HTTP_GET, { check_aside, OWNER_OR_KEY } },
        { "/lists*", HTTP_GET, { lists, OWNER_OR_KEY } },
        { "/lists/*", HTTP_PUT, { lists, OWNER_OR_KEY } },
        { "/lists/*", HTTP_DELETE, { lists, OWNER_OR_KEY } },
        { "/*", HTTP_POST, { post_cmd, OWNER_OR_KEY } },
    };
    for (size_t i = 0; i < sizeof u / sizeof *u; i++) {
        httpd_uri_t g = { .uri = u[i].uri, .method = u[i].method, .handler = guarded, .user_ctx = (void *)&u[i].to };
        ESP_ERROR_CHECK(httpd_register_uri_handler(s, &g));
    }
    httpd_config_t p = HTTPD_DEFAULT_CONFIG();
    p.uri_match_fn = httpd_uri_match_wildcard;
    p.core_id = 0;
    p.ctrl_port--;
    p.recv_wait_timeout = p.send_wait_timeout = 2;
    p.max_open_sockets = 2;
    p.lru_purge_enable = true;
    const httpd_uri_t g = { .uri = "/*", .method = HTTP_GET, .handler = to_https };
    ESP_ERROR_CHECK(httpd_start(&plain, &p));
    ESP_ERROR_CHECK(httpd_register_uri_handler(plain, &g));
    char fp[65];
    cert_fingerprint(fp);
    ESP_LOGI("api", "certificate fingerprint %s", fp);
    esp_timer_handle_t t;
    const esp_timer_create_args_t a = { .callback = settled, .name = "settled" };
    if (esp_timer_create(&a, &t) == ESP_OK) {
        esp_timer_start_once(t, 30000000);
    }
}
