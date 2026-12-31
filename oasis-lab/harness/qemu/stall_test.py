# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Start the table again and again, begin the first setup, and see that the motors really start.
stall_test.py <port> <seconds>   A stuck table is left running for two minutes with a debugger port, PORT+2000."""
import sys, time
from table import *
port, secs = int(sys.argv[1]), int(sys.argv[2]); end = time.time() + secs; n = 0; name = f"st{port}"
while time.time() < end:
    t = Table(port, name, 180, IMG="locked.bin", GDB=f"tcp:127.0.0.1:{port+2000}"); t.up(); t.login(); t.call("POST", "/bench/setup?ball=out"); b = t.wait("/bench", lambda b: b["ask"], 10) or {}; a = t.call("POST", f"/bench/answer?no={b.get('no')}&is=yes"); n += 1
    for _ in range(40):
        time.sleep(.2); moving = sum('"ledc"' in l for l in open(OUT + name + "trace.jsonl")) > 40
        if moving: break
    if not moving: print("STUCK", name, "start", n, a, t.call("GET", "/bench"), flush=True); sys.stdout.flush(); os._exit(1)
    t.q.terminate(); t.q.wait()
print("RESULT stall", port, n, "starts, all moved")
