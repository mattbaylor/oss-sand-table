#!/usr/bin/env bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# READ-ONLY full-flash dump of the Oasis Mini — for the backout image AND the
# firmware study. This NEVER writes to the table: only flash-id, get-security-info,
# read-flash and (local) image-info are used. No write-flash anywhere in here.
#
# The table must be connected to this computer over USB. Reading the flash reboots the
# chip into its download (bootloader) mode, which STOPS any drawing; esptool resets
# it back to normal firmware when it's done. Run this only once a drawing has
# finished / you're OK interrupting it.
#
# Usage:  tools/dump_flash.sh [SERIAL_PORT]
#   (auto-detects a usbserial/wchusbserial port if you don't pass one)
#
# Output goes OUTSIDE the git repo (it contains the table's private key):
#   ~/oasis-firmware/   (override with OASIS_BACKUP_DIR)

set -u
. "$(dirname "$0")/lib.sh"

OUT="${OASIS_BACKUP_DIR:-$HOME/oasis-firmware}"
mkdir -p "$OUT"
STAMP="$(date +%Y%m%d-%H%M%S)"

PORT="${1:-}"
if [ -z "$PORT" ]; then
  PORT=$(first_port)
fi
if [ -z "$PORT" ]; then
  echo "!! No serial port found. Plug the table in, then pass the port explicitly:"
  echo "   $0 /dev/cu.XXXX   (on Linux /dev/ttyUSB0)"
  echo "   Ports currently present:"; ls /dev/cu.* /dev/ttyUSB* /dev/ttyACM* 2>/dev/null
  exit 1
fi
echo "Port:       $PORT"
echo "Backup dir: $OUT"
BAUD="${OASIS_BAUD:-460800}"
ESP="esptool --port $PORT --chip esp32s3 --baud $BAUD --before default-reset"
echo "Baud:       $BAUD"

echo
echo "== 1/5  chip + flash id (confirms ESP32-S3 and flash size) =="
if ! $ESP flash-id; then
  echo "!! Could not talk to the chip. Things to try:"
  echo "   - make sure it's a DATA USB cable, not charge-only"
  echo "   - re-seat the cable; try a different USB port"
  echo "   - a CH340 adapter may need a driver on a Mac; on Linux your user must be in the group dialout"
  exit 1
fi

# detect flash size (default 16 MB) from the flash-id output
SIZE_MB=$($ESP flash-id 2>/dev/null | grep -i "flash size" | grep -oiE '[0-9]+ ?MB' | grep -oE '[0-9]+' | head -1)
SIZE_MB="${SIZE_MB:-16}"
SIZE_BYTES=$(( SIZE_MB * 1024 * 1024 ))
printf '   -> reading %s MB (0x%x bytes)\n' "$SIZE_MB" "$SIZE_BYTES"

echo
echo "== 2/5  security fuses (secure boot + flash encryption MUST be OFF) =="
echo "   If either is ON, STOP — a plain re-flash may not restore cleanly and the"
echo "   whole backout plan changes. (WillyGarage's unit had both off; yours may differ.)"
esptool --port "$PORT" --chip esp32s3 get-security-info || \
  echo "   (get-security-info not available; the image-info in step 4 will reveal encryption instead)"

MAIN="$OUT/oasis-mini-STOCK-${SIZE_MB}MB-${STAMP}.bin"
VERIFY="$OUT/oasis-mini-STOCK-${SIZE_MB}MB-${STAMP}-verify.bin"

echo
echo "== 3/5  full read #1 -> $MAIN =="
$ESP read-flash 0 "$SIZE_BYTES" "$MAIN" || { echo "!! read #1 failed"; exit 1; }

echo
echo "== 4/5  full read #2 + compare (a good dump is reproducible) =="
$ESP read-flash 0 "$SIZE_BYTES" "$VERIFY" || { echo "!! read #2 failed"; exit 1; }
if cmp -s "$MAIN" "$VERIFY"; then
  echo "   IDENTICAL — good backup."
  rm -f "$VERIFY"
else
  echo "   !! The two reads DIFFER — do NOT trust this dump. Re-run (check the cable)."
  exit 1
fi

echo
echo "== 5/5  sanity-check the image + grab the partition table =="
echo "-- image-info (should report ESP32-S3 + valid segments, not garbage/encrypted):"
esptool image-info "$MAIN" 2>&1 | head -20 || true
echo "-- partition table (0x8000, 0x3000) -> $OUT/ptable-${STAMP}.bin:"
$ESP read-flash 0x8000 0x3000 "$OUT/ptable-${STAMP}.bin" && echo "   saved."

echo
echo "DONE. Backup: $MAIN"
echo "This file holds the table's private key — keep it local, never commit/share it."
echo "esptool has reset the table; it should be booting stock firmware now."
