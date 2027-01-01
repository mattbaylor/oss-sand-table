# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Ordinary homing when the elbow doesn't switch the sensor off: the arm must stop before the catch, and stay locked.
Also what must still work: a sound arm after a power cut, at rest and while drawing, wherever the ball was. And a table that has lost its arm's place
must not move at all.   home_test.py [port] [rest|cut|lost|save|far], else all"""
import json, shutil, socket, sys, time
from table import *
PORT = int((sys.argv + ["8206"])[1]); PART = (sys.argv + ["", ""])[2]; bad = 0; IMG = f"home{PART}.bin"; RESTED = f"home-rested{PART}.bin"
CATCH = 494      # the nearer of the two figures there are for it
def elbow(t, start):
    """Where the elbow has been, in steps from folded: (furthest in, now). start is where the emulated arm began."""
    v = [e["p1"] - e["p0"] / 5 + start for e in map(json.loads, open(OUT + t.name + "trace.jsonl").read().split("\n")[:-1]) if e["dev"] == "ledc"]; return (min(v), v[-1]) if v else (start, start)
class On:
    """The same table, switched on again with the arm at `start`, and off at the end as a power cut does it."""
    def __init__(s, name, start, mark=1500, **env): s.a = (name, start, mark, env)
    def __enter__(s):
        n, start, mark, env = s.a; s.t = Table(PORT, f"h{PART}-" + n, 300, IMG=IMG, KEEP="1", OASIS_THIN="1", OASIS_HOME=f"{mark}:89:{start}", **env); s.t.up(); s.t.login(); return s.t
    def __exit__(s, *a): global bad; bad += s.t.bad; s.t.q.terminate(); s.t.q.wait(); time.sleep(.5); s.t.bad or os.remove(OUT + s.t.name + "trace.jsonl")
def home(t):
    """Find the center; the state it ends in, and the reason."""
    r = t.call("POST", "/home"); t.wait("/status", lambda s: s["state"] == "homing", 4); s = t.wait("/status", lambda s: s["state"] in ("idle", "fault", "unhomed"), 200); return r[0], s and s["state"], s and s["fault"]

shutil.copy(OUT + "ready.bin", OUT + IMG); place(IMG, 300)
with On("sound", 300) as t:
    r = home(t); t.check("a sound arm homes", r == (200, "idle", ""), r); lo, now = elbow(t, 300); g = t.call("GET", "/bench")[1]["let_go"]; t.check("it tells where the sensor let go", abs(g - 460) < 6, g); t.check("460 past folded, and back to folded", abs(lo + 460) < 6 and abs(now) < 10, (round(lo), round(now)))
    time.sleep(4)           # at rest: its place is written down
shutil.copy(OUT + IMG, OUT + RESTED)

def newest(t): return [json.loads(l) for l in open(OUT + t.name + "trace.jsonl").read().split("\n")[:-1] if '"ledc"' in l]
def stands(t): time.sleep(.5); e = newest(t)[-1]; return round(e["e"]), round(1500 - e["p0"]) % 10240      # the elbow, and the shoulder's mark counted from there
if PART in ("", "rest"):
    with On("blind", 0, 0, OASIS_FAULT="elbowblind") as t:
        r = home(t); lo, _ = elbow(t, 0); t.check("the elbow doesn't switch the sensor: stops, and says so", r[1] == "fault" and "may not suit this table" in r[2], r)
        t.check("at the limit, short of the catch", -CATCH < lo <= -470, round(lo)); time.sleep(1); t.check("locked by itself", not t.call("GET", "/bench")[1]["unlocked"])
        t.call("PUT", "/files/a.thr", b"0 0\n1 .5\n"); t.check("won't home, draw or unlock", [t.call("POST", p)[0] for p in ("/home", "/play?file=a.thr", "/bench/unlock")] == [409] * 3)
    with On("after", -500) as t:
        s = t.call("GET", "/status")[1]; t.check("after a restart still locked, with the reason", not t.call("GET", "/bench")[1]["unlocked"] and "may not suit this table" in s["fault"], s["fault"]); t.check("and still won't home", t.call("POST", "/home")[0] == 409)
        t.check("even though the arm is sound now, only a new first setup opens it", t.call("POST", "/bench/unlock")[0] == 409)

    shutil.copy(OUT + RESTED, OUT + IMG)
    with On("moved", 800, 0) as t: # opened by hand while the power was off
        r = home(t); lo, _ = elbow(t, 800); t.check("turned outwards by hand: stops early, which is the safe side", r[1] == "fault" and not t.catch(), (r, round(lo)))
    shutil.copy(OUT + RESTED, OUT + IMG)
    with On("moved-in", -300, 0) as t:
        r = home(t); t.check("turned inwards by hand: homes, the sensor stops it", r == (200, "idle", "") and not t.catch(), r)
        time.sleep(3); t.check("the owner may lock it, and unlock it again", t.call("GET", "/bench")[1]["can_unlock"] and [t.call("POST", "/bench/" + p)[0] for p in ("lock", "unlock")] == [200, 200])

if PART in ("", "cut"):
    # The power goes while the arm moves or while a drawing rests. Then the table has to find its center again from wherever that was, the rim at the widest reach included.
    F = {"spiral": ("".join(f"{i / 5:.2f} {.2 + .7 * i / 400:.4f}\n" for i in range(400)), 3), "rays": ("".join(f"{i / 9:.2f} {i % 2 * .9 + .05:.2f}\n" for i in range(400)), 3), "rim": ("0 0\n0 1\n1 1\n2 1\n", 2.05),
         "rest": ("#@ thrl: 1\n#@ ball[1]{point,speed,over,rest}:\n#@   1,null,0,600000\n0 0\n0 1\n1 1\n", 0), "middle": ("0 0\n0 .3\n3 .01\n9 .01\n", 2)}
    for name, (f, until) in F.items():
        shutil.copy(OUT + RESTED, OUT + IMG)
        with On("cut-" + name, 0, 0) as t:
            t.call("POST", "/reach?percent=99"); t.call("POST", "/speed?mm_s=15"); t.check(name + ": taken", t.call("PUT", "/files/a.thrl" if name == "rest" else "/files/a.thr", f.encode())[0] in (200, 201))
            t.call("POST", "/play?file=a.thr" + "l" * (name == "rest")); t.check(name + ": draws", t.wait("/status", (lambda s: s["resting"]) if name == "rest" else lambda s: s["state"] == "moving" and s["point"] > until, 90) is not None)
            if name == "rest": time.sleep(3)
            at, mark = [(round(e["e"]), round(-e["p0"]) % 10240) for e in newest(t)[-1:]][0]
        # on again: the emulated arm stands where it stood
        with On("on-" + name, at, mark) as t:
            b = t.call("GET", "/bench")[1]; t.check(f"{name}: off with the elbow at {at}, and it still knows", b["known"] and b["unlocked"]); s = t.call("GET", "/status")[1]; t.check("says why it started", s["started"] == "power on" and s["up"] >= 0, (s.get("started"), s.get("up")))
            r = home(t); lo, now = min(e["e"] for e in newest(t)), newest(t)[-1]["e"]; t.check(name + ": homes", r == (200, "idle", "") and abs(now) < 10 and lo > -470, (r, round(lo), round(now)))
if PART in ("", "lost"):
    for where, off in ((4640, 0), (2500, -15), (300, 15), (-300, -15)):        # the same, and the elbow no longer switches the sensor: the limit must hold by the written place alone, which may be 15 steps old
        shutil.copy(OUT + "ready.bin", OUT + IMG); place(IMG, where)
        with On(f"cutblind{where}", where + off, OASIS_FAULT="elbowblind") as t:
            r = home(t); lo = min(e["e"] for e in newest(t)); t.check(f"{where}, {off} off, and the sensor fails: stops short of the catch", r[1] == "fault" and -CATCH + 2 < lo and not t.catch(), (r, round(lo))); time.sleep(1); t.check("locked", not t.call("GET", "/bench")[1]["unlocked"])
    for off in (12, -15):        # with a sensor that lets go as late as 460, the last few steps outwards would lock the arm for nothing. That is the safe side
        shutil.copy(OUT + "ready.bin", OUT + IMG); place(IMG, 1000)
        with On(f"old{off}", 1000 + off) as t: r = home(t); t.check(f"a sound table whose written place is {off} off: homes", r == (200, "idle", ""), (r, t.call("GET", "/bench")[1]["let_go"]))
    for what, at in (("dead sensor", 984), ("sound", 1000)):       # cut while a record was written: the one before it counts, and the limit is tighter
        shutil.copy(OUT + "ready.bin", OUT + IMG); place(IMG, 1000, torn=True)
        with On("torn-" + what.split()[0], at, **({"OASIS_FAULT": "elbowblind"} if "dead" in what else {})) as t:
            b = t.call("GET", "/bench")[1]; r = home(t); lo = min(e["e"] for e in newest(t)); t.check(f"half a record, {what}: short of the catch", b["known"] and -CATCH + 8 < lo and not t.catch() and (r[1] == "fault" if "dead" in what else True), (r, round(lo)))
    shutil.copy(OUT + "ready.bin", OUT + IMG); place(IMG, None)
    with On("lost", 1700) as t:
        b = t.call("GET", "/bench")[1]; t.check("a table that lost the place doesn't know it", not b["known"] and b["unlocked"]); r = t.call("POST", "/home"); time.sleep(2); s = t.call("GET", "/status")[1]; b = t.call("GET", "/bench")[1]
        t.check("doesn't move, locks, and says what to do", s["state"] == "fault" and "setup" in s["fault"] and not b["unlocked"] and max([abs(e["p0"]) + abs(e["p1"]) for e in newest(t)] or [0]) < 5, (r, s["fault"])); t.check("the short setup is open to it", b["ready"] and b["quick"]); t.check("and nothing else unlocks it", not b["can_unlock"] and [t.call("POST", "/bench/" + p)[0] for p in ("unlock", "lock", "unlock")] == [409, 200, 409])
        t.call("PUT", "/files/a.thr", b"0 0\n1 .5\n"); t.check("and neither homes nor draws", [t.call("POST", p)[0] for p in ("/home", "/play?file=a.thr")] == [409] * 2)
    shutil.copy(OUT + "ready.bin", OUT + IMG); place(IMG, None)
    with On("near", -320) as t:         # as on the real table on 2026-12-31: just short of the sensor's place
        t.check("the ball close to the middle: the setup brings it out first", t.call("POST", "/bench/setup?ball=near")[0] == 200 and t.wait("/bench", lambda b: b["ask"] == "light", 60) is not None); e = [e["e"] for e in newest(t)]; t.check("outwards only, to halfway", min(e) > -325 and 1850 < e[-1] < 1910, (round(min(e)), round(e[-1]))); t.call("POST", "/bench/stop")
if PART in ("", "save"):
    # A file is saved while a drawing runs. Writing the place would have to wait for that, so meanwhile the flash says it isn't known: a power cut then locks the arm.
    for name, whole in (("half", False), ("whole", True)):
        shutil.copy(OUT + RESTED, OUT + IMG)
        with On("save-" + name, 0, 0) as t:
            t.call("PUT", "/files/a.thr", "".join(f"{i / 5:.2f} {.2 + .7 * i / 400:.4f}\n" for i in range(400)).encode()); t.call("POST", "/play?file=a.thr"); t.check("draws", t.wait("/status", lambda s: s["state"] == "moving" and s["point"] > 3, 150) is not None)
            x = t.ctx.wrap_socket(socket.create_connection(("127.0.0.1", t.port), 10)); x.sendall(f"PUT /files/b.thr HTTP/1.1\r\nHost: 127.0.0.1:{t.port}\r\nCookie: s={t.cookie}\r\nContent-Length: 20000\r\n\r\n".encode() + b"0 0\n" * 2500); time.sleep(1.5)
            if whole: x.sendall(b"0 1\n" * 2500); t.check("saved", b"200" in x.recv(200)); time.sleep(2)
            t.check("still draws", t.call("GET", "/status")[1]["state"] == "moving"); at, mark = [(round(e["e"]), round(-e["p0"]) % 10240) for e in newest(t)[-1:]][0]
        with On("saved-" + name, at, mark) as t:
            b = t.call("GET", "/bench")[1]; t.check(f"power cut {'after' if whole else 'while'} a file is saved: the place is {'known' if whole else 'not known'}", b["known"] == whole); r = home(t)
            t.check("homes" if whole else "locks and stays where it is", r == (200, "idle", "") if whole else r[1] == "fault" and "setup" in r[2] and abs(newest(t)[-1]["e"] - at) < 2 if newest(t) else not whole, r)
if PART in ("", "far"):
    # At rest far from the mark, on either side of it, so that the shoulder has a long way to go. Then a motor sticks on that way.
    for side, sign in (("right", ""), ("left", "-")):
        shutil.copy(OUT + RESTED, OUT + IMG)
        with On("far-" + side, 0, 0) as t:
            home(t); t.call("PUT", "/files/far.thr", f"0 0\n{sign}2.6 0.02\n".encode()); t.call("POST", "/play?file=far.thr"); time.sleep(2); t.wait("/status", lambda s: not s["playing"], 60); time.sleep(4); e = newest(t)[-1]
        shutil.copy(OUT + IMG, OUT + f"home-far{PART}.bin"); at, mark = round(e["e"]), round(-e["p0"]) % 10240; print(f"{side}: rests {e['p0'] % 10240:.0f} steps from the mark, elbow at {at}")
        with On("short-" + side, at, mark) as t:
            r = home(t); p = [e["p0"] for e in newest(t)]; t.check("goes the short way to its mark", r == (200, "idle", "") and max(p) - min(p) < 5120 + 800, (r, round(max(p) - min(p))))
        for jam in ("jam0:50", "jam0:1000", "jam1:300", "jam1:620", "jam1:900"):
            shutil.copy(OUT + f"home-far{PART}.bin", OUT + IMG)
            with On(f"{side}-" + jam.replace(":", "-"), at, mark, OASIS_FAULT=jam) as t:
                r = home(t); lo = min(e["e"] for e in newest(t)); t.check(jam + ": stops short of the catch", r[1] == "fault" and lo > -CATCH and not t.catch(), (r, round(lo)))
    shutil.copy(OUT + f"home-far{PART}.bin", OUT + IMG)
    with On("hand", at, (mark + 3000) % 10240) as t:
        r = home(t); t.check("the shoulder turned by hand: says so", r[1] == "fault" and "where it was left" in r[2], r); time.sleep(1); t.check("and locks", not t.call("GET", "/bench")[1]["unlocked"])
for f in (IMG, f"home-far{PART}.bin", RESTED): os.path.exists(OUT + f) and os.remove(OUT + f)
print("RESULT home " + PART, "PASS" if not bad else f"{bad} FAILED"); sys.exit(bool(bad))
