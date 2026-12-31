/* Copyright (C) 2026 Matt Baylor
 * SPDX-License-Identifier: GPL-2.0-or-later */
/* ESP32-S3 RMT (TX) and LEDC models for the Oasis harness. GPL-2.0-or-later, as QEMU. */
#pragma once
#include "hw/sysbus.h"
#include "qom/object.h"
#include "qemu/timer.h"

#define TYPE_S3_RMT "misc.esp32s3.rmt"
OBJECT_DECLARE_SIMPLE_TYPE(S3RmtState, S3_RMT)
#define TYPE_S3_LEDC "misc.esp32s3.ledc"
OBJECT_DECLARE_SIMPLE_TYPE(S3LedcState, S3_LEDC)

#define S3_RMT_TX_CH 4
#define S3_RMT_MEM_WORDS (48 * 8)

typedef struct S3RmtTx {
    S3RmtState *s;
    QEMUTimer *timer;
    GByteArray *bytes;
    unsigned ch, rd, items, nbits;
    uint32_t t0h_ns, t1h_ns;
    uint8_t cur;
    bool active, ending;
    int64_t thr_at;                 /* last threshold event */
    unsigned wrote;                 /* refill words since then; an end marker counts as all */
    unsigned late;                  /* times the wire was held for a slow refill */
} S3RmtTx;

struct S3RmtState {
    SysBusDevice parent_obj;
    MemoryRegion iomem;
    qemu_irq irq;
    uint32_t regs[0x100 / 4];
    uint32_t mem[S3_RMT_MEM_WORDS];
    S3RmtTx tx[S3_RMT_TX_CH];
};

struct S3LedcState {
    SysBusDevice parent_obj;
    MemoryRegion iomem;
    qemu_irq irq;
    uint32_t regs[0x100 / 4];
    uint32_t duty_r[8];
};

uint64_t oasis_ready_bits(hwaddr addr);
uint64_t oasis_gpio_in(hwaddr addr);
void oasis_gpio_out(hwaddr addr, uint64_t v);
void oasis_page_loaded(uint32_t virt, uint8_t *data);
