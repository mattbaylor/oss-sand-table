#!/bin/bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# Build our firmware for the emulated table, and run it (Linux; setup.sh builds the emulator).
#   fw.sh build            compile it, with ../../build.sh, and make a 16 MB image
#   fw.sh table            the same for a real table; runs nothing
#   fw.sh run <secs>       run it; HTTPS is on 127.0.0.1:8080 of this computer only, plain HTTP a thousand ports up
#   FW_RUN is where images and results go (else ~/fw-run), QEMU_DIR where setup.sh put the emulator (else ~/esp-qemu-src)
#   IMG picks another image; KEEP=1 lets it remember what it writes; OASIS_FAULT breaks the arm (esp32s3_oasis.c)
set -e
export OUT="${FW_RUN:-$HOME/fw-run}"; Q="${QEMU_DIR:-$HOME/esp-qemu-src}"; mkdir -p "$OUT"
if [ "$1" = build ] || [ "$1" = table ]; then
  W=table; [ "$1" = build ] && W=emulator
  bash "$(dirname "$0")/../../build.sh" $W > "$OUT/$1.log" 2>&1 || { grep -E "error|warning|Error|ESP-IDF" -A4 "$OUT/$1.log" | head -${2:-50}; exit 1; }
  tail -2 "$OUT/$1.log"
else
  # two can run side by side with a different PORT and NAME; MON is a socket for QEMU's own console, GDB one for a debugger;
  # HOOK is a port of the VM that the table reaches as 10.0.2.100:80, the only way out it has
  PORT=${PORT:-8080}; N=${NAME:-}
  # never let a test talk to a leftover instance of an older build
  if ss -ltn | grep -q "127.0.0.1:$PORT "; then echo 'already running'; exit 1; fi
  rm -f $OUT/${N}trace.jsonl
  OASIS_TRACE=$OUT/${N}trace.jsonl exec timeout "${2:-60}" "$Q/build/qemu-system-xtensa" -L "$Q/pc-bios" \
    -machine esp32s3 -m 2M -display none $([ -n "$KEEP" ] || echo -snapshot) -drive file=$OUT/${IMG:-fw.bin},if=mtd,format=raw \
    -nic "user,id=net0,model=open_eth,restrict=on,hostfwd=tcp:127.0.0.1:$PORT-:443,hostfwd=tcp:127.0.0.1:$((PORT+1000))-:80${HOOK:+,guestfwd=tcp:10.0.2.100:80-cmd:nc -N 127.0.0.1 $HOOK}" ${PCAP:+-object filter-dump,id=dump0,netdev=net0,file=$PCAP} -serial file:$OUT/${N}serial.log -monitor ${MON:-none} ${GDB:+-gdb $GDB}
fi
