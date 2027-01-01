/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* The table as an MCP server, so an AI program can run it without anything in between (modelcontextprotocol.io, "Streamable HTTP").
 * Each message is one POST to /mcp with a program's key, and is answered on the spot: no sessions, no streams, nothing kept between
 * messages. It speaks the version of 2026-07-28, where every message says who asks, and the two before it, which begin with a greeting.
 * Espressif's own library was looked at and not used: its messages end at 64 KB and it brings a second sign-in. */
#include "place.h"
#include "oasis.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include "esp_app_desc.h"
#include "esp_timer.h"
#include "mbedtls/base64.h"

#define NEW "2026-07-28"
#define BIG 300000              /* text and its parsed copy have to fit in the 1.2 MB of extra memory together */
#define SMALL 4096              /* a longer message is taken in beside the server, so Stop never waits for it */
#define P "io.modelcontextprotocol/"
static const char *const old[] = { "2025-11-25", "2025-06-18" };

static const char *const instructions =
    "Controls a sand table: a steel ball draws in sand inside a ring of 43 LEDs. Patterns are .thrl text: one 'theta rho' pair per "
    "line, theta in radians (keeps growing over many turns), rho 0 at the centre to 1 at the rim. Between points theta and rho change "
    "evenly, so use many points for straight lines. The ball never lifts: every move leaves a line. Lines starting '#@' at the top "
    "carry the light: a table of changes, each at a point number, for some of the LEDs. Light from one side shows up the grooves. "
    "Call pattern_format before writing a pattern.";

/* ---- answers */
static esp_err_t answer(httpd_req_t *r, const char *status, const cJSON *id, const char *key, cJSON *value)
{
    cJSON *j = cJSON_CreateObject();
    cJSON_AddStringToObject(j, "jsonrpc", "2.0");
    cJSON_AddItemToObject(j, "id", id ? cJSON_Duplicate(id, true) : cJSON_CreateNull());
    cJSON_AddItemToObject(j, key, value);
    char *s = cJSON_PrintUnformatted(j);
    cJSON_Delete(j);
    httpd_resp_set_status(r, s ? status : "500 Internal Server Error");
    httpd_resp_set_type(r, "application/json");
    esp_err_t e = httpd_resp_sendstr(r, s ? s : "");
    free(s);
    return e;
}

static esp_err_t refuse(httpd_req_t *r, const char *status, const cJSON *id, int code, const char *why)
{
    cJSON *e = cJSON_CreateObject();
    cJSON_AddNumberToObject(e, "code", code);
    cJSON_AddStringToObject(e, "message", why);
    return answer(r, status, id, "error", e);
}

static cJSON *me(void)
{
    cJSON *i = cJSON_CreateObject();
    cJSON_AddStringToObject(i, "name", "sand-table");
    cJSON_AddStringToObject(i, "title", "Sand table");
    cJSON_AddStringToObject(i, "version", esp_app_get_description()->version);
    return i;
}

static esp_err_t result(httpd_req_t *r, const cJSON *id, bool modern, bool keep, cJSON *v)
{
    if (modern) {
        cJSON_AddStringToObject(v, "resultType", "complete");
        cJSON_AddItemToObject(cJSON_AddObjectToObject(v, "_meta"), P "serverInfo", me());
        if (keep) {                     /* the same until the next update */
            cJSON_AddNumberToObject(v, "ttlMs", 3600000);
            cJSON_AddStringToObject(v, "cacheScope", "public");
        }
    }
    return answer(r, "200 OK", id, "result", v);
}

/* ---- the tools. Each gives its text, or sets no and says why not. */
typedef struct { bool no; char *text; char why[160]; } out_t;
#define NO(...) do { o->no = true; snprintf(o->why, sizeof o->why, __VA_ARGS__); } while (0)
#define SAY(...) snprintf(o->why, sizeof o->why, __VA_ARGS__)

static const char *str(const cJSON *a, const char *k)
{
    const char *s = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(a, k));
    return s ? s : "";
}

static int line_at(const char *s, long end)      /* the line that ends there */
{
    int n = 0;
    for (long i = 0; i < end && s[i]; i++) {
        n += s[i] == '\n';
    }
    return n + (end > 0 && s[end - 1] != '\n');
}

typedef struct { thrl_head_t h; thrl_in_t in; thrl_row_t row; thrl_ball_t ball; } read_t;

/* Reads a whole pattern before anything is kept. NULL when it is no good. */
static read_t *look(const char *s, FILE **f, float *metres, out_t *o)
{
    read_t *t = malloc(sizeof *t);
    size_t n = strlen(s);
    *f = n ? fmemopen((void *)s, n, "r") : NULL;
    if (!t || !*f) {
        NO(n ? "Out of memory. Try a shorter pattern." : "The pattern is empty.");
        goto bad;
    }
    thrl_scan(*f, &t->h, &t->in);
    double x, x0 = 0;
    float rho, rho0 = 0, m = 0;
    thrl_open(&t->in, *f, 0);
    for (int k, i = 0; (k = thrl_point(&t->in, &x, &rho));) {
        if (k < 0) {
            NO("Nothing saved. Line %d is not a point: theta and rho 0 to 1 are needed.", line_at(s, t->in.at));
            goto bad;
        }
        const char *l = s + t->in.at - 1;       /* the reader limits rho to 0 to 1; whoever writes a pattern should hear of it */
        while (l > s && l[-1] != '\n') l--;
        char *e;
        strtod(l, &e);
        double given = strtod(e, NULL);
        if (given < 0 || given > 1) {
            NO("Nothing saved. Line %d: rho is outside 0 to 1.", line_at(s, t->in.at));
            goto bad;
        }
        if (i++) m += hypotf((rho + rho0) / 2 * (float)(x - x0), rho - rho0);
        x0 = x;
        rho0 = rho;
    }
    if (t->h.points < 2) {
        NO("Nothing saved. It needs 2 points or more.");
        goto bad;
    }
    if (t->h.why[0]) {
        NO("Nothing saved. The light can't be used: %s.", t->h.why);
        goto bad;
    }
    double last = 0;
    thrl_open(&t->in, *f, t->h.start);
    while (t->h.light && thrl_row(&t->in, &t->h, &last, &t->row)) {
        if (t->row.why) {
            NO("Nothing saved. Line %d, a light row: %s.", line_at(s, t->in.at), t->row.why);
            goto bad;
        }
    }
    if (t->h.ball_why[0]) {
        NO("Nothing saved. The ball table can't be used: %s.", t->h.ball_why);
        goto bad;
    }
    thrl_ball_last_t at = { 0, -1 };
    thrl_open(&t->in, *f, t->h.ball_start);
    while (t->h.ball && thrl_ball(&t->in, &t->h, &at, &t->ball)) {
        if (t->ball.why) {
            NO("Nothing saved. Line %d, a ball row: %s.", line_at(s, t->in.at), t->ball.why);
            goto bad;
        }
    }
    *metres = m * ARM_MM * kin_reach / 1000;
    return t;
bad:
    if (*f) fclose(*f);
    free(t);
    return NULL;
}

static void save(const cJSON *a, out_t *o)
{
    const char *name = str(a, "name"), *s = str(a, "pattern");
    char path[48], aside[48];
    float m;
    FILE *f;
    pstatus_t p = player_status();
    if (!name_ok(name)) {
        NO("The name must be letters, digits, _ or -, end in .thrl or .thr, and be 27 characters at most.");
        return;
    }
    if (p.on && !strcmp(p.name, name)) {
        NO("That pattern is being drawn. Use another name.");
        return;
    }
    read_t *t = look(s, &f, &m, o);
    if (!t) return;
    fclose(f);
    int points = t->h.points;
    bool light = t->h.light;
    free(t);
    snprintf(path, sizeof path, FILES "/%.39s", name);
    snprintf(aside, sizeof aside, FILES "/ai.tmp");
    size_t n = strlen(s);
    SAVING;
    f = fopen(aside, "w");
    bool good = f && fwrite(s, 1, n, f) == n && (s[n - 1] == '\n' || fputc('\n', f) == '\n');
    good = (!f || !fclose(f)) && good;
    if (!good || rename(aside, path)) {
        unlink(aside);
        NO("Nothing saved: no room on the table.");
        return;
    }
    SAY("Saved %s: %d points, %.1f m of line, %s, at least %.0f min at the current speed.", name, points, m, light ? "with light" : "no light",
        m * 1000 / motion_status().speed / 60);
}

static int screen(float v)              /* linear light to a screen's 0 to 255 */
{
    return lroundf(255 * (v <= .0031308f ? 12.92f * v : 1.055f * powf(v, 1 / 2.4f) - .055f));
}

static void preview(const cJSON *a, out_t *o)
{
    double at = cJSON_GetNumberValue(cJSON_GetObjectItemCaseSensitive(a, "point")), last = 0;
    float m, rgb[NUM_LEDS][3];
    FILE *f;
    read_t *t = look(str(a, "pattern"), &f, &m, o);
    if (!t) return;
    thrl_scene_t sc = { .n = t->h.leds, .end = t->h.points - 1 };
    if (!t->h.light) {
        NO("This pattern has no light.");
    } else if (!(at >= 0 && at <= sc.end)) {
        NO("point must be from 0 to %d.", t->h.points - 1);
    } else if (!(sc.led = malloc(sc.n * sizeof *sc.led))) {
        NO("Out of memory.");
    } else {
        thrl_begin(&sc);
        thrl_open(&t->in, f, t->h.start);
        while (thrl_row(&t->in, &t->h, &last, &t->row) && t->row.point <= at) {
            thrl_apply(&sc, &t->row, t->row.point * 1000);      /* how far a change in ms has come, as if the ball made a point a second */
        }
        thrl_ring(&sc, NUM_LEDS, led_placed(), true, at, at * 1000, rgb);
        cJSON *j = cJSON_CreateObject(), *l = cJSON_AddArrayToObject(j, "leds");
        for (int i = 0; i < NUM_LEDS; i++) {
            char c[24];
            cJSON *e = cJSON_CreateObject();
            snprintf(c, sizeof c, "#%02x%02x%02x", screen(rgb[i][0]), screen(rgb[i][1]), screen(rgb[i][2]));
            cJSON_AddNumberToObject(e, "theta", ((int)lroundf(led_placed() - i * 360.0f / NUM_LEDS) + 360) % 360);
            cJSON_AddStringToObject(e, "color", c);
            cJSON_AddItemToArray(l, e);
        }
        o->text = cJSON_PrintUnformatted(j);
        cJSON_Delete(j);
        free(sc.led);
    }
    fclose(f);
    free(t);
}

static void status(out_t *o)
{
    if ((o->text = malloc(STATUS_MAX))) api_status(o->text, STATUS_MAX);
}

static void number(const cJSON *a, const char *key, const char *cmd, const char *arg, out_t *o)
{
    const cJSON *v = cJSON_GetObjectItemCaseSensitive(a, key);
    char q[48];
    const char *st, *why;
    snprintf(q, sizeof q, "%s=%.4f", arg, cJSON_IsNumber(v) ? v->valuedouble : NAN);
    if ((why = cJSON_IsNumber(v) && fabs(v->valuedouble) < 1e6 ? api_command(cmd, q, &st) : "a number is needed")) {
        NO("The table refused: %s.", why);
    }
}

static void light(const cJSON *a, out_t *o)
{
    static const char *const keys[] = { "dir", "width", "falloff", "bright" };
    const char *mode = str(a, "mode"), *c = str(a, "color"), *st, *why;
    char q[160];
    c += *c == '#';
    if (strspn(mode, "abcdefghijklmnopqrstuvwxyz") != strlen(mode) || strlen(mode) > 8 || (*c && (strlen(c) != 6 || strspn(c, "0123456789abcdefABCDEF") != 6))) {
        NO("mode must be off, solid, arc, follow or pattern, and color #rrggbb.");
        return;
    }
    int n = snprintf(q, sizeof q, "mode=%s%s%s", mode, *c ? "&color=" : "", c);
    for (int i = 0; i < 4; i++) {
        const cJSON *v = cJSON_GetObjectItemCaseSensitive(a, keys[i]);
        if (!v || cJSON_IsNull(v)) continue;
        if (!cJSON_IsNumber(v) || !(fabs(v->valuedouble) < 1e5)) {
            NO("%s must be a number.", keys[i]);
            return;
        }
        n += snprintf(q + n, sizeof q - n, "&%s=%.3f", keys[i], v->valuedouble);
    }
    if ((why = api_command("led", q, &st))) NO("The table refused: %s.", why);
    else {
        status(o);
        cJSON *j = o->text ? cJSON_Parse(o->text) : NULL;
        free(o->text);
        o->text = cJSON_PrintUnformatted(cJSON_GetObjectItem(j, "led"));
        cJSON_Delete(j);
    }
}

/* The webhooks, for the owner and for keys the owner allowed. Even the list is closed to others: an address can hold a secret of its own. */
static bool webhook(const char *name, bool may, const cJSON *a, out_t *o)
{
    bool list = !strcmp(name, "list_webhooks"), put = !strcmp(name, "save_webhook"), test = !strcmp(name, "test_webhook");
    const char *n = str(a, "name"), *url = str(a, "url");
    char secret[HOOK_SECRET];
    if (!list && !put && !test && strcmp(name, "delete_webhook")) {
        return false;
    }
    if (!may) {
        NO("This key may not use webhooks. The owner can allow it on the table's page, under Settings, Keys for programs.");
    } else if (list) {
        cJSON *j = api_hooks();
        o->text = cJSON_PrintUnformatted(j);
        cJSON_Delete(j);
    } else if (put && hooks_change(n, url)) {
        SAY("Changed the address of %.16s. Its secret is still the same.", n);
    } else if (put && hooks_add(n, url, secret)) {
        SAY("Added %.16s. Shown only once, the secret that signs its messages: %s", n, secret);
        memset(secret, 0, sizeof secret);
    } else if (put) {
        NO("Nothing saved. Needed: a name of letters, digits, _ or -, 16 at most; an http:// or https:// address, 159 at most; and a free place out of %d.", HOOKS);
    } else if (test ? hooks_test(n) : hooks_remove(n)) {
        SAY(test ? "Test sent. list_webhooks says in a few seconds what came of it." : "Deleted.");
    } else {
        NO("There is no webhook of that name.");
    }
    return true;
}

static bool call(const char *name, bool may_hook, const cJSON *a, out_t *o)
{
    extern const char format[] asm("_binary_THRL_1_md_start");
    const char *st, *why = NULL, *n = str(a, "name");
    char q[48];
    if (!strcmp(name, "table_status")) {
        status(o);
    } else if (!strcmp(name, "list_patterns")) {
        cJSON *j = api_files();
        o->text = cJSON_PrintUnformatted(j);
        cJSON_Delete(j);
    } else if (!strcmp(name, "pattern_format")) {
        o->text = strdup(format);
    } else if (!strcmp(name, "save_pattern")) {
        save(a, o);
    } else if (!strcmp(name, "preview_light")) {
        preview(a, o);
    } else if (!strcmp(name, "delete_pattern")) {
        why = api_delete(n, &st);
        SAY("Deleted.");
    } else if (!strcmp(name, "draw")) {
        snprintf(q, sizeof q, "file=%.40s", n);
        why = name_ok(n) ? api_command("play", q, &st) : "no such file";
        SAY("Drawing %.40s.", n);
    } else if (!strcmp(name, "list_playlists")) {
        cJSON *j = lists_all();
        o->text = cJSON_PrintUnformatted(j);
        cJSON_Delete(j);
    } else if (!strcmp(name, "save_playlist")) {
        why = lists_save(n, a);
        SAY("Saved %.20s.", n);
    } else if (!strcmp(name, "delete_playlist")) {
        why = lists_remove(n);
        SAY("Deleted.");
    } else if (!strcmp(name, "start_playlist")) {
        snprintf(q, sizeof q, "list=%.40s", n);
        why = strcspn(n, "&=%+#") == strlen(n) ? api_command("play", q, &st) : "no such playlist";
        SAY("Playing %.20s.", n);
    } else if (!strcmp(name, "control")) {
        n = str(a, "action");
        why = strcmp(n, "pause") && strcmp(n, "resume") && strcmp(n, "stop") && strcmp(n, "next") && strcmp(n, "home") ? "action must be pause, resume, stop, next or home"
            : api_command(n, "", &st);
        SAY("%.10s: done.", n);
    } else if (!strcmp(name, "set_speed")) {
        number(a, "mm_per_second", "speed", "mm_s", o);
        if (!o->no) SAY("Speed %.1f mm/s.", motion_status().speed);
    } else if (!strcmp(name, "set_light")) {
        light(a, o);
    } else if (!strcmp(name, "set_dimmer")) {
        number(a, "level", "dim", "level", o);
        if (!o->no) SAY("Dimmer %.2f.", led_dimmer());
    } else {
        return webhook(name, may_hook, a, o);
    }
    if (why) NO("The table refused: %s.", why);
    return true;
}

static esp_err_t use_tool(httpd_req_t *r, const cJSON *id, bool modern, const cJSON *params)
{
    out_t o = { 0 };
    if (!call(str(params, "name"), api_may_hook(r), cJSON_GetObjectItemCaseSensitive(params, "arguments"), &o)) {
        return refuse(r, "200 OK", id, -32602, "Unknown tool");
    }
    cJSON *v = cJSON_CreateObject(), *c = cJSON_CreateObject();
    cJSON_AddStringToObject(c, "type", "text");
    cJSON_AddStringToObject(c, "text", o.text ? o.text : o.why[0] ? o.why : "Out of memory.");
    cJSON_AddItemToArray(cJSON_AddArrayToObject(v, "content"), c);
    cJSON_AddBoolToObject(v, "isError", o.no || (!o.text && !o.why[0]));
    free(o.text);
    return result(r, id, modern, false, v);
}

/* ---- messages */
static bool header(httpd_req_t *r, const char *name, char *b, size_t n)
{
    *b = 0;
    return httpd_req_get_hdr_value_str(r, name, b, n) == ESP_OK;
}

static bool header_is(httpd_req_t *r, const char *name, const char *want)
{
    char b[96];
    size_t n = 0;
    if (!header(r, name, b, sizeof b)) {
        return false;
    }
    size_t len = strlen(b);
    if (len > 11 && !strncmp(b, "=?base64?", 9) && !strcmp(b + len - 2, "?=")) {
        unsigned char d[72];
        if (mbedtls_base64_decode(d, sizeof d - 1, &n, (unsigned char *)b + 9, len - 11)) {
            return false;
        }
        d[n] = 0;
        return strlen((char *)d) == n && !strcmp((char *)d, want);
    }
    return !strcmp(b, want);
}

static bool is_old(const char *v) { return !strcmp(v, old[0]) || !strcmp(v, old[1]); }

static esp_err_t other_version(httpd_req_t *r, const cJSON *id, const char *asked)
{
    cJSON *e = cJSON_CreateObject(), *d = cJSON_CreateObject();
    cJSON_AddNumberToObject(e, "code", -32022);
    cJSON_AddStringToObject(e, "message", "Unsupported protocol version");
    cJSON_AddItemToObject(d, "supported", cJSON_CreateStringArray((const char *const[]){ NEW, old[0], old[1] }, 3));
    cJSON_AddStringToObject(d, "requested", asked);
    cJSON_AddItemToObject(e, "data", d);
    return answer(r, "400 Bad Request", id, "error", e);
}

static esp_err_t message(httpd_req_t *r, const cJSON *j)
{
    extern const char tools[] asm("_binary_mcp_tools_json_start");
    static const char *const bad = "400 Bad Request";
    const cJSON *id = cJSON_GetObjectItemCaseSensitive(j, "id"), *params = cJSON_GetObjectItemCaseSensitive(j, "params");
    const char *method = str(j, "method");
    char head[24];
    if (!cJSON_IsObject(j) || strcmp(str(j, "jsonrpc"), "2.0") || !*method || (id && !cJSON_IsString(id) && !cJSON_IsNumber(id))) {
        return refuse(r, bad, NULL, -32600, "One JSON-RPC 2.0 request at a time");
    }
    if (!id) {                          /* news, such as "initialized": nothing to do */
        httpd_resp_set_status(r, "202 Accepted");
        return httpd_resp_send(r, NULL, 0);
    }
    const cJSON *meta = cJSON_GetObjectItemCaseSensitive(params, "_meta");
    const char *asked = str(meta, P "protocolVersion");
    bool given = header(r, "MCP-Protocol-Version", head, sizeof head);
    bool modern = *asked || (given && !is_old(head));
    if (modern) {
        if (given && *asked && strcmp(asked, head)) return refuse(r, bad, id, -32020, "Header mismatch: MCP-Protocol-Version");
        if (strcmp(*asked ? asked : head, NEW)) return other_version(r, id, *asked ? asked : head);
        if (!given) return refuse(r, bad, id, -32020, "Header mismatch: MCP-Protocol-Version is missing");
        if (!*asked || !cJSON_IsObject(cJSON_GetObjectItemCaseSensitive(meta, P "clientCapabilities"))) {
            return refuse(r, bad, id, -32602, "_meta needs " P "protocolVersion and " P "clientCapabilities");
        }
        if (!header_is(r, "Mcp-Method", method)) return refuse(r, bad, id, -32020, "Header mismatch: Mcp-Method");
        if (!strcmp(method, "tools/call") && !header_is(r, "Mcp-Name", str(params, "name"))) return refuse(r, bad, id, -32020, "Header mismatch: Mcp-Name");
    }
    if (!strcmp(method, "tools/call")) {
        return use_tool(r, id, modern, params);
    }
    bool hello = !modern && !strcmp(method, "initialize"), discover = modern && !strcmp(method, "server/discover");
    if (!hello && !discover && strcmp(method, "tools/list") && (modern || strcmp(method, "ping"))) {
        return refuse(r, modern ? "404 Not Found" : "200 OK", id, -32601, "Method not found");
    }
    cJSON *v = cJSON_CreateObject();
    if (!strcmp(method, "tools/list")) {
        cJSON_AddItemToObject(v, "tools", cJSON_CreateRaw(tools));
    } else if (hello || discover) {
        cJSON_AddObjectToObject(cJSON_AddObjectToObject(v, "capabilities"), "tools");
        cJSON_AddStringToObject(v, "instructions", instructions);
        if (hello) {
            const char *want = str(params, "protocolVersion");
            cJSON_AddStringToObject(v, "protocolVersion", is_old(want) ? want : old[0]);
            cJSON_AddItemToObject(v, "serverInfo", me());
        } else {
            cJSON_AddItemToObject(v, "supportedVersions", cJSON_CreateStringArray((const char *const[]){ NEW, old[0], old[1] }, 3));
        }
    }
    return result(r, id, modern, true, v);
}

static esp_err_t take(httpd_req_t *r)
{
    int64_t began = esp_timer_get_time();
    size_t got = 0, all = r->content_len;
    bool big = all > BIG;               /* taken in and dropped, or the program would see a broken connection instead of the reason */
    char *b = malloc(big ? SMALL : all + 1);
    if (!b) {
        refuse(r, "503 Service Unavailable", NULL, -32603, "Out of memory: try again in a moment");
        return ESP_FAIL;
    }
    for (int idle = 0; got < all;) {
        int n = big ? httpd_req_recv(r, b, all - got < SMALL ? all - got : SMALL) : httpd_req_recv(r, b + got, all - got);
        if (n == HTTPD_SOCK_ERR_TIMEOUT && all > SMALL && ++idle < 3) continue;
        if (n <= 0 || web_too_slow(began, got)) {
            free(b);
            return ESP_FAIL;
        }
        idle = 0;
        got += n;
    }
    if (big) {
        free(b);
        return refuse(r, "413 Payload Too Large", NULL, -32600, "300,000 bytes at most: send longer patterns through the table's page");
    }
    b[got] = 0;
    cJSON *j = strlen(b) == got ? api_parse(b) : NULL;
    free(b);
    esp_err_t e = j ? message(r, j) : refuse(r, "400 Bad Request", NULL, -32700, "Not JSON");
    cJSON_Delete(j);
    return e;
}

esp_err_t mcp_post(httpd_req_t *r)
{
    if (r->content_len > 4000000) {
        refuse(r, "413 Payload Too Large", NULL, -32600, "300,000 bytes at most");
        return ESP_FAIL;
    }
    if (r->content_len <= SMALL) {
        return take(r);
    }
    if (web_aside(r, take)) {
        return ESP_OK;
    }
    refuse(r, "503 Service Unavailable", NULL, -32603, "A file is on its way: try again in a moment");
    return ESP_FAIL;
}

esp_err_t mcp_other(httpd_req_t *r)     /* no streams to open, no sessions to end */
{
    httpd_resp_set_status(r, "405 Method Not Allowed");
    httpd_resp_set_hdr(r, "Allow", "POST");
    return httpd_resp_send(r, NULL, 0);
}
