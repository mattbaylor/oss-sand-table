/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* The HTTPS server under the API. ESP-IDF's server answers one request at a time and waits for slow senders, so on its own
 * a phone that falls asleep in the middle of a request would hold up everyone, the Stop button included. Two things prevent that:
 * a guard that cuts a connection which keeps the server too long, and a separate worker for sending and receiving files. */
#include "oasis.h"
#include <unistd.h>
#include "esp_log.h"
#include "esp_timer.h"
#include "esp_tls.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "lwip/sockets.h"

#define ASK_MS 3000             /* to say hello, or to send a request's headers */
#define ANSWER_MS 5000          /* to send its small body, and to take the answer */
static const char *TAG = "web";
static SemaphoreHandle_t mu;    /* held while cutting, so a number just closed and reused is never cut */
static int held = -1;           /* the connection the server is busy with */
static int64_t until;
static esp_tls_cfg_server_t tls_cfg;
static TaskHandle_t server;

static void hold(int fd, int ms)
{
    xSemaphoreTake(mu, portMAX_DELAY);
    held = fd;
    until = esp_timer_get_time() + ms * 1000LL;
    xSemaphoreGive(mu);
}

static void let_go(int fd)              /* -1 = whatever it is */
{
    xSemaphoreTake(mu, portMAX_DELAY);
    if (fd < 0 || held == fd) {
        held = -1;
    }
    xSemaphoreGive(mu);
}

void web_answering(int fd, int ms) { hold(fd, ms ? ms : ANSWER_MS); }
void web_answered(void) { let_go(-1); }

static void guard(void *arg)
{
    for (;;) {
        vTaskDelay(pdMS_TO_TICKS(100));
        xSemaphoreTake(mu, portMAX_DELAY);
        if (held >= 0 && esp_timer_get_time() > until) {
            ESP_LOGW(TAG, "cut a connection that was too slow");
            shutdown(held, SHUT_RDWR);
            held = -1;
        }
        xSemaphoreGive(mu);
    }
}

static int result(int n)
{
    return n >= 0 ? n : n == ESP_TLS_ERR_SSL_WANT_READ || n == ESP_TLS_ERR_SSL_WANT_WRITE ? HTTPD_SOCK_ERR_TIMEOUT : HTTPD_SOCK_ERR_FAIL;
}

static int tls_recv(httpd_handle_t h, int fd, char *b, size_t n, int flags)
{
    if (xTaskGetCurrentTaskHandle() == server && held != fd) {
        hold(fd, ASK_MS);               /* the first bytes of a request */
    }
    return result(esp_tls_conn_read(httpd_sess_get_transport_ctx(h, fd), b, n));
}

static int tls_send(httpd_handle_t h, int fd, const char *b, size_t n, int flags)
{
    return result(esp_tls_conn_write(httpd_sess_get_transport_ctx(h, fd), b, n));
}

static int tls_pending(httpd_handle_t h, int fd)
{
    esp_tls_t *t = httpd_sess_get_transport_ctx(h, fd);
    return t ? esp_tls_get_bytes_avail(t) : HTTPD_SOCK_ERR_INVALID;
}

static void tls_free(void *t) { esp_tls_server_session_delete(t); }

static esp_err_t tls_open(httpd_handle_t h, int fd)
{
    server = xTaskGetCurrentTaskHandle();
    esp_tls_t *t = esp_tls_init();
    if (!t) {
        return ESP_ERR_NO_MEM;
    }
    hold(fd, ASK_MS);
    int e = esp_tls_server_session_create(&tls_cfg, fd, t);
    let_go(fd);
    if (e) {
        esp_tls_server_session_delete(t);
        return ESP_FAIL;
    }
    int on = 1;                         /* an answer goes out in several small writes: don't wait for the other side between them */
    setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &on, sizeof on);
    httpd_sess_set_transport_ctx(h, fd, t, tls_free);
    httpd_sess_set_send_override(h, fd, tls_send);
    httpd_sess_set_recv_override(h, fd, tls_recv);
    httpd_sess_set_pending_override(h, fd, tls_pending);
    return ESP_OK;
}

static void tls_close(httpd_handle_t h, int fd)
{
    let_go(fd);
    close(fd);
}

/* ---- one file at a time, beside the server */
static struct { httpd_req_t *r; esp_err_t (*run)(httpd_req_t *); } job;
static SemaphoreHandle_t idle, go;

static void worker(void *arg)
{
    for (;;) {
        xSemaphoreTake(go, portMAX_DELAY);
        if (job.run(job.r) != ESP_OK) {
            shutdown(httpd_req_to_sockfd(job.r), SHUT_RDWR);        /* the server sees the end and tidies up */
        }
        httpd_req_async_handler_complete(job.r);
        xSemaphoreGive(idle);
    }
}

bool web_aside(httpd_req_t *r, esp_err_t (*run)(httpd_req_t *))
{
    if (!xSemaphoreTake(idle, pdMS_TO_TICKS(300))) {        /* it may just be finishing the last one */
        return false;
    }
    if (httpd_req_async_handler_begin(r, &job.r) != ESP_OK) {
        xSemaphoreGive(idle);
        return false;
    }
    job.run = run;
    xSemaphoreGive(go);
    return true;
}

bool web_too_slow(int64_t began, size_t bytes)
{
    int64_t ms = (esp_timer_get_time() - began) / 1000;
    return ms > 10000 && bytes < ms;    /* under 1 kB a second */
}

httpd_handle_t web_start(httpd_config_t *c)
{
    httpd_handle_t h;
    const uint8_t *cert, *key;
    size_t cert_n, key_n;
    if (!cert_get(&cert, &cert_n, &key, &key_n)) {
        return NULL;                    /* no certificate, no service: never fall back to plain HTTP */
    }
    tls_cfg = (esp_tls_cfg_server_t){ .servercert_buf = cert, .servercert_bytes = cert_n, .serverkey_buf = key, .serverkey_bytes = key_n,
                                      .tls_handshake_timeout_ms = ASK_MS };
    mu = xSemaphoreCreateMutex();
    idle = xSemaphoreCreateBinary();
    go = xSemaphoreCreateBinary();
    xSemaphoreGive(idle);
    c->open_fn = tls_open;
    c->close_fn = tls_close;
    c->recv_wait_timeout = c->send_wait_timeout = 2;
    xTaskCreatePinnedToCore(guard, "guard", 3072, NULL, c->task_priority + 1, NULL, 0);
    xTaskCreatePinnedToCore(worker, "files", 9216, NULL, c->task_priority - 1, NULL, 0);
    ESP_ERROR_CHECK(httpd_start(&h, c));
    return h;
}
