# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-2.0-or-later
"""Install the Oasis devices into an esp-qemu checkout: python3 apply.py <src>. Safe to rerun."""
import pathlib, shutil, sys
here, src = pathlib.Path(__file__).parent, pathlib.Path(sys.argv[1])
shutil.copy(here / "esp32s3_oasis.c", src / "hw/misc/")
shutil.copy(here / "esp32s3_oasis.h", src / "include/hw/misc/")
def sub(path, pairs):
    p = src / path; t = p.read_text()
    if "oasis" in t: return
    for old, new in pairs:
        assert t.count(old) == 1, (path, old, t.count(old)); t = t.replace(old, new)
    p.write_text(t)
sub("hw/misc/meson.build", [("  'esp32s3_rng.c',\n", "  'esp32s3_rng.c',\n  'esp32s3_oasis.c',\n")])
dev = lambda n, b: f"""    {{
        qdev_realize(DEVICE(&ss->{n}), &ss->periph_bus, &error_fatal);
        esp32s3_soc_add_periph_device(sys_mem, &ss->{n}, DR_REG_{b}_BASE);
        sysbus_connect_irq(SYS_BUS_DEVICE(&ss->{n}), 0,
                           qdev_get_gpio_in(intmatrix_dev, ETS_{b}_INTR_SOURCE));
    }}
"""
sub("hw/xtensa/esp32s3.c", [
 ('#include "hw/gpio/esp32s3_gpio.h"\n', '#include "hw/gpio/esp32s3_gpio.h"\n#include "hw/misc/esp32s3_oasis.h"\n'),
 ("    ESP32S3GPIOState gpio;\n", "    ESP32S3GPIOState gpio;\n    S3RmtState rmt;\n    S3LedcState ledc;\n"),
 ('    object_initialize_child(OBJECT(ss), "rng", &ss->rng, TYPE_ESP32S3_RNG);\n',
  '    object_initialize_child(OBJECT(ss), "rng", &ss->rng, TYPE_ESP32S3_RNG);\n'
  '    object_initialize_child(OBJECT(ss), "rmt", &ss->rmt, TYPE_S3_RMT);\n'
  '    object_initialize_child(OBJECT(ss), "ledc", &ss->ledc, TYPE_S3_LEDC);\n'),
 ('    esp32s3_soc_add_unimp_device(sys_mem, "esp32s3.rmt", DR_REG_RMT_BASE, 0x1000);\n', dev("rmt","RMT")+dev("ledc","LEDC")),
])

# Unmapped-IO reads fall back to the ready-bits table instead of a constant 0.
p = src / "hw/xtensa/esp32s3.c"; t = p.read_text()
if "oasis_ready_bits" not in t:
    t = t.replace("    if (ESP32S3_IO_START_ADDR + addr == 0x6000e050) {\n        return 7u << 24;\n    }\n", "")
    i = t.index("static uint64_t esp32s3_io_read"); j = t.index("    return 0;\n", i)
    p.write_text(t[:j] + "    return oasis_ready_bits(ESP32S3_IO_START_ADDR + addr);\n" + t[j + 14:])

# GPIO input registers (GPIO_IN 0x3c, GPIO_IN1 0x40) come from the virtual board.
p = src / "hw/gpio/esp32_gpio.c"; t = p.read_text()
if "oasis_gpio_in" not in t:
    t = t.replace('#include "hw/gpio/esp32_gpio.h"\n', '#include "hw/gpio/esp32_gpio.h"\n#include "hw/misc/esp32s3_oasis.h"\n', 1)
    old = "    if (addr == s->strap_offset) {\n        r = s->strap_mode;\n"
    assert t.count(old) == 1
    p.write_text(t.replace(old, old + "    } else if (addr == 0x3c || addr == 0x40) {\n        r = oasis_gpio_in(addr);\n"))

p = src / "hw/gpio/esp32_gpio.c"; t = p.read_text()
if "oasis_gpio_out" not in t:
    old = "    Esp32GpioState *s = ESP32_GPIO(opaque);\n\n    if (s->out_off && addr == s->out_off) {\n        s->gpio_out = (uint32_t)value;"
    assert t.count(old) == 1
    p.write_text(t.replace(old, old.replace("\n\n", "\n\n    oasis_gpio_out(addr, value);\n", 1)))

# Bluetooth exchange memory: plain RAM, no radio behind it.
p = src / "hw/xtensa/esp32s3.c"; t = p.read_text()
if "bt-em" not in t:
    old = "    /* GPIO realization */\n"
    assert t.count(old) == 1
    p.write_text(t.replace(old, """    {
        MemoryRegion *em = g_new(MemoryRegion, 1);
        memory_region_init_ram(em, NULL, "esp32s3.bt-em", 0x10000, &error_fatal);
        memory_region_add_subregion_overlap(sys_mem, 0x3fc00000, em, -1);
    }
""" + old))

# Skipped functions ($OASIS_SKIP) are changed as their flash page is mapped.
p = src / "hw/misc/esp32s3_cache.c"; t = p.read_text()
if "oasis_page_loaded" not in t:
    t = t.replace('#include "hw/misc/esp32s3_cache.h"\n', '#include "hw/misc/esp32s3_cache.h"\n#include "hw/misc/esp32s3_oasis.h"\n', 1)
    old = "        s->mmu[index].val = e.val;\n"
    assert t.count(old) == 1
    p.write_text(t.replace(old, """        if (!e.invalid && e.type == ESP32S3_MMU_TYPE_FLASH && s->flash_blk != NULL) {
            oasis_page_loaded(virtaddr, (uint8_t *)memory_region_get_ram_ptr(&s->flash_mr) + physical_address);
        }
""" + old))
