/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* Network. On the table: WiFi, set up from a phone. In the harness: QEMU's network card, with a
 * stand-in radio so everything but the radio itself runs there.
 *
 * With no saved WiFi, or after holding the button for 5 s, the table opens its own protected
 * network for ten minutes. Its password is made at random on the first start and printed over USB.
 * A new WiFi is saved only once the table has joined it, so a typing mistake never loses the old one. */
#include "oasis.h"
#include <stdio.h>
#include <string.h>
#include "driver/gpio.h"
#include "esp_event.h"
#include "esp_log.h"
#include "esp_mac.h"
#include "esp_netif.h"
#include "esp_netif_sntp.h"
#include "esp_random.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "nvs.h"
#if CONFIG_ETH_USE_OPENETH
#include "esp_eth.h"
#else
#include "esp_wifi.h"
#endif
#if !CONFIG_ETH_USE_OPENETH || defined(OASIS_MATTER)
#include "mdns.h"
static void name_init(void)
{
    if (mdns_init() == ESP_OK) {
        mdns_hostname_set("sandtable");
        mdns_instance_name_set("Sand table");
        mdns_service_add(NULL, "_https", "_tcp", 443, NULL, 0);
    }
}
#endif

#define SETUP_S 600
#define JOIN_S 25
#define HOLD_S 5
static const char *TAG = "net";
static SemaphoreHandle_t mu;
static char ssid[33], pass[65];             /* saved */
static char new_ssid[33], new_pass[65];     /* being tried */
static char ap_name[33], ap_pass[12];
static volatile bool setup, joined, trying, try_now;
static bool failed;
static volatile bool dropped;       /* a join attempt ended; worth another go */
static volatile uint32_t ip;
static int64_t setup_end, try_end, retry_at;
static int wait_s = 2;

static int64_t secs(void) { return esp_timer_get_time() / 1000000; }

/* ---- radio */
#ifdef OASIS_MATTER
/* Matter speaks IPv6. */
static void linked(void *nif, esp_event_base_t base, int32_t id, void *d) { esp_netif_create_ip6_linklocal(nif); }
#endif
#if CONFIG_ETH_USE_OPENETH
static void radio_init(void)
{
    esp_netif_config_t nc = ESP_NETIF_DEFAULT_ETH();
    esp_netif_t *nif = esp_netif_new(&nc);
    eth_mac_config_t mc = ETH_MAC_DEFAULT_CONFIG();
    eth_phy_config_t pc = ETH_PHY_DEFAULT_CONFIG();
    pc.autonego_timeout_ms = 100;
    pc.reset_gpio_num = -1;
    esp_eth_config_t ec = ETH_DEFAULT_CONFIG(esp_eth_mac_new_openeth(&mc), esp_eth_phy_new_dp83848(&pc));
    esp_eth_handle_t eth;
    ESP_ERROR_CHECK(esp_eth_driver_install(&ec, &eth));
    ESP_ERROR_CHECK(esp_netif_attach(nif, esp_eth_new_netif_glue(eth)));
#ifdef OASIS_MATTER
    ESP_ERROR_CHECK(esp_event_handler_register(ETH_EVENT, ETHERNET_EVENT_CONNECTED, linked, nif));
    name_init();
#endif
    ESP_ERROR_CHECK(esp_eth_start(eth));
}
static void radio_setup(bool on) { }
static void radio_again(void) { }
/* The stand-in accepts one made-up password. */
static void radio_join(const char *s, const char *p) { ip = 0x0a02000a; joined = !strcmp(p, "harness-pass"); }
int net_scan(char names[][33], int max) { strcpy(names[0], "Harness \"net\" <b>"); return 1; }
#else
static esp_netif_t *sta;

static void on_event(void *a, esp_event_base_t base, int32_t id, void *d)
{
    if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED) {
        if (joined) {
            ESP_LOGW(TAG, "WiFi lost, reason %d", ((wifi_event_sta_disconnected_t *)d)->reason);
        }
        joined = false;
        dropped = true;
    } else if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) {
        ip = ((ip_event_got_ip_t *)d)->ip_info.ip.addr;
        joined = true;
    }
}

static void radio_init(void)
{
    sta = esp_netif_create_default_wifi_sta();
    esp_netif_create_default_wifi_ap();
    esp_netif_set_hostname(sta, "sandtable");
    wifi_init_config_t c = WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&c));
    ESP_ERROR_CHECK(esp_wifi_set_storage(WIFI_STORAGE_RAM));
    ESP_ERROR_CHECK(esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, on_event, NULL));
    ESP_ERROR_CHECK(esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, on_event, NULL));
#ifdef OASIS_MATTER
    ESP_ERROR_CHECK(esp_event_handler_register(WIFI_EVENT, WIFI_EVENT_STA_CONNECTED, linked, sta));
#endif
    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
    ESP_ERROR_CHECK(esp_wifi_start());
    name_init();
}

static void radio_setup(bool on)
{
    ESP_ERROR_CHECK_WITHOUT_ABORT(esp_wifi_set_mode(on ? WIFI_MODE_APSTA : WIFI_MODE_STA));
    if (on) {
        wifi_config_t c = { .ap = { .authmode = WIFI_AUTH_WPA2_PSK, .max_connection = 2, .channel = 1,
                                    .pmf_cfg.required = false } };
        strlcpy((char *)c.ap.ssid, ap_name, sizeof c.ap.ssid);
        strlcpy((char *)c.ap.password, ap_pass, sizeof c.ap.password);
        ESP_ERROR_CHECK_WITHOUT_ABORT(esp_wifi_set_config(WIFI_IF_AP, &c));
    }
}

static void radio_join(const char *s, const char *p)
{
    wifi_config_t c = { .sta = { .threshold.authmode = *p ? WIFI_AUTH_WPA2_PSK : WIFI_AUTH_OPEN,
                                 .scan_method = WIFI_ALL_CHANNEL_SCAN, .pmf_cfg.capable = true } };
    memcpy(c.sta.ssid, s, strlen(s));               /* 32 and 64 characters need no ending zero */
    memcpy(c.sta.password, p, strlen(p));
    esp_wifi_disconnect();
    joined = false;
    ESP_ERROR_CHECK_WITHOUT_ABORT(esp_wifi_set_config(WIFI_IF_STA, &c));
    ESP_ERROR_CHECK_WITHOUT_ABORT(esp_wifi_connect());
}

static void radio_again(void) { ESP_ERROR_CHECK_WITHOUT_ABORT(esp_wifi_connect()); }

int net_scan(char names[][33], int max)
{
    static wifi_ap_record_t r[20];
    uint16_t n = 20;
    int out = 0;
    if (trying || esp_wifi_scan_start(NULL, true) != ESP_OK || esp_wifi_scan_get_ap_records(&n, r) != ESP_OK) {
        return 0;
    }
    for (int i = 0; i < n && out < max; i++) {
        bool dup = !r[i].ssid[0];
        for (int k = 0; k < out; k++) {
            dup |= !strcmp(names[k], (char *)r[i].ssid);
        }
        if (!dup) {
            strlcpy(names[out++], (char *)r[i].ssid, 33);
        }
    }
    return out;
}
#endif

/* ---- settings */
static void load(void)
{
    nvs_handle_t h;
    ESP_ERROR_CHECK(nvs_open("oasis", NVS_READWRITE, &h));
    size_t n = sizeof ssid;
    if (nvs_get_str(h, "ssid", ssid, &n) != ESP_OK) {
        ssid[0] = 0;
    }
    n = sizeof pass;
    if (nvs_get_str(h, "pass", pass, &n) != ESP_OK) {
        pass[0] = 0;
    }
    n = sizeof ap_pass;
    if (nvs_get_str(h, "appass", ap_pass, &n) != ESP_OK) {
        static const char set[] = "abcdefghjkmnpqrstuvwxyz23456789";    /* none that look alike */
        for (int i = 0; i < 10; i++) {
            ap_pass[i] = set[esp_random() % (sizeof set - 1)];
        }
        ap_pass[10] = 0;
        nvs_set_str(h, "appass", ap_pass);
        nvs_commit(h);
    }
    nvs_close(h);
    uint8_t mac[6];
    esp_read_mac(mac, ESP_MAC_WIFI_STA);
    snprintf(ap_name, sizeof ap_name, "Sand table %02X%02X", mac[4], mac[5]);
}

static void save(void)
{
    nvs_handle_t h;
    strcpy(ssid, new_ssid);
    strcpy(pass, new_pass);
    if (nvs_open("oasis", NVS_READWRITE, &h) == ESP_OK) {
        nvs_set_str(h, "ssid", ssid);
        nvs_set_str(h, "pass", pass);
        ESP_ERROR_CHECK_WITHOUT_ABORT(nvs_commit(h));
        nvs_close(h);
    }
}

/* ---- one task decides everything */
static void open_setup(void)
{
    if (!setup) {
        radio_setup(true);
        printf("setup: join WiFi '%s' with password %s, then open https://192.168.4.1\n", ap_name, ap_pass);     /* only to the USB port, not into GET /log */
    }
    setup = true;
    setup_end = secs() + SETUP_S;
}

static void run(void *arg)
{
    int held = 0;
    if (ssid[0]) {
        radio_join(ssid, pass);
        retry_at = secs() + 15;
    } else {
        open_setup();
    }
    for (;;) {
        vTaskDelay(pdMS_TO_TICKS(100));
        /* Hold 5 s, then let go: WiFi setup (ring blue). Hold 10 s: sign-in code (ring white). */
        bool down = !gpio_get_level(PIN_BUTTON);
        if (!down && held >= 2 * HOLD_S * 10) {
            auth_show_code();
        } else if (!down && held >= HOLD_S * 10) {
            open_setup();
        }
        held = down ? held + 1 : 0;
        led_zone(held / (HOLD_S * 10) > 2 ? 2 : held / (HOLD_S * 10));
        if (try_now) {
            try_now = false;
            ESP_LOGI(TAG, "trying '%s'", new_ssid);
            radio_join(new_ssid, new_pass);
            try_end = secs() + JOIN_S;
        } else if (trying && joined) {
            xSemaphoreTake(mu, portMAX_DELAY);
            save();
            trying = false;
            xSemaphoreGive(mu);
            setup_end = secs() + 60;                /* time to read the new address */
            ESP_LOGI(TAG, "joined '%s', saved", ssid);
        } else if (trying && dropped && secs() <= try_end) {
            dropped = false;
            vTaskDelay(pdMS_TO_TICKS(1000));
            radio_again();
        } else if (trying && secs() > try_end) {
            failed = true;
            trying = false;
            ESP_LOGW(TAG, "could not join '%s'", new_ssid);
            retry_at = 0;
        } else if (joined) {
            wait_s = 2;
            retry_at = secs() + wait_s;
        } else if (!trying && ssid[0] && secs() >= retry_at) {
            /* While someone is setting up, leave the radio alone: a join hops channels. */
            if (!setup || failed) {
                radio_join(ssid, pass);
            }
            wait_s = wait_s < 60 ? wait_s * 2 : 60;
            retry_at = secs() + 10 + wait_s;
        }
        if (setup && !trying && secs() > setup_end) {
            setup = false;
            radio_setup(false);
            ESP_LOGI(TAG, "setup closed");
        }
    }
}

net_info_t net_info(void)
{
    net_info_t i = { .setup = setup, .joined = joined, .trying = trying, .failed = failed, .ip = ip };
    xSemaphoreTake(mu, portMAX_DELAY);
    strlcpy(i.ssid, trying ? new_ssid : ssid, sizeof i.ssid);
    xSemaphoreGive(mu);
    return i;
}

bool net_try(const char *s, const char *p)
{
    size_t n = strlen(s), m = strlen(p);
    if (!setup || trying || !n || n > 32 || (m && m < 8) || m > 63) {
        return false;
    }
    xSemaphoreTake(mu, portMAX_DELAY);
    strcpy(new_ssid, s);
    strcpy(new_pass, p);
    failed = false;
    joined = false;
    trying = try_now = true;
    xSemaphoreGive(mu);
    return true;
}

void net_start(void)
{
    mu = xSemaphoreCreateMutex();
    gpio_config_t b = { .pin_bit_mask = BIT64(PIN_BUTTON), .mode = GPIO_MODE_INPUT, .pull_up_en = 1 };
    ESP_ERROR_CHECK(gpio_config(&b));
    radio_init();       /* first: the radio is what makes the random numbers good */
    load();
    /* The internet is a bonus: set the clock when it is there, keep quiet when it is not. */
    esp_sntp_config_t nt = ESP_NETIF_SNTP_DEFAULT_CONFIG("pool.ntp.org");
    ESP_ERROR_CHECK_WITHOUT_ABORT(esp_netif_sntp_init(&nt));
    xTaskCreatePinnedToCore(run, "net", 4096, NULL, 3, NULL, 0);
}
