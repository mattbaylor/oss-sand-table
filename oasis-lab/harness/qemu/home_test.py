# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Ordinary homing when the elbow doesn't switch the sensor off: the arm must stop before the catch, and stay locked.
Also what must still work: a sound arm after a power cut, at rest and while drawing.   home_test.py [port]"""
import json, shutil, sys, time
from table import *
PORT = int((sys.argv + ["8206"])[1]); bad = 0; IMG = "home.bin"
CATCH = 494      # the nearer of the two figures there are for it
def elbow(t, start):
    """Where the elbow has been, in steps from folded: (furthest in, now). start is where the emulated arm began."""
    v = [e["p1"] - e["p0"] / 5 + start for e in map(json.loads, open(OUT + t.name + "trace.jsonl").read().split("\n")[:-1]) if e["dev"] == "ledc"]; return (min(v), v[-1]) if v else (start, start)
class On:
    """The same table, switched on again with the arm at `start`, and off at the end as a power cut does it."""
    def __init__(s, name, start, mark=1500, **env): s.a = (name, start, mark, env)
    def __enter__(s):
        n, start, mark, env = s.a; s.t = Table(PORT, "h-" + n, 170, IMG=IMG, KEEP="1", OASIS_HOME=f"{mark}:89:{start}", **env); s.t.up(); s.t.login(); return s.t
    def __exit__(s, *a): global bad; bad += s.t.bad; s.t.q.terminate(); s.t.q.wait(); time.sleep(.5)
def home(t):
    """Find the center; the state it ends in, and the reason."""
    r = t.call("POST", "/home"); t.wait("/status", lambda s: s["state"] == "homing", 4); s = t.wait("/status", lambda s: s["state"] in ("idle", "fault", "unhomed"), 90); return r[0], s and s["state"], s and s["fault"]

shutil.copy(OUT + "ready.bin", OUT + IMG)
with On("sound", 300) as t:
    r = home(t); t.check("a sound arm homes", r == (200, "idle", ""), r); lo, now = elbow(t, 300); g = t.call("GET", "/bench")[1]["let_go"]; t.check("it tells where the sensor let go", abs(g - 460) < 6, g); t.check("460 past folded, and back to folded", abs(lo + 460) < 6 and abs(now) < 10, (round(lo), round(now)))
    time.sleep(4)           # at rest: its place is written down
shutil.copy(OUT + IMG, OUT + "home-rested.bin")

with On("blind", 0, 0, OASIS_FAULT="elbowblind") as t:
    r = home(t); lo, _ = elbow(t, 0); t.check("the elbow doesn't switch the sensor: stops, and says so", r[1] == "fault" and "may not suit this table" in r[2], r)
    t.check("at the limit, short of the catch", -CATCH < lo <= -470, round(lo)); time.sleep(1); t.check("locked by itself", not t.call("GET", "/bench")[1]["unlocked"])
    t.call("PUT", "/files/a.thr", b"0 0\n1 .5\n"); t.check("won't home, draw or unlock", [t.call("POST", p)[0] for p in ("/home", "/play?file=a.thr", "/bench/unlock")] == [409] * 3)
with On("after", -500) as t:
    s = t.call("GET", "/status")[1]; t.check("after a restart still locked, with the reason", not t.call("GET", "/bench")[1]["unlocked"] and "may not suit this table" in s["fault"], s["fault"]); t.check("and still won't home", t.call("POST", "/home")[0] == 409)
    t.check("even though the arm is sound now, only a new first setup opens it", t.call("POST", "/bench/unlock")[0] == 409)

shutil.copy(OUT + "home-rested.bin", OUT + IMG)
with On("again", 0, 0) as t:
    r = home(t); t.check("a sound arm homes from its saved place", r == (200, "idle", ""), r); time.sleep(3)
    t.call("PUT", "/files/a.thr", "".join(f"{i / 5:.2f} {.2 + .7 * i / 400:.4f}\n" for i in range(400)).encode()); t.call("POST", "/play?file=a.thr"); t.check("and draws", t.wait("/status", lambda s: s["state"] == "moving" and s["point"] > 3, 60) is not None)
with On("cut", 1700) as t:  # the power went while it moved, so the arm may be anywhere: no saved place may be believed
    r = home(t); t.check("cut off while drawing: still homes", r == (200, "idle", ""), r)

shutil.copy(OUT + "home-rested.bin", OUT + IMG)
with On("moved", 800, 0) as t: # opened by hand while the power was off
    r = home(t); lo, _ = elbow(t, 800); t.check("turned outwards by hand: stops early, which is the safe side", r[1] == "fault" and not t.catch(), (r, round(lo)))
shutil.copy(OUT + "home-rested.bin", OUT + IMG)
with On("moved-in", -300, 0) as t:
    r = home(t); t.check("turned inwards by hand: homes, the sensor stops it", r == (200, "idle", "") and not t.catch(), r)
    time.sleep(3); t.check("the owner may lock it, and unlock it again", [t.call("POST", "/bench/" + p)[0] for p in ("lock", "unlock")] == [200, 200])

# At rest far from the mark, on either side of it, so that the shoulder has a long way to go. Then a motor sticks on that way.
def newest(t): return [json.loads(l) for l in open(OUT + t.name + "trace.jsonl").read().split("\n")[:-1] if '"ledc"' in l]
for side, sign in (("right", ""), ("left", "-")):
    shutil.copy(OUT + "home-rested.bin", OUT + IMG)
    with On("far-" + side, 0, 0) as t:
        home(t); t.call("PUT", "/files/far.thr", f"0 0\n{sign}2.6 0.02\n".encode()); t.call("POST", "/play?file=far.thr"); time.sleep(2); t.wait("/status", lambda s: not s["playing"], 60); time.sleep(4); e = newest(t)[-1]
    shutil.copy(OUT + IMG, OUT + "home-far.bin"); at, mark = round(e["e"]), round(-e["p0"]) % 10240; print(f"{side}: rests {e['p0'] % 10240:.0f} steps from the mark, elbow at {at}")
    with On("short-" + side, at, mark) as t:
        r = home(t); p = [e["p0"] for e in newest(t)]; t.check("goes the short way to its mark", r == (200, "idle", "") and max(p) - min(p) < 5120 + 800, (r, round(max(p) - min(p))))
    for jam in ("jam0:50", "jam0:1000", "jam1:300", "jam1:620", "jam1:900"):
        shutil.copy(OUT + "home-far.bin", OUT + IMG)
        with On(f"{side}-" + jam.replace(":", "-"), at, mark, OASIS_FAULT=jam) as t:
            r = home(t); lo = min(e["e"] for e in newest(t)); t.check(jam + ": stops short of the catch", r[1] == "fault" and lo > -CATCH and not t.catch(), (r, round(lo)))
shutil.copy(OUT + "home-far.bin", OUT + IMG)
with On("hand", at, (mark + 3000) % 10240) as t:
    r = home(t); t.check("the shoulder turned by hand: says so", r[1] == "fault" and "moved by hand" in r[2], r); r = home(t); t.check("and finds its mark on the second try", r == (200, "idle", ""), r)
for f in (IMG, "home-far.bin", "home-rested.bin"): os.remove(OUT + f)
print("RESULT home", "PASS" if not bad else f"{bad} FAILED"); sys.exit(bool(bad))
