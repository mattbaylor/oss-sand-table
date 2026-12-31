#!/bin/bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# Rehearse going back to stock, on the emulated table (VM, as root). The flash starts with OUR firmware; the
# flashing tool then writes the stock backup over it, as it would over USB. Nothing here touches the table.
set -u; R=/root/oasis; U=${HARNESS_HOME:-$(eval echo "~${SUDO_USER:-}")}; IMG=$R/rehearse.bin; umask 077
export HOME=$U; . $U/esp-idf/export.sh >/dev/null 2>&1
cp $U/fw-run/fw.bin $IMG; echo "before: $(cmp -s $IMG $R/stock-3.74.bin && echo SAME || echo different from the backup)"
$U/esp-qemu-src/build/qemu-system-xtensa -L $U/esp-qemu-src/pc-bios -machine esp32s3 -display none -drive file=$IMG,if=mtd,format=raw \
  -global driver=esp32s3.gpio,property=strap_mode,value=0x07 -nic none -serial tcp:127.0.0.1:5556,server,nowait -monitor none >/dev/null 2>&1 & Q=$!
sleep 2
python -m esptool --chip esp32s3 -p socket://127.0.0.1:5556 --before no_reset --after no_reset --no-stub \
  write_flash --flash_mode keep --flash_freq keep --flash_size keep 0 $R/stock-3.74.bin 2>&1 | tr "\r" "\n" | awk '!/Writing at/{print} /Writing at/&&++n%100==0{print}'
kill $Q; wait $Q 2>/dev/null
cmp $IMG $R/stock-3.74.bin && echo "after: every byte matches the backup"
