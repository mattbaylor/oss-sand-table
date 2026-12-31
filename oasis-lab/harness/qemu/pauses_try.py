# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Draw five-pauses.thrl on the emulated table and time each rest and stroke."""
import sys, time
from table import *
with Table(8216, "five", 700, IMG="ready.bin") as t:
    t.up(); t.login(); t.call("POST", "/speed?mm_s=15"); r = t.call("PUT", "/files/five.thrl", open(sys.argv[1], "rb").read()); print(r[0], r[1]); print(t.call("GET", "/check?file=five.thrl")[1]); t.call("POST", "/play?file=five.thrl")
    a = time.time(); was = None; seen = {}
    while time.time() - a < 600:
        s = t.call("GET", "/status")[1]; now = time.time() - a; k = (s["resting"], round(s["point"]) if s["resting"] else int(s["point"] // 40))
        if k != was: print(f"{now:6.1f} s", "rests at point" if k[0] else "moves in stroke", k[1] if k[0] else k[1] + 1, s["state"], s["fault"], flush=True); was = k
        if not s["playing"] and now > 5: break
        time.sleep(.1)
    print("over after", round(time.time() - a), "s; fault:", s["fault"] or "none")
