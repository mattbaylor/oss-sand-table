#!/usr/bin/env bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# READ-ONLY chunked full-flash dump of the Oasis Mini.
#
# Why chunked: this unit's USB-serial link is reliable for short reads but a
# single monolithic 16 MB read occasionally drops a byte mid-stream and aborts.
# We read in chunks with per-chunk retry, keeping the chip in DOWNLOAD mode the
# whole time (--before default-reset enters the bootloader, --after no-reset
# leaves it there) so the stock firmware never boots and never rewrites NVS —
# giving one consistent flash snapshot. At the end we boot stock firmware and
# verify the assembled image against the device's own MD5 (near-zero serial
# transfer, so it's fast and authoritative).
#
# This NEVER writes to the table. Only read-flash / verify-flash / flash-id.
#
# Usage:  tools/dump_flash_chunked.sh [SERIAL_PORT]      STAY=1 leaves the chip waiting at the end, so stock doesn't start before flashing
# Output (OUTSIDE git — holds the table's private key): ~/oasis-firmware/
set -u
umask 077
. "$(dirname "$0")/lib.sh"

OUT="${OASIS_BACKUP_DIR:-$HOME/oasis-firmware}"
mkdir -p "$OUT"
STAMP="$(date +%Y%m%d-%H%M%S)"
BAUD="${OASIS_BAUD:-115200}"
CHUNK="${OASIS_CHUNK:-$((512*1024))}"     # 0x80000
RETRIES="${OASIS_RETRIES:-6}"
SIZE_BYTES="${OASIS_SIZE:-$((16*1024*1024))}"

PORT="${1:-}"
if [ -z "$PORT" ]; then
  PORT=$(first_port)
fi
[ -z "$PORT" ] && { echo "!! No serial port. Pass it: $0 /dev/cu.XXXX"; exit 1; }

CHUNKDIR="$OUT/chunks-$STAMP"
mkdir -p "$CHUNKDIR"
MAIN="$OUT/oasis-mini-STOCK-16MB-${STAMP}.bin"

echo "Port:  $PORT   Baud: $BAUD   Chunk: $CHUNK   Total: $SIZE_BYTES"
echo "Out:   $MAIN"

read_chunk () {  # off len file  (download in, stay in download)
  esptool --port "$PORT" --chip esp32s3 --baud "$BAUD" \
    --before default-reset --after no-reset read-flash "$1" "$2" "$3" >/dev/null 2>&1
}

off=0; idx=0; fail=0
while [ "$off" -lt "$SIZE_BYTES" ]; do
  len=$CHUNK
  [ $((off + len)) -gt "$SIZE_BYTES" ] && len=$((SIZE_BYTES - off))
  cf="$CHUNKDIR/$(printf 'c%04d_%08x.bin' "$idx" "$off")"
  ok=0
  for try in $(seq 1 "$RETRIES"); do
    pkill -f "esptool.*$(basename "$PORT")" 2>/dev/null; sleep 2
    if read_chunk "$off" "$len" "$cf" && [ "$(sizeof "$cf")" = "$len" ]; then
      ok=1; break
    fi
    echo "   chunk $idx @ $(printf 0x%x "$off") try $try/$RETRIES failed; retrying"
  done
  if [ "$ok" -ne 1 ]; then
    echo "!! chunk $idx @ $(printf 0x%x "$off") FAILED after $RETRIES tries"; fail=1; break
  fi
  pct=$(( (off + len) * 100 / SIZE_BYTES ))
  echo "   chunk $idx ok  $(printf 0x%x "$off")+$(printf 0x%x "$len")  ${pct}%"
  off=$((off + len)); idx=$((idx + 1))
done

[ "$fail" -ne 0 ] && { echo "!! dump incomplete"; exit 1; }

echo "== assembling $idx chunks -> $MAIN =="
cat "$CHUNKDIR"/c*.bin > "$MAIN"
actual=$(sizeof "$MAIN")
echo "   assembled size: $actual (expected $SIZE_BYTES)"
[ "$actual" -ne "$SIZE_BYTES" ] && { echo "!! size mismatch"; exit 1; }
echo "   md5: $(md5of "$MAIN")"

echo "== verify against device MD5 (on-device, fast) =="
pkill -f "esptool.*$(basename "$PORT")" 2>/dev/null; sleep 2
if esptool --port "$PORT" --chip esp32s3 --baud "$BAUD" --before default-reset --after no-reset \
     verify-flash 0x0 "$MAIN" 2>&1 | tr '\r' '\n' | grep -qiE 'verification (successful|ok)|hash of data verified'; then
  echo "   VERIFY OK — image is bit-exact against flash."
  VEROK=1; md5of "$MAIN" > "$MAIN.md5"        # restore_stock.sh and flash_ours.sh accept only a backup that has this
else
  echo "   VERIFY: not a clean full match (may be NVS/state region drift). See note."
  VEROK=0
fi

if [ -n "${STAY:-}" ]; then echo "== the chip stays waiting; stock was not started =="; else
echo "== booting stock firmware (hard reset) =="
esptool --port "$PORT" --chip esp32s3 --baud "$BAUD" --before default-reset --after hard-reset flash-id >/dev/null 2>&1 \
  && echo "   reset issued." || echo "   (reset command returned nonzero; table may still boot on its own)"
fi

echo
echo "DONE. Backup: $MAIN  (VERIFY_OK=$VEROK)"
echo "Holds the table's private key — keep local, never commit/share."
rm -rf "$CHUNKDIR"
[ "$VEROK" = 1 ]
