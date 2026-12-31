/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-3.0-only
 * With the additional permission in LICENSE-EXCEPTION.md. */
/* The ring as a Matter color light, for Home Assistant, Google Home, Alexa and the like. Only in builds made with OASIS_MATTER.
 *
 * The table is on the home's network already, so there is no Bluetooth: the owner opens pairing on the table's page, which
 * shows a code made for that one time. Nothing can pair at any other moment.
 *
 * The table's own state is the truth. On and off are led_power, brightness is the owner's dimmer (so it dims a drawing's light
 * too), and a color replaces the drawing's light until the next drawing. */
#include <math.h>
#include <string.h>
#include <string>
#include "esp_event.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "esp_timer.h"
#include "nvs.h"
#include <esp_matter.h>
#include <esp_matter_providers.h>
#include <app/server/Server.h>
#include <crypto/CHIPCryptoPAL.h>
#include <crypto/RandUtils.h>
#include <platform/CommissionableDataProvider.h>
#include <setup_payload/ManualSetupPayloadGenerator.h>
extern "C" {
#include "oasis.h"
}
using namespace esp_matter;
using namespace chip;
using namespace chip::app::Clusters;
#define OPEN_S 900
static const char *TAG = "matter";
static uint16_t ep;
static bool started, ours;                  /* ours: the change on its way into Matter comes from the table */
static char code[16];

/* ---- pairing */
class Pairing : public DeviceLayer::CommissionableDataProvider {
    static constexpr uint32_t rounds = 1000;
    uint8_t salt[16] = {}, verifier[Crypto::kSpake2p_VerifierSerialized_Length] = {};
    uint16_t disc = 0;
    uint32_t pin = 0;
public:
    CHIP_ERROR renew()
    {
        SetupPayload p;
        do {
            ReturnErrorOnFailure(Crypto::DRBG_get_bytes((uint8_t *)&pin, sizeof pin));
            pin &= 0x7ffffff;                               /* 27 bits; those over the limit are drawn again */
        } while (!SetupPayload::IsValidSetupPIN(pin));
        disc = Crypto::GetRandU16() & 0xfff;
        ReturnErrorOnFailure(Crypto::DRBG_get_bytes(salt, sizeof salt));
        Crypto::Spake2pVerifier v;
        ReturnErrorOnFailure(v.Generate(rounds, ByteSpan(salt), pin));
        MutableByteSpan out(verifier);
        ReturnErrorOnFailure(v.Serialize(out));
        p.setUpPINCode = pin;
        p.discriminator.SetLongValue(disc);
        std::string s;
        ReturnErrorOnFailure(ManualSetupPayloadGenerator(p).payloadDecimalStringRepresentation(s));
        snprintf(code, sizeof code, "%.4s-%.3s-%.4s", s.c_str(), s.c_str() + 4, s.c_str() + 7);
        return CHIP_NO_ERROR;
    }
    CHIP_ERROR GetSetupDiscriminator(uint16_t &d) override { d = disc; return CHIP_NO_ERROR; }
    CHIP_ERROR SetSetupDiscriminator(uint16_t) override { return CHIP_ERROR_NOT_IMPLEMENTED; }
    CHIP_ERROR GetSpake2pIterationCount(uint32_t &n) override { n = rounds; return CHIP_NO_ERROR; }
    CHIP_ERROR GetSpake2pSalt(MutableByteSpan &b) override { return CopySpanToMutableSpan(ByteSpan(salt), b); }
    CHIP_ERROR GetSpake2pVerifier(MutableByteSpan &b, size_t &n) override
    {
        n = sizeof verifier;
        return CopySpanToMutableSpan(ByteSpan(verifier), b);
    }
    CHIP_ERROR GetSetupPasscode(uint32_t &) override { return CHIP_ERROR_NOT_IMPLEMENTED; }
    CHIP_ERROR SetSetupPasscode(uint32_t) override { return CHIP_ERROR_NOT_IMPLEMENTED; }
};
static Pairing pairing;
static int64_t closes;

extern "C" bool matter_open(void)
{
    if (!started) return false;
    lock::ScopedChipStackLock l(portMAX_DELAY);
    auto &w = Server::GetInstance().GetCommissioningWindowManager();
    w.CloseCommissioningWindow();
    if (pairing.renew() != CHIP_NO_ERROR ||
        w.OpenBasicCommissioningWindow(System::Clock::Seconds32(OPEN_S), CommissioningWindowAdvertisement::kDnssdOnly) != CHIP_NO_ERROR) {
        return false;
    }
    closes = esp_timer_get_time() / 1000000 + OPEN_S;
    return true;
}

extern "C" void matter_close(void)
{
    if (!started) return;
    lock::ScopedChipStackLock l(portMAX_DELAY);
    Server::GetInstance().GetCommissioningWindowManager().CloseCommissioningWindow();
}

extern "C" matter_t matter_info(void)
{
    matter_t m = {};
    if (!started) return m;
    lock::ScopedChipStackLock l(portMAX_DELAY);
    m.homes = Server::GetInstance().GetFabricTable().FabricCount();
    if (Server::GetInstance().GetCommissioningWindowManager().IsCommissioningWindowOpen()) {
        int64_t left = closes - esp_timer_get_time() / 1000000;
        m.open_s = left > 0 ? left : 0;
        strlcpy(m.code, m.open_s ? code : "", sizeof m.code);
    }
    return m;
}

extern "C" void matter_forget(void)
{
    if (!started) return;
    lock::ScopedChipStackLock l(portMAX_DELAY);
    Server::GetInstance().GetCommissioningWindowManager().CloseCommissioningWindow();
    Server::GetInstance().GetFabricTable().DeleteAllFabrics();
}

/* ---- colors: each of Matter's three ways to name one, to and from #rrggbb. Brightness is kept apart. */
typedef struct { uint8_t r, g, b; } rgb_t;
static uint8_t byte(float v) { return lroundf(fminf(fmaxf(v, 0), 1) * 255); }

static rgb_t from_hs(int hue, int sat)
{
    float h = hue / 254.0f * 6, s = sat / 254.0f, c[3];
    for (int i = 0; i < 3; i++) {
        float d = fabsf(remainderf(h - 2 * i, 6));          /* 0 at this color's own hue, 3 opposite */
        c[i] = 1 - s * (1 - fminf(fmaxf(2 - d, 0), 1));
    }
    return { byte(c[0]), byte(c[1]), byte(c[2]) };
}

static void to_hs(rgb_t c, int *hue, int *sat)
{
    float r = c.r, g = c.g, b = c.b, hi = fmaxf(r, fmaxf(g, b)), d = hi - fminf(r, fminf(g, b));
    float h = d == 0 ? 0 : hi == r ? (g - b) / d : hi == g ? 2 + (b - r) / d : 4 + (r - g) / d;
    *hue = lroundf((h < 0 ? h + 6 : h) / 6 * 254);
    *sat = hi == 0 ? 0 : lroundf(d / hi * 254);
}

static rgb_t from_xy(float x, float y)
{
    float X = x / fmaxf(y, 0.001f), Z = (1 - x - y) / fmaxf(y, 0.001f);
    float c[3] = { 3.2406f * X - 1.5372f - 0.4986f * Z, -0.9689f * X + 1.8758f + 0.0415f * Z, 0.0557f * X - 0.2040f + 1.0570f * Z };
    float top = fmaxf(fmaxf(c[0], c[1]), fmaxf(c[2], 0.001f));
    for (float &v : c) {
        v = fmaxf(v / top, 0);
        v = v <= 0.0031308f ? 12.92f * v : 1.055f * powf(v, 1 / 2.4f) - 0.055f;
    }
    return { byte(c[0]), byte(c[1]), byte(c[2]) };
}

static rgb_t from_mireds(int m)
{
    float t = 1000.0f / fminf(fmaxf(m, 100), 600), x, y;    /* thousands of kelvin; Kim's fit to the glow of a hot body */
    float i = 1 / t;
    x = t < 4 ? -0.2661239f * i * i * i - 0.2343589f * i * i + 0.8776956f * i + 0.179910f
              : -3.0258469f * i * i * i + 2.1070379f * i * i + 0.2226347f * i + 0.240390f;
    y = t < 2.222f ? -1.1063814f * x * x * x - 1.34811020f * x * x + 2.18555832f * x - 0.20219683f
        : t < 4 ? -0.9549476f * x * x * x - 1.37418593f * x * x + 2.09137015f * x - 0.16748867f
                : 3.0817580f * x * x * x - 5.87338670f * x * x + 3.75112997f * x - 0.37001483f;
    return from_xy(x, y);
}

/* ---- light */
typedef struct { bool on; int level; rgb_t c; } shown_t;
static shown_t seen;                                         /* what Matter and the table last agreed on */
static int hue, sat, cx, cy, mireds;
static int64_t dimmed;                                      /* when Matter last moved the dimmer, until it is saved */

static shown_t table(void)
{
    led_t l = led_get();
    float v = led_dimmer() * (led_from_pattern() ? 1 : l.bright);
    return { led_lit(), (int)fmaxf(1, lroundf(v * 254)), { l.r, l.g, l.b } };
}

/* By hand, the dimmer and the light's own brightness are two knobs for one thing: put it all on the dimmer. */
static void one_knob(led_t *l) { l->bright = 1; }

static void paint(rgb_t c)
{
    led_t l = led_get();
    if (!led_from_pattern()) led_dim_now(led_dimmer() * l.bright);
    one_knob(&l);
    l.r = c.r; l.g = c.g; l.b = c.b;
    if (l.mode == L_OFF) l.mode = L_SOLID;
    bool lit = led_lit();
    led_set(&l);
    led_power(lit);                                         /* a color alone doesn't switch it on */
}

static esp_err_t changed(attribute::callback_type_t type, uint16_t at, uint32_t cluster, uint32_t attr, esp_matter_attr_val_t *v, void *)
{
    if (type != attribute::POST_UPDATE || at != ep || !started || ours) {
        return ESP_OK;
    }
    if (cluster == OnOff::Id && attr == OnOff::Attributes::OnOff::Id) {
        led_power(v->val.b);
    } else if (cluster == LevelControl::Id && attr == LevelControl::Attributes::CurrentLevel::Id) {
        if (v->val.u8 == 0xff) return ESP_OK;         /* null: not known */
        if (!led_from_pattern()) {
            bool lit = led_lit();
            led_t l = led_get();
            one_knob(&l);
            led_set(&l);
            led_power(lit);
        }
        led_dim_now(v->val.u8 / 254.0f);
        dimmed = esp_timer_get_time();
    } else if (cluster == ColorControl::Id) {
        using namespace ColorControl::Attributes;
        if (attr == CurrentHue::Id) hue = v->val.u8;
        else if (attr == CurrentSaturation::Id) sat = v->val.u8;
        else if (attr == CurrentX::Id) cx = v->val.u16;
        else if (attr == CurrentY::Id) cy = v->val.u16;
        else if (attr == ColorTemperatureMireds::Id) mireds = v->val.u16;
        else return ESP_OK;
        paint(attr == CurrentHue::Id || attr == CurrentSaturation::Id ? from_hs(hue, sat)
              : attr == ColorTemperatureMireds::Id ? from_mireds(mireds) : from_xy(cx / 65536.0f, cy / 65536.0f));
        dimmed = esp_timer_get_time();
    } else {
        return ESP_OK;
    }
    seen = table();
    return ESP_OK;
}

static void tell(uint32_t cluster, uint32_t attr, esp_matter_attr_val_t v)
{
    esp_err_t e = attribute::update(ep, cluster, attr, &v);
    if (e != ESP_OK) ESP_LOGW(TAG, "cluster %lu attribute %lu: %s", (unsigned long)cluster, (unsigned long)attr, esp_err_to_name(e));
}

/* Changes made on the page, by a program or by a drawing go to Matter within half a second. */
static void follow(void *)
{
    for (bool first = true;; first = false) {
        {
            lock::ScopedChipStackLock l(portMAX_DELAY);
            shown_t t = table();
            ours = true;
            if (first || t.on != seen.on) tell(OnOff::Id, OnOff::Attributes::OnOff::Id, esp_matter_bool(t.on));
            if (first || t.level != seen.level) {
                tell(LevelControl::Id, LevelControl::Attributes::CurrentLevel::Id, esp_matter_nullable_uint8(t.level));
            }
            if (first || memcmp(&t.c, &seen.c, sizeof t.c)) {
                using namespace ColorControl::Attributes;
                to_hs(t.c, &hue, &sat);
                tell(ColorControl::Id, CurrentHue::Id, esp_matter_uint8(hue));
                tell(ColorControl::Id, CurrentSaturation::Id, esp_matter_uint8(sat));
                tell(ColorControl::Id, ColorMode::Id, esp_matter_enum8(0));
                tell(ColorControl::Id, EnhancedColorMode::Id, esp_matter_enum8(0));
            }
            seen = t;
            ours = false;
            if (dimmed && esp_timer_get_time() - dimmed > 3000000) {        /* once it rests, so a slow fade is one save */
                dimmed = 0;
                led_dim(led_dimmer());
            }
        }
        vTaskDelay(pdMS_TO_TICKS(500));
    }
}

static esp_err_t identify(identification::callback_type_t, uint16_t, uint8_t, uint8_t, void *) { return ESP_OK; }
static void happened(const DeviceLayer::ChipDeviceEvent *, intptr_t) {}

/* Matter's own network code only knows wired cards, so it hears about a new address from here. */
static void address(void *, esp_event_base_t, int32_t id, void *)
{
    DeviceLayer::ChipDeviceEvent e = {};
    e.Type = DeviceLayer::DeviceEventType::kInterfaceIpAddressChanged;
    e.InterfaceIpAddressChanged.Type = id == IP_EVENT_GOT_IP6 ? DeviceLayer::InterfaceIpChangeType::kIpV6_Assigned : DeviceLayer::InterfaceIpChangeType::kIpV4_Assigned;
    (void)DeviceLayer::PlatformMgr().PostEvent(&e);
}

extern "C" void matter_start(void)
{
    set_custom_commissionable_data_provider(&pairing);
    node::config_t n;
    strlcpy(n.root_node.basic_information.node_label, "Sand table", sizeof n.root_node.basic_information.node_label);
    node_t *node = node::create(&n, changed, identify);
    endpoint::extended_color_light::config_t c;
    c.color_control_color_temperature.color_temp_physical_min_mireds = 153;
    c.color_control_color_temperature.color_temp_physical_max_mireds = 500;
    endpoint_t *e = node ? endpoint::extended_color_light::create(node, &c, ENDPOINT_FLAG_NONE, nullptr) : nullptr;
    if (!e) {
        ESP_LOGE(TAG, "no memory for the light");
        return;
    }
    ep = endpoint::get_id(e);
    cluster::color_control::feature::hue_saturation::config_t hs;
    cluster::color_control::feature::hue_saturation::add(cluster::get(e, ColorControl::Id), &hs);
    /* These change many times in a fade: save them once they rest. */
    attribute::set_deferred_persistence(attribute::get(ep, LevelControl::Id, LevelControl::Attributes::CurrentLevel::Id));
    for (uint32_t a : { ColorControl::Attributes::CurrentHue::Id, ColorControl::Attributes::CurrentSaturation::Id, ColorControl::Attributes::CurrentX::Id,
                        ColorControl::Attributes::CurrentY::Id, ColorControl::Attributes::ColorTemperatureMireds::Id }) {
        attribute::set_deferred_persistence(attribute::get(ep, ColorControl::Id, a));
    }
    esp_err_t err = esp_matter::start(happened);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "did not start: %s", esp_err_to_name(err));
        return;
    }
    esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, address, nullptr);
    esp_event_handler_register(IP_EVENT, IP_EVENT_GOT_IP6, address, nullptr);
    started = true;
    xTaskCreatePinnedToCore(follow, "matter", 6144, nullptr, 2, nullptr, 0);
    nvs_stats_t s = {};
    nvs_get_stats(nullptr, &s);
    ESP_LOGI(TAG, "ready, paired with %u; settings use %u of %u places", (unsigned)Server::GetInstance().GetFabricTable().FabricCount(),
             (unsigned)s.used_entries, (unsigned)s.total_entries);
}
