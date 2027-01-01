#!/usr/bin/env bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# Put our firmware on the table: writes the WHOLE flash, stock's patterns and settings included, then compares it.
# WRITES TO THE TABLE. Go through BENCH.md first. Usage: tools/flash_ours.sh /dev/cu.XXXX table.bin
# OASIS_BACKUP_DIR is where it looks for today's backup, as in dump_flash_chunked.sh, for a table that already runs our firmware (BENCH.md, A7).
# STAY=1 leaves the chip waiting at the end, so our firmware doesn't start with nobody there. tools/listen.sh starts it.
set -euo pipefail
. "$(dirname "$0")/lib.sh"
PORT="${1:?give the serial port}"; IMG="${2:?give the image}"
[ "$(sizeof "$IMG")" = 16777216 ] || { echo "!! $IMG is not a 16 MB image. Nothing written."; exit 1; }
# Without a backup from today, stock's newest patterns would be gone for good.
B=$(find "${OASIS_BACKUP_DIR:-$HOME/oasis-firmware}" -maxdepth 1 -name 'oasis-mini-STOCK-16MB-*.bin.md5' -mmin -720 | sort | tail -1); B="${B%.md5}"
[ -n "$B" ] && [ "$(md5of "$B")" = "$(cat "$B.md5")" ] || { echo "!! No verified backup from the last 12 hours. Run STAY=1 tools/dump_flash_chunked.sh first. Nothing written."; exit 1; }
echo "Backup to go back to: $B"; echo "Writing: $IMG ($(md5of "$IMG"))"
read -r -p "Overwrite the table on $PORT with our firmware? Type FLASH: " a
[ "$a" = FLASH ] || { echo "Nothing written."; exit 1; }
E=(esptool --port "$PORT" --chip esp32s3 --baud "${OASIS_BAUD:-115200}" --before default-reset)
"${E[@]}" --after no-reset write-flash --flash-mode keep --flash-freq keep --flash-size keep 0x0 "$IMG"
"${E[@]}" --after no-reset verify-flash 0x0 "$IMG"
[ -n "${STAY:-}" ] && { echo "Every byte matched. The chip is waiting: our firmware has not started yet."; exit 0; }
"${E[@]}" --after hard-reset flash-id > /dev/null
echo "Our firmware is on, and every byte matched. The arm is locked. Go on with BENCH.md, B."
