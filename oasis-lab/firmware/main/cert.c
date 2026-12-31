/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* The table's own HTTPS certificate, made on the first start and kept. Nothing outside vouches for
 * it, so browsers warn; its name fields say why. It has a fixed, long life because the table may
 * never learn the date. The private key never leaves the flash. */
#include "oasis.h"
#include <stdio.h>
#include <string.h>
#include "esp_log.h"
#include "esp_random.h"
#include "mbedtls/asn1write.h"
#include "mbedtls/ecp.h"
#include "mbedtls/oid.h"
#include "mbedtls/pk.h"
#include "mbedtls/sha256.h"
#include "mbedtls/x509_crt.h"
#include "nvs.h"

/* Each field may hold 64 characters. */
#define SUBJECT "CN=sandtable.local," \
    "O=Made by this sand table itself: it is a device in your home," \
    "OU=Browsers warn because no outside company vouches for it"

static uint8_t cert[1024], key[256];
static size_t cert_n, key_n;

static int rng(void *c, unsigned char *b, size_t n) { esp_fill_random(b, n); return 0; }

static bool make(void)
{
    static uint8_t b[1024];
    static unsigned char ip[4] = { 192, 168, 4, 1 };        /* its address on its own setup network */
    mbedtls_pk_context pk;
    mbedtls_x509write_cert w;
    mbedtls_asn1_sequence eku = { .buf = { .tag = MBEDTLS_ASN1_OID, .len = MBEDTLS_OID_SIZE(MBEDTLS_OID_SERVER_AUTH),
                                           .p = (unsigned char *)MBEDTLS_OID_SERVER_AUTH } };
    mbedtls_x509_san_list san[3] = { 0 };
    static const char *const names[2] = { "sandtable.local", "sandtable" };
    for (int i = 0; i < 2; i++) {
        san[i].node.type = MBEDTLS_X509_SAN_DNS_NAME;
        san[i].node.san.unstructured_name.p = (unsigned char *)names[i];
        san[i].node.san.unstructured_name.len = strlen(names[i]);
        san[i].next = &san[i + 1];
    }
    san[2].node.type = MBEDTLS_X509_SAN_IP_ADDRESS;
    san[2].node.san.unstructured_name.p = ip;
    san[2].node.san.unstructured_name.len = 4;
    uint8_t serial[16];
    esp_fill_random(serial, sizeof serial);
    serial[0] = (serial[0] & 0x7f) | 0x40;
    mbedtls_pk_init(&pk);
    mbedtls_x509write_crt_init(&w);
    mbedtls_x509write_crt_set_version(&w, MBEDTLS_X509_CRT_VERSION_3);
    mbedtls_x509write_crt_set_md_alg(&w, MBEDTLS_MD_SHA256);
    int e = mbedtls_pk_setup(&pk, mbedtls_pk_info_from_type(MBEDTLS_PK_ECKEY));
    e = e ? e : mbedtls_ecp_gen_key(MBEDTLS_ECP_DP_SECP256R1, mbedtls_pk_ec(pk), rng, NULL);
    mbedtls_x509write_crt_set_subject_key(&w, &pk);
    mbedtls_x509write_crt_set_issuer_key(&w, &pk);
    e = e ? e : mbedtls_x509write_crt_set_subject_name(&w, SUBJECT);
    e = e ? e : mbedtls_x509write_crt_set_issuer_name(&w, SUBJECT);
    e = e ? e : mbedtls_x509write_crt_set_serial_raw(&w, serial, sizeof serial);
    e = e ? e : mbedtls_x509write_crt_set_validity(&w, "20260101000000", "20491231235959");
    e = e ? e : mbedtls_x509write_crt_set_basic_constraints(&w, 0, -1);
    e = e ? e : mbedtls_x509write_crt_set_key_usage(&w, MBEDTLS_X509_KU_DIGITAL_SIGNATURE);
    e = e ? e : mbedtls_x509write_crt_set_ext_key_usage(&w, &eku);
    e = e ? e : mbedtls_x509write_crt_set_subject_alternative_name(&w, san);
    if (!e && (e = mbedtls_x509write_crt_der(&w, b, sizeof b, rng, NULL)) > 0) {    /* written at the end */
        cert_n = e;
        memcpy(cert, b + sizeof b - cert_n, cert_n);
        if ((e = mbedtls_pk_write_key_der(&pk, b, sizeof b)) > 0 && e <= (int)sizeof key) {
            key_n = e;
            memcpy(key, b + sizeof b - key_n, key_n);
        }
    }
    memset(b, 0, sizeof b);
    mbedtls_x509write_crt_free(&w);
    mbedtls_pk_free(&pk);
    if (!key_n) {
        ESP_LOGE("cert", "could not make a certificate: -0x%x", -e);
    }
    return key_n;
}

bool cert_get(const uint8_t **c, size_t *cn, const uint8_t **k, size_t *kn)
{
    nvs_handle_t h;
    if (!key_n && nvs_open("oasis", NVS_READWRITE, &h) == ESP_OK) {
        cert_n = sizeof cert;
        key_n = sizeof key;
        if (nvs_get_blob(h, "cert", cert, &cert_n) != ESP_OK || nvs_get_blob(h, "ckey", key, &key_n) != ESP_OK) {
            cert_n = key_n = 0;
            if (make() && (nvs_set_blob(h, "cert", cert, cert_n) != ESP_OK || nvs_set_blob(h, "ckey", key, key_n) != ESP_OK ||
                           nvs_commit(h) != ESP_OK)) {
                ESP_LOGW("cert", "certificate not saved: the next start makes another");
            }
        }
        nvs_close(h);
    }
    *c = cert; *cn = cert_n; *k = key; *kn = key_n;
    return key_n;
}

void cert_fingerprint(char out[65])
{
    uint8_t h[32];
    mbedtls_sha256(cert, cert_n, h, 0);
    for (int i = 0; i < 32; i++) {
        sprintf(out + 2 * i, "%02x", h[i]);
    }
}
