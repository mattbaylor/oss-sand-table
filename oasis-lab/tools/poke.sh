#!/usr/bin/env bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# Poke the virtual table (or the real one) with the stock protocol.
# Usage: tools/poke.sh [base-url]   default http://localhost:8714
set -euo pipefail
B="${1:-http://localhost:8714}"
g(){ printf '%-26s %s\n' "$1" "$(curl -s "$B/?$1=")"; }

echo "# identity"; g GETID; g GETMAC; g GETSOFTWAREVER
echo "# status (19 ';'-separated fields)"; g GETSTATUS
echo "# queue a cached track and play"
curl -s "$B/?WRIJOBLIST=117" >/dev/null; curl -s "$B/?CMDPLAY=" >/dev/null
sleep 1; g GETSTATUS
echo "# lights: palette frozen (speed 0), then read the ring"
curl -s "$B/?WRILED=22;0;%23ffffff;0;200" >/dev/null
g LEDSTATE
echo "# full internal state"; g DUMPSTATE
