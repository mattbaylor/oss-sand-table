/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-2.0-or-later */
/*
 * ESP32-S3 RMT (TX) and LEDC models for the Oasis harness. GPL-2.0-or-later.
 * Register facts: ESP-IDF v5.1.4 rmt_reg.h, rmt_ll.h, ledc_reg.h.
 * Events go to the file named by $OASIS_TRACE, one JSON object per line.
 *
 * Known simplifications: RMT RX, FIFO access, carrier and loop mode are not
 * modelled; LEDC fades jump to their end; LEDC timer counters read 0. If the
 * guest is late refilling RMT memory, transmission waits for it (real hardware
 * would send stale data).
 */
#include "qemu/osdep.h"
#include "qemu/log.h"
#include "qemu/module.h"
#include <math.h>
#include "hw/irq.h"
#include "hw/qdev-properties.h"
#include "hw/misc/esp32s3_oasis.h"

static FILE *trace_file(void)
{
    static FILE *f;
    static bool tried;
    if (!tried) {
        const char *p = getenv("OASIS_TRACE");
        tried = true;
        f = p ? fopen(p, "w") : NULL;
        if (f) {
            setvbuf(f, NULL, _IOLBF, 0);
        }
    }
    return f;
}

#define EMIT(...) do { FILE *f_ = trace_file(); \
    if (f_) { fprintf(f_, __VA_ARGS__); } } while (0)

static int64_t now_ns(void)
{
    return qemu_clock_get_ns(QEMU_CLOCK_VIRTUAL);
}

/* ---------------- RMT ---------------- */
/* Handshake log ($OASIS_RMT_DEBUG): last events before a frame ends. */
static struct { int64_t t; const char *w; uint32_t a, b; } rlog[64];
static unsigned rlogn;
static void rl(const char *w, uint32_t a, uint32_t b)
{
    rlog[rlogn % 64].t = now_ns();
    rlog[rlogn % 64].w = w;
    rlog[rlogn % 64].a = a;
    rlog[rlogn++ % 64].b = b;
}
static void rl_dump(void)
{
    if (getenv("OASIS_RMT_DEBUG")) {
        for (unsigned i = rlogn > 64 ? rlogn - 64 : 0; i < rlogn; i++) {
            EMIT("{\"dev\":\"rmtlog\",\"t\":%" PRId64 ",\"w\":\"%s\",\"a\":%u,"
                 "\"b\":%u}\n", rlog[i % 64].t, rlog[i % 64].w, rlog[i % 64].a,
                 rlog[i % 64].b);
        }
    }
}

#define CONF0(ch)   (0x20 / 4 + (ch))
#define INT_RAW     (0x70 / 4)
#define INT_ST      (0x74 / 4)
#define INT_ENA     (0x78 / 4)
#define INT_CLR     (0x7c / 4)
#define TX_LIM(ch)  (0xa0 / 4 + (ch))
#define SYS_CONF    (0xc0 / 4)
#define RMT_MEM_OFF 0x800
#define C0_TX_START BIT(0)
#define C0_RD_RST   BIT(1)
#define C0_CONTI    BIT(3)
#define C0_WRAP     BIT(4)
#define C0_TX_STOP  BIT(7)
/* start, rd_rst, apb_rst, stop, afifo_rst, conf_update: self-clearing */
#define C0_SELFCLR  (BIT(0) | BIT(1) | BIT(2) | BIT(7) | BIT(23) | BIT(24))

static void rmt_irq(S3RmtState *s)
{
    qemu_set_irq(s->irq, !!(s->regs[INT_RAW] & s->regs[INT_ENA]));
}

static void rmt_put_bit(S3RmtTx *t, bool bit)
{
    t->cur = (t->cur << 1) | bit;
    if (++t->nbits % 8 == 0) {
        g_byte_array_append(t->bytes, &t->cur, 1);
        t->cur = 0;
    }
}

/* Read up to one threshold's worth of items; schedule the event that ends it. */
static void rmt_chunk(S3RmtTx *t)
{
    S3RmtState *s = t->s;
    uint32_t c0 = s->regs[CONF0(t->ch)];
    unsigned len = MAX(extract32(c0, 16, 4), 1) * 48;
    unsigned lim = s->regs[TX_LIM(t->ch)] & 0x1ff;
    unsigned div = extract32(c0, 8, 8) ? extract32(c0, 8, 8) : 256;
    /* 80 MHz APB source assumed */
    uint64_t tick_ps = 12500ULL * (extract32(s->regs[SYS_CONF], 4, 8) + 1) * div;
    uint64_t ps = 0;

    if (!lim) {
        lim = len;
    }
    for (unsigned n = 0; n < lim; n++) {
        if (t->rd >= len) {
            if (!(c0 & C0_WRAP)) {
                t->ending = true;
                break;
            }
            t->rd = 0;
        }
        uint32_t it = s->mem[(t->ch * 48 + t->rd) % S3_RMT_MEM_WORDS];
        uint32_t d0 = it & 0x7fff, d1 = (it >> 16) & 0x7fff;
        if (!d0) {
            t->ending = true;
            break;
        }
        t->rd++;
        t->items++;
        ps += (d0 + d1) * tick_ps;
        if ((it & BIT(15)) && !(it & BIT(31)) && d1) {
            bool bit = d0 > d1;
            uint32_t ns = d0 * tick_ps / 1000;
            if (bit) {
                t->t1h_ns = ns;
            } else {
                t->t0h_ns = ns;
            }
            rmt_put_bit(t, bit);
        }
        if (!d1) {
            t->ending = true;
            break;
        }
    }
    timer_mod(t->timer, now_ns() + MAX(ps / 1000, 1000));
}

static void rmt_timer(void *opaque)
{
    S3RmtTx *t = opaque;
    S3RmtState *s = t->s;

    if (!t->active) {
        return;
    }
    if (t->ending) {
        t->active = false;
        g_autoptr(GString) hex = g_string_new(NULL);
        for (unsigned i = 0; i < t->bytes->len; i++) {
            g_string_append_printf(hex, "%02x", t->bytes->data[i]);
        }
        EMIT("{\"t\":%" PRId64 ",\"dev\":\"rmt\",\"ch\":%u,\"items\":%u,"
             "\"bits\":%u,\"t0h\":%u,\"t1h\":%u,\"late\":%u,\"bytes\":\"%s\"}\n", now_ns(),
             t->ch, t->items, t->nbits, t->t0h_ns, t->t1h_ns, t->late, hex->str);
        s->regs[INT_RAW] |= BIT(t->ch);
        rl("end", t->items, t->rd);
        if (t->items != 1032) {
            rl_dump();
        }
    } else {
        uint32_t thr = BIT(8 + t->ch);
        if (s->regs[INT_RAW] & s->regs[INT_ENA] & thr) {
            t->late++;
            timer_mod(t->timer, now_ns() + 5000);   /* refill still pending */
            return;
        }
        /* The next words should have been written since the last event. Emulated code
         * can be far slower than the chip, so hold the wire for up to 2 ms ($OASIS_HOLD_MS)
         * rather than send stale words. A real chip would send them: see "late" in the trace. */
        static int64_t hold;
        if (!hold) {
            const char *h = getenv("OASIS_HOLD_MS");
            hold = (h && atoi(h) > 0 ? atoi(h) : 2) * 1000000LL;
        }
        int64_t now = now_ns();
        if (t->thr_at && now - t->thr_at < hold &&
            t->wrote < (s->regs[TX_LIM(t->ch)] & 0x1ff)) {
            t->late++;
            timer_mod(t->timer, now + 5000);
            return;
        }
        t->thr_at = now;
        t->wrote = 0;
        s->regs[INT_RAW] |= thr;
        rl("thr", t->items, t->rd);
        rmt_chunk(t);
    }
    rmt_irq(s);
}

static uint64_t rmt_read(void *opaque, hwaddr a, unsigned size)
{
    S3RmtState *s = opaque;
    if (a >= RMT_MEM_OFF && a < RMT_MEM_OFF + sizeof(s->mem)) {
        return s->mem[(a - RMT_MEM_OFF) / 4];
    }
    if (a >= sizeof(s->regs)) {
        return 0;
    }
    if (a / 4 == INT_ST) {
        return s->regs[INT_RAW] & s->regs[INT_ENA];
    }
    return s->regs[a / 4];
}

static void rmt_write(void *opaque, hwaddr a, uint64_t v, unsigned size)
{
    S3RmtState *s = opaque;
    unsigned r = a / 4;

    if (a >= RMT_MEM_OFF && a < RMT_MEM_OFF + sizeof(s->mem)) {
        s->mem[(a - RMT_MEM_OFF) / 4] = v;
        unsigned w = (a - RMT_MEM_OFF) / 4;
        for (int i = 0; i < S3_RMT_TX_CH; i++) {
            unsigned len = MAX(extract32(s->regs[CONF0(i)], 16, 4), 1) * 48;
            if (w >= i * 48 && w < i * 48 + len) {
                s->tx[i].wrote += v & 0x7fff ? 1 : S3_RMT_MEM_WORDS;
            }
        }
        if (w % 24 == 0 || !(v & 0x7fff)) {
            rl("mem", w, v);
        }
        return;
    }
    if (a >= sizeof(s->regs)) {
        return;
    }
    if (r < 8) {
        qemu_log_mask(LOG_UNIMP, "s3.rmt: FIFO write ch%u\n", r);
    } else if (r >= CONF0(0) && r < CONF0(S3_RMT_TX_CH)) {
        S3RmtTx *t = &s->tx[r - CONF0(0)];
        s->regs[r] = v & ~C0_SELFCLR;
        if (v & C0_TX_STOP) {
            t->active = false;
            timer_del(t->timer);
        }
        if ((v & C0_RD_RST) && !t->active) {
            t->rd = 0;
        }
        if ((v & C0_TX_START) && !t->active) {
            if (v & C0_CONTI) {
                qemu_log_mask(LOG_UNIMP, "s3.rmt: loop mode, sent once\n");
            }
            t->active = true;
            rl("start", t->rd, s->regs[INT_RAW]);
            t->ending = false;
            t->items = t->nbits = t->cur = 0;
            t->thr_at = 0;
            t->late = 0;
            t->t0h_ns = t->t1h_ns = 0;
            g_byte_array_set_size(t->bytes, 0);
            rmt_chunk(t);
        }
    } else if (r == INT_CLR) {
        s->regs[INT_RAW] &= ~v;
        rl("clr", v, s->regs[INT_RAW]);
        rmt_irq(s);
    } else if (r != INT_RAW && r != INT_ST) {
        s->regs[r] = v;
        rmt_irq(s);
    }
}

static const MemoryRegionOps rmt_ops = {
    .read = rmt_read, .write = rmt_write, .endianness = DEVICE_LITTLE_ENDIAN,
    .impl = { .min_access_size = 4, .max_access_size = 4 },
};

static void rmt_reset(DeviceState *dev)
{
    S3RmtState *s = S3_RMT(dev);
    memset(s->regs, 0, sizeof(s->regs));
    s->regs[SYS_CONF] = 0x05000010;
    for (int i = 0; i < S3_RMT_TX_CH; i++) {
        s->regs[CONF0(i)] = 0x00710200;
        s->regs[TX_LIM(i)] = 0x80;
        s->tx[i].active = false;
        s->tx[i].rd = 0;
        timer_del(s->tx[i].timer);
    }
    qemu_set_irq(s->irq, 0);
}

static void rmt_init(Object *obj)
{
    S3RmtState *s = S3_RMT(obj);
    memory_region_init_io(&s->iomem, obj, &rmt_ops, s, TYPE_S3_RMT, 0x1000);
    sysbus_init_mmio(SYS_BUS_DEVICE(obj), &s->iomem);
    sysbus_init_irq(SYS_BUS_DEVICE(obj), &s->irq);
    for (int i = 0; i < S3_RMT_TX_CH; i++) {
        s->tx[i].s = s;
        s->tx[i].ch = i;
        s->tx[i].bytes = g_byte_array_new();
        s->tx[i].timer = timer_new_ns(QEMU_CLOCK_VIRTUAL, rmt_timer, &s->tx[i]);
    }
}

static void rmt_class_init(ObjectClass *k, void *d)
{
    device_class_set_legacy_reset(DEVICE_CLASS(k), rmt_reset);
}

/* ---------------- LEDC ---------------- */
#define L_INT_RAW (0xc0 / 4)
#define L_INT_ST  (0xc4 / 4)
#define L_INT_ENA (0xc8 / 4)
#define L_INT_CLR (0xcc / 4)

static void ledc_irq(S3LedcState *s)
{
    qemu_set_irq(s->irq, !!(s->regs[L_INT_RAW] & s->regs[L_INT_ENA]));
}

static uint64_t ledc_read(void *opaque, hwaddr a, unsigned size)
{
    S3LedcState *s = opaque;
    unsigned r = a / 4;
    if (a >= sizeof(s->regs)) {
        return 0;
    }
    if (r < 40 && r % 5 == 4) {
        return s->duty_r[r / 5];
    }
    if (r == L_INT_ST) {
        return s->regs[L_INT_RAW] & s->regs[L_INT_ENA];
    }
    return s->regs[r];
}

/*
 * $OASIS_SKIP="addr:bytes,...": make a flash function return at once, for calls
 * into hardware QEMU lacks. bytes = its first 3 bytes in hex (the ENTRY), checked
 * so nothing else mapped there is touched. Changes the mapped copy of the 64 KB
 * page only, never the flash image.
 */
void oasis_page_loaded(uint32_t virt, uint8_t *data)
{
    const char *e = getenv("OASIS_SKIP");
    while (e && *e) {
        unsigned a, b0, b1, b2;
        if (sscanf(e, "%x:%2x%2x%2x", &a, &b0, &b1, &b2) == 4 &&
            (a & 0x1ffffff) >> 16 == virt >> 16) {
            uint8_t *f = data + (a & 0xffff);
            /* The first mapping is the bootloader checking the image's hash. A
             * change there makes it boot the other OTA slot, so wait for the next. */
            static int seen;
            if (f[0] == b0 && f[1] == b1 && f[2] == b2 && seen++) {
                f[3] = 0x1d;            /* retw.n */
                f[4] = 0xf0;
                EMIT("{\"t\":%" PRId64 ",\"dev\":\"skip\",\"fn\":\"%08x\"}\n", now_ns(), a);
            }
        }
        e = strchr(e, ',');
        e = e ? e + 1 : NULL;
    }
}

/*
 * Virtual mechanism. Each motor uses four LEDC channels (two per coil, one per
 * direction). The coil vector's angle gives the electrical phase; unwrapping
 * it gives position in full steps (a quarter turn of phase = 1 full step).
 */
static double motor_pos[2], motor_ph[2];
static bool motor_on[2];
static double fold0 = 2000;
/* $OASIS_TABLE="SWITCH:CATCH:PLAY", full steps: how far past folded the elbow switches the sensor off and where its catch is, and how far the
 * elbow's motor turns before the elbow follows when it turns back. */
static double lets_go = 460, catch_at = 494, play;
/* $OASIS_FAULT breaks the mechanism on purpose: swap (motors crossed), rev0/rev1 (turns backwards),
 * jam0:N/jam1:N (stops turning after N full steps), sensor0/sensor1 (stuck low/high), lean:N (the elbow switches the sensor N steps earlier
 * when the shoulder came to its mark forwards; a real table's first setups differed by 17 and 19 steps, for a reason nobody knows yet),
 * late:N (from the third time on that the elbow switches the sensor off, it does so N steps further in: in the short setup that is its own homing). */
static const char *broken(const char *what)
{
    static const char *f;
    if (!f) {
        f = getenv("OASIS_FAULT") ? getenv("OASIS_FAULT") : "";
    }
    return g_str_has_prefix(f, what) ? f + strlen(what) : NULL;
}

/* The elbow's angle from folded: motor 1 less the 1/5 of motor 0 that its belt picks up, and less the play. */
static double elbow_now(void)
{
    static double e;
    static bool init;
    if (!init) {
        const char *h = getenv("OASIS_HOME"), *b = getenv("OASIS_TABLE");
        if (h) {
            sscanf(h, "%*f:%*f:%lf", &fold0);
        }
        if (b) {
            sscanf(b, "%lf:%lf:%lf", &lets_go, &catch_at, &play);
        }
        e = fold0;
        init = true;
    }
    double m = motor_pos[1] - motor_pos[0] / 5 + fold0;
    e = m > e + play / 2 ? m - play / 2 : m < e - play / 2 ? m + play / 2 : e;
    return e;
}

/* $OASIS_THIN=1: tell only every four steps, each new furthest place in, and coils switched off. A half-hour run would fill gigabytes. */
static bool worth_telling(unsigned m)
{
    static double said[2], deepest;
    static int thin = -1;
    double e = elbow_now();
    if (thin < 0) {
        thin = getenv("OASIS_THIN") != NULL;
    }
    if (thin && motor_on[m] && fabs(motor_pos[0] - said[0]) < 4 && fabs(motor_pos[1] - said[1]) < 4 && e > deepest - 0.5) {
        return false;
    }
    said[0] = motor_pos[0];
    said[1] = motor_pos[1];
    deepest = fmin(deepest, e);
    return true;
}

static void motor_update(S3LedcState *s, unsigned ch)
{
    static double total[2];
    double d[4];
    unsigned m = broken("swap") ? !ch : ch;
    for (int i = 0; i < 4; i++) {
        d[i] = s->duty_r[ch * 4 + i] >> 4;
    }
    double a = d[0] - d[1], b = d[2] - d[3];
    if (a * a + b * b < 100) {
        motor_on[m] = false;            /* coils off: rotor stays put */
        return;
    }
    /* The coils are set one after the other, so as they go off and on the field swings to one side and back, and the rotor with it. Also when they come on
     * again it turns to the nearest place that fits. Until 2027-01-01 it was taken to be there already, which moved it one step further each time. */
    static bool begun[2];
    double ph = atan2(b, a) / (M_PI / 2);
    if (begun[m]) {
        double dl = ph - motor_ph[m];
        dl -= 4 * rint(dl / 4);
        if (broken(m ? "rev1" : "rev0")) {
            dl = -dl;
        }
        total[m] += fabs(dl);
        const char *jam = broken(m ? "jam1:" : "jam0:");
        static bool said;
        if (!jam || total[m] < atof(jam)) {
            motor_pos[m] += dl;
        } else if (!said) {
            said = true;
            EMIT("{\"t\":%" PRId64 ",\"dev\":\"jam\",\"motor\":%u}\n", now_ns(), m);
        }
    }
    motor_ph[m] = ph;
    motor_on[m] = begun[m] = true;
    static bool caught;
    double e = elbow_now();
    e -= 10240 * floor((e + 2560) / 10240);
    if (e < -catch_at && !caught) {
        EMIT("{\"t\":%" PRId64 ",\"dev\":\"catch\",\"elbow\":%.0f}\n", now_ns(), e);
    }
    caught = e < -catch_at;
}

/*
 * Input pins. Everything sits at an idle level ($OASIS_PINS for GPIO0-31,
 * $OASIS_PINS1 for GPIO32-48, hex) except the home sensor on GPIO13.
 * The one pin serves both joints: high only while the shoulder is in its window AND the elbow is
 * not folded more than 460 steps past the centre: measured on the real table, 2026-12-29. $OASIS_TABLE sets another.
 * $OASIS_HOME="C0:W0:F", full steps: centre and half width of the shoulder's window, and how far
 * the elbow joint starts from folded (above 0 = the side drawings use). A joint turn is 10240;
 * the elbow joint is motor 1 less the 1/5 of motor 0 that its belt picks up. The width is
 * WillyGarage's measurement (178); C0 and F are made up.
 * WillyGarage's files put the catch 494 or 547 steps past the centre: going to the nearer one is reported.
 */
/* Which pin carries which signal, and the plain outputs, as the firmware sets them. */
void oasis_gpio_out(hwaddr addr, uint64_t v)
{
    if (addr >= 0x554 && addr < 0x554 + 49 * 4) {
        EMIT("{\"t\":%" PRId64 ",\"dev\":\"route\",\"pin\":%d,\"sig\":%d}\n", now_ns(), (int)(addr - 0x554) / 4, (int)(v & 0x1ff));
    } else if (addr >= 4 && addr <= 0x18) {
        EMIT("{\"t\":%" PRId64 ",\"dev\":\"out\",\"reg\":%d,\"v\":%u}\n", now_ns(), (int)addr, (unsigned)v);
    }
}

uint64_t oasis_gpio_in(hwaddr addr)
{
    static bool init;
    static uint32_t idle = 0xffffffff, idle1 = 0xffffffff;
    static double c0 = 1500, w0 = 89;
    const double rev = 10240;
    static int last = -1;
    if (!init) {
        const char *e = getenv("OASIS_PINS"), *e1 = getenv("OASIS_PINS1");
        const char *h = getenv("OASIS_HOME");
        idle = e ? strtoul(e, NULL, 16) : idle;
        idle1 = e1 ? strtoul(e1, NULL, 16) : idle1;
        if (h) {
            sscanf(h, "%lf:%lf:%lf", &c0, &w0, &fold0);
        }
        init = true;
    }
    if (addr != 0x3c) {
        /* the button (GPIO37) is down while the file $OASIS_BUTTON exists */
        const char *b = getenv("OASIS_BUTTON");
        return b && !access(b, F_OK) ? idle1 & ~BIT(5) : idle1;
    }
    double s = motor_pos[0] - c0, e = elbow_now();
    s -= rev * rint(s / rev);
    e -= rev * floor((e + 2560) / rev);         /* -90 to 270 degrees from folded */
    static double came, way;
    way = motor_pos[0] > came + 5 ? 1 : motor_pos[0] < came - 5 ? 0 : way;
    came = fabs(motor_pos[0] - came) > 5 ? motor_pos[0] : came;
    const char *lean = broken("lean:"), *late = broken("late:");
    static int times;                   /* it went in and came back out again */
    static bool was_in;
    double at = -lets_go + (lean ? way * atof(lean) : 0) - (late && times >= 2 ? atof(late) : 0);
    bool in = fabs(s) <= w0 && e < at;
    times += was_in && e > at + 200;
    was_in = in || (was_in && e <= at + 200);
    int on = fabs(s) <= w0 && (!in || broken("elbowblind"));
    on = broken("sensor0") ? 0 : broken("sensor1") ? 1 : on;
    if (on != last) {
        EMIT("{\"t\":%" PRId64 ",\"dev\":\"home\",\"level\":%d,\"p0\":%.2f,"
             "\"p1\":%.2f}\n", now_ns(), on, motor_pos[0], motor_pos[1]);
        last = on;
    }
    return on ? idle | BIT(13) : idle & ~BIT(13);
}

static void ledc_write(void *opaque, hwaddr a, uint64_t v, unsigned size)
{
    S3LedcState *s = opaque;
    unsigned r = a / 4;
    if (a >= sizeof(s->regs)) {
        return;
    }
    if (r < 40) {
        unsigned ch = r / 5, f = r % 5;
        uint32_t *c = &s->regs[ch * 5];
        if (f == 4) {
            return;
        }
        s->regs[r] = v;
        if (f == 0 && (v & BIT(4))) {               /* para_up: latch */
            uint32_t c1 = c[3], step = extract32(c1, 0, 10) *
                                       extract32(c1, 20, 10) * 16;
            uint32_t duty = c[2];
            c[0] &= ~BIT(4);
            if (c1 & BIT(31)) {                     /* duty_start */
                duty = (c1 & BIT(30)) ? duty + step : duty - step;
                c[3] &= ~BIT(31);
                s->regs[L_INT_RAW] |= BIT(4 + ch);
                s->duty_r[ch] = duty;
                motor_update(s, ch / 4);
                ledc_irq(s);
            }
            if (worth_telling(ch / 4)) {
                EMIT("{\"t\":%" PRId64 ",\"dev\":\"ledc\",\"ch\":%u,\"duty\":%u,"
                     "\"res\":%u,\"p0\":%.2f,\"p1\":%.2f,\"e\":%.2f}\n", now_ns(), ch,
                     s->duty_r[ch] >> 4, s->regs[0xa0 / 4 + (v & 3) * 2] & 0xf,
                     motor_pos[0], motor_pos[1], elbow_now());
            }
        }
    } else if (r == L_INT_CLR) {
        s->regs[L_INT_RAW] &= ~v;
        ledc_irq(s);
    } else if (r != L_INT_RAW && r != L_INT_ST) {
        s->regs[r] = v;
        if (r >= 0xa0 / 4 && r < 0xc0 / 4 && !((r - 0xa0 / 4) & 1)) {
            s->regs[r] &= ~BIT(25);                 /* timer para_up */
        }
        ledc_irq(s);
    }
}

static const MemoryRegionOps ledc_ops = {
    .read = ledc_read, .write = ledc_write, .endianness = DEVICE_LITTLE_ENDIAN,
    .impl = { .min_access_size = 4, .max_access_size = 4 },
};

static void ledc_reset(DeviceState *dev)
{
    S3LedcState *s = S3_LEDC(dev);
    memset(s->regs, 0, sizeof(s->regs));
    memset(s->duty_r, 0, sizeof(s->duty_r));
    qemu_set_irq(s->irq, 0);
}

static void ledc_init(Object *obj)
{
    S3LedcState *s = S3_LEDC(obj);
    memory_region_init_io(&s->iomem, obj, &ledc_ops, s, TYPE_S3_LEDC, 0x1000);
    sysbus_init_mmio(SYS_BUS_DEVICE(obj), &s->iomem);
    sysbus_init_irq(SYS_BUS_DEVICE(obj), &s->irq);
}

static void ledc_class_init(ObjectClass *k, void *d)
{
    device_class_set_legacy_reset(DEVICE_CLASS(k), ledc_reset);
}

/* ---------------- ready bits ----------------
 * Undocumented analog/radio registers that boot code polls. Reads return the
 * listed bits set; nothing behind them is modelled. $OASIS_READY adds more,
 * as addr:value[,addr:value...] in hex. */
uint64_t oasis_ready_bits(hwaddr addr)
{
    static struct { hwaddr a; uint32_t v; } tab[64] = {
        { 0x6000e050, 7u << 24 },   /* ROM 0x40036a41 */
        { 0x6000e04c, 1u << 24 },   /* start-up code waits for it */
        { 0x60008850, 0x178 },      /* temperature sensor: ready + fixed raw value */
        { 0x60006174, 1u << 16 },   /* ROM 0x40036601, radio calibration */
        { 0x60033d14, 1u << 0 },    /* WiFi MAC setup waits for it */
    };
    static unsigned n;
    if (!n) {
        const char *e = getenv("OASIS_READY");
        n = 5;
        while (e && *e && n < 64) {
            char *q;
            tab[n].a = strtoull(e, &q, 16);
            if (*q != ':') {
                break;
            }
            tab[n++].v = strtoul(q + 1, &q, 16);
            e = *q == ',' ? q + 1 : NULL;
        }
    }
    uint32_t v = 0;
    for (unsigned i = 0; i < n; i++) {
        if (tab[i].a == addr) {
            v |= tab[i].v;
        }
    }
    return v;
}

static const TypeInfo oasis_types[] = {
    { .name = TYPE_S3_RMT, .parent = TYPE_SYS_BUS_DEVICE,
      .instance_size = sizeof(S3RmtState), .instance_init = rmt_init,
      .class_init = rmt_class_init },
    { .name = TYPE_S3_LEDC, .parent = TYPE_SYS_BUS_DEVICE,
      .instance_size = sizeof(S3LedcState), .instance_init = ledc_init,
      .class_init = ledc_class_init },
};
DEFINE_TYPES(oasis_types)
