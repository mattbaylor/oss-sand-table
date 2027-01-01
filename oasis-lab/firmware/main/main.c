/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* Own firmware for the Oasis Mini. See ../../DESIGN.md. */
#include "oasis.h"
#include "esp_event.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "nvs_flash.h"

void app_main(void)
{
    log_start();
    esp_err_t e = nvs_flash_init();
    if (e == ESP_ERR_NVS_NO_FREE_PAGES || e == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());
        e = nvs_flash_init();
    }
    ESP_ERROR_CHECK(e);
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    led_init();
    motion_init();
    player_init();
    lists_init();
    hooks_init();
    net_start();
    auth_init();        /* after the radio, for good random numbers */
    api_start();
#ifdef OASIS_MATTER
    matter_start();
#endif
    ESP_LOGI("main", "ready");
}
