# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""The reach setting: how far out rho 1 really is, what is refused, that the arm stands still while it changes, and that it survives a restart.   reach_test.py [port]"""
import shutil, sys, time
from table import *
import sand
F = OUT + "reachcut.bin"; shutil.copy(OUT + os.environ.get("IMG", "ready.bin"), F); PORT = int((sys.argv + ["8206"])[1]); FILE = b"0 0\n0 1\n.6 1\n"
def new(n): t = Table(PORT, n, 330, IMG="reachcut.bin", KEEP="1"); t.up(); t.login(); return t
def cut(t): os.system(f"pkill -9 -f 'xtensa.*tcp:127.0.0.1:{PORT}-'"); t.q.wait(); time.sleep(.5)
def path(t):
    ev = [json.loads(l) for l in open(OUT + t.name + "trace.jsonl").read().split("\n")[:-1]]; e = [x for x in ev if x["dev"] == "home" and x["level"]][3]
    return [p for p in sand.path(OUT + t.name + "trace.jsonl", (e["p0"], e["p1"] + 460), gap=.4)[1] if p[0] > e["t"] / 1e9 + 4]
def draw(t):
    ok = t.call("POST", "/play?file=e.thr")[0] == 200 and t.wait("/status", lambda s: s["state"] == "moving", 90); busy = t.call("POST", "/reach?percent=98")[0]; s = t.wait("/status", lambda s: not s["playing"], 60); time.sleep(1); return ok and s, busy
t = new("rA"); ck = t.check; t.call("PUT", "/files/e.thr", FILE); t.call("POST", "/speed?mm_s=15"); reach = lambda: t.call("GET", "/status")[1]["reach"]
ck("starts at 97, as before", reach() == 97, reach()); ck("out of bounds is refused", [t.call("POST", "/reach" + q)[0] for q in ("?percent=96.9", "?percent=99.1", "?percent=100", "?percent=nan", "?percent=", "?percent=98x", "")] == [400] * 7 and reach() == 97)
s, busy = draw(t); a = path(t); ra = max(p[3] for p in a); ck("at 97 the edge is 95.4 mm out", bool(s) and abs(ra - 95.45) < .15, f"{ra:.2f}"); ck("not while drawing", busy == 409, busy)
n = len(path(t)); ck("98.5 is taken", t.call("POST", "/reach?percent=98.5")[0] == 200 and reach() == 98.5); time.sleep(1); s = t.call("GET", "/status")[1]
ck("the arm stands still and the ball's place is right", len(path(t)) - n < 3 and abs(s["rho"] - 97 / 98.5) < .002, (len(path(t)) - n, s["rho"]))
for q, mm in ((98, 96.43), (98.5, 96.92), (99, 97.42)):
    t.call("POST", f"/reach?percent={q}"); T0 = path(t)[-1][0]; s, _ = draw(t); r = [p for p in path(t) if p[0] > T0]; top = max(p[3] for p in r); step = max(math.dist(x[1:3], y[1:3]) for x, y in zip(r, r[1:]))
    ck(f"at {q} the edge is {mm} mm out, never further, without a jump", bool(s) and abs(top - mm) < .15 and step < .5 and not t.catch(), f"{top:.2f} mm, biggest step {step:.2f}")
t.call("POST", "/reach?percent=97"); s, _ = draw(t); r = path(t)[-1][3]; ck("and back to 97", abs(r - 95.45) < .15, f"{r:.2f}"); t.call("POST", "/reach?percent=99"); bad = t.bad; cut(t)
t = new("rB"); s = t.call("GET", "/status")[1]; t.check("remembered over a power cut", s["reach"] == 99 and s["speed"] == 15, (s["reach"], s["speed"])); cut(t); os.remove(F)
print("RESULT reach", "PASS" if not (bad + t.bad) else "FAILED")
