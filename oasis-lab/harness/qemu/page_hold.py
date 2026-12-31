# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Keep one emulated table up for page_test.py: page_hold.py [image] [seconds] [port]. Arm locked and measured by default."""
import sys, time
from table import *
secs = int(sys.argv[2]) if len(sys.argv) > 2 else 600
with Table(int(sys.argv[3]) if len(sys.argv) > 3 else 8270, f"pg{(sys.argv + [0] * 3)[3]}", secs, IMG=sys.argv[1] if len(sys.argv) > 1 else "locked.bin") as t: t.up(); print("READY", flush=True); time.sleep(secs - 5)
