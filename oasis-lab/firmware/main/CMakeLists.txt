if(DEFINED ENV{OASIS_MATTER})
    set(MATTER_SRC matter.cpp)
    set(MATTER_REQ espressif__esp_matter mdns)
endif()
idf_component_register(SRCS ${MATTER_SRC} main.c kin.c setup.c place.c motion.c led.c player.c playlist.c api.c web.c log.c hooks.c mcp.c live.c thrl.c net.c auth.c cert.c INCLUDE_DIRS "." EMBED_FILES app.html.gz editor.html.gz EMBED_TXTFILES mcp_tools.json ../../format/THRL-1.md
    REQUIRES driver esp_driver_ledc esp_driver_rmt esp_driver_gpio esp_driver_gptimer
             esp_http_server esp-tls lwip esp_eth esp_netif esp_event nvs_flash esp_wifi json esp_timer mbedtls app_update esp_https_ota esp_http_client spi_flash ${MATTER_REQ})
target_compile_options(${COMPONENT_LIB} PRIVATE -Wall $<$<COMPILE_LANGUAGE:C>:-Werror>)
if(MATTER_SRC)
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OASIS_MATTER)
endif()
