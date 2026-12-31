#!/usr/bin/env bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# Put the stock firmware back: writes the WHOLE 16 MB backup over the table's flash, then compares it.
# WRITES TO THE TABLE. Usage: tools/restore_stock.sh /dev/cu.XXXX
# It takes the newest verified backup, the one with the latest patterns. OASIS_BACKUP picks another.
# If it stops half way, run it again: the chip's own loader cannot be overwritten, so it always answers.
set -euo pipefail
. "$(dirname "$0")/lib.sh"
IMG="${OASIS_BACKUP:-$(ls "$HOME"/oasis-firmware/oasis-mini-STOCK-16MB-*.bin.md5 | sort | tail -1 | sed 's/\.md5$//')}"
MD5=$(cat "$IMG.md5")
PORT="${1:?give the serial port, for example /dev/cu.usbserial-10}"
[ "$(md5of "$IMG")" = "$MD5" ] || { echo "!! $IMG is not the verified backup. Nothing written."; exit 1; }
echo "Backup: $IMG"
read -r -p "Overwrite the table on $PORT with stock firmware? Type RESTORE: " a
[ "$a" = RESTORE ] || { echo "Nothing written."; exit 1; }
E=(esptool --port "$PORT" --chip esp32s3 --baud "${OASIS_BAUD:-115200}" --before default-reset)
"${E[@]}" --after no-reset write-flash --flash-mode keep --flash-freq keep --flash-size keep 0x0 "$IMG"
"${E[@]}" --after no-reset verify-flash 0x0 "$IMG"       # before stock starts and changes its settings
"${E[@]}" --after hard-reset flash-id > /dev/null
echo "Stock is back, and every byte matched."
