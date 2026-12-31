# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Stop must always stop. Starts a drawing and stops it at a random moment, over and over.
stop_test.py <port> <secs> [image]"""
import random, re, sys, time
from table import *
port, secs = int(sys.argv[1]), int(sys.argv[2]); t = Table(port, f"stop{port}", secs + 60, IMG=(sys.argv + ["ready.bin"])[3]); n = lost = 0; slow = 0
with t:
    t.up(); t.login(); t.call("POST", "/speed?mm_s=15")
    t.call("PUT", "/files/st.thrl", ("#@ thrl: 1\n#@ leds: 43\n#@ points: 4000\n#@ light[2]{point,leds,color,level,fade}:\n#@   0,all,\"#00ff40\",40,0\n#@   1.5,0-10,\"#ff0000\",80,1\n" + "".join(f"{i * .02:.3f} {.5 + .3 * ((i // 50) % 2):.3f}\n" for i in range(4000))).encode())
    end = time.time() + secs
    while time.time() < end:
        if t.call("POST", "/play?file=st.thrl")[0] != 200: time.sleep(.2); continue
        if not t.wait("/status", lambda s: s["state"] == "moving", 60): print("never moved"); break
        time.sleep(random.uniform(0, .4)); a = time.time(); t.call("POST", "/stop"); n += 1
        if t.wait("/status", lambda s: not s["playing"] and s["state"] == "idle", 6): slow = max(slow, time.time() - a); continue
        lost += 1; print("LOST: still", t.call("GET", "/status")[1]["state"], "6 s after stop number", n, flush=True); t.call("POST", "/stop"); t.wait("/status", lambda s: not s["playing"], 10)
print("RESULT", t.name, f"{n} stops, {lost} lost, slowest {slow:.1f} s", "PASS" if n and not lost else "FAILED")
