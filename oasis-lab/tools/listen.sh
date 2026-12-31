#!/usr/bin/env bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# Restart the table and show what our firmware says over USB: the name and password of its setup WiFi, and any errors. Writes nothing.
# Usage: tools/listen.sh /dev/cu.XXXX [seconds]      the same text goes to ~/oasis-firmware/listen-DATE.log
set -euo pipefail; umask 077
# any Python with pyserial: esptool's own has it
. "$(dirname "$0")/lib.sh"; PY="$(sed -n '1s/^#! *\([^ ]*\).*/\1/p' "$(command -v esptool)")"; mkdir -p "$HOME/oasis-firmware"
"$PY" -c 'import serial' 2>/dev/null || PY=python3
exec "$PY" - "${1:?give the serial port}" "${2:-60}" "$HOME/oasis-firmware/listen-$(date +%Y%m%d-%H%M%S).log" <<'P'
import serial, sys, time
port, secs, log = sys.argv[1], float(sys.argv[2]), open(sys.argv[3], "wb")
s = serial.serial_for_url(port, 115200, timeout=.2, do_not_open=True); s.dtr = False; s.rts = False; s.open()
s.rts = True; time.sleep(.1); s.rts = False          # reset, with the loader pin left alone: the program starts
end = time.time() + secs
while time.time() < end:
    b = s.read(4096); log.write(b); log.flush(); sys.stdout.write(b.decode("utf-8", "replace")); sys.stdout.flush()
P
