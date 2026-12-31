# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Jam a motor in the middle of a drawing and see that the firmware notices. fault_test.py jam0:N | jam1:N ...  (after N steps)
Cases run one after another; give several processes different ports (PORT). What the first setup makes of a broken arm is in setup_test.py."""
import os, sys, time
from table import *
PORT = int(os.environ.get("PORT", 8090)); total = 0
def last(t): return [json.loads(l) for l in open(OUT + t.name + "trace.jsonl").read().split("\n")[:-1] if '"ledc"' in l]
def jam_at(t): return next((json.loads(l)["t"] for l in open(OUT + t.name + "trace.jsonl") if '"jam"' in l), None)
def coils_off(t):
    d = {}; [d.__setitem__(e["ch"], e["duty"]) for e in last(t)]; return not any(d.values())
def draw_run(case):
    """A jam in the middle of a drawing: how long until it stops?"""
    with Table(PORT, "d-" + case.replace(":", "-"), 170, IMG="ready.bin", OASIS_FAULT=case) as t:
        t.up(); t.login(); t.call("PUT", "/files/s.thr", "".join(f"{i/10:.3f} {abs(i%800-400)/400:.4f}\n" for i in range(4000)).encode()); t.call("POST", "/speed?mm_s=10"); t.call("POST", "/play?file=s.thr")
        s = t.wait("/status", lambda s: s["state"] == "fault", 140); m = int(case[3]); ev = last(t); jam = jam_at(t); off = next(e["t"] for e in reversed(ev) if e["duty"])
        t.check(("shoulder" if m == 0 else "elbow") + " jams while drawing: stops", s is not None and "jammed" in s["fault"] and not s["playing"], s and s["fault"]); t.check("motors off after", coils_off(t), jam and f"stopped {(off - jam) / 1e9:.1f} s after the jam")
    return t
for c in sys.argv[1:]:
    t = draw_run(c); total += t.bad
print("RESULT faults", *sys.argv[1:], "PASS" if not total else f"{total} FAILED")
