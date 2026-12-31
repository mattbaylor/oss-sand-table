# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Speeds, rests and changes in milliseconds (THRL 1.1), timed on the emulated table: pace_test.py [port] [parts, such as ab]
Half the rim, where the ball's speed counts and not the joints' limit. 15 mm/s unless a file asks for less."""
import math, os, re, sys, time
from table import Table, OUT
PORT = int((sys.argv + ["8216"])[1]); PARTS = (sys.argv + ["", "abcd"])[2] if len(sys.argv) > 2 else "abcd"; NAME = "pace" + (PARTS if len(PARTS) < 4 else ""); t = Table(PORT, NAME, 600, IMG="ready.bin"); ck = t.check; R = 98.4 * .97; N = 41; STEP = math.tau / 80
T = "".join(f"{i * STEP:.5f} 1\n" for i in range(N)); MM = R * STEP          # forty moves of 7.5 mm, half a second each
H = f"#@ thrl: 1\n#@ leds: 43\n#@ points: {N}\n"
def ball(*rows): return f"#@ ball[{len(rows)}]{{point,speed,over,rest}}:\n" + "".join(f"#@   {r}\n" for r in rows)
def light(*rows): return f"#@ light[{len(rows)}]{{point,leds,color,level,fade,ms}}:\n" + "".join(f"#@   {r}\n" for r in rows)
def start(text, name="p.thrl"):
    r = t.call("PUT", "/files/" + name, text.encode()); assert r[0] == 200, r
    assert t.call("POST", "/play?file=" + name)[0] == 200; return r[1].get("warning", "")
def watch(until=None, secs=90):
    """[(seconds, place, resting, state)] until the drawing is over"""
    out = []; a = time.time()
    while time.time() - a < secs:
        b = time.time(); s = t.call("GET", "/status")[1]; out.append(((b + time.time()) / 2, s["point"], s["resting"], s["state"]))
        if (not s["playing"] and len(out) > 5) or (until and until(s)): break
        time.sleep(.04)
    return out
def when(w, p):                   # when the ball first came to a place
    for a, b in zip(w, w[1:]):
        if a[1] < p <= b[1]: return a[0] + (p - a[1]) / (b[1] - a[1]) * (b[0] - a[0])
def level(b): return max(b)
def near(a, b, by): return a is not None and abs(a - b) <= by
with t:
    t.up(); t.login(); t.call("POST", "/speed?mm_s=15"); one = MM / 15
    if "a" in PARTS:
        start(H + T); w = watch(); full = when(w, 30) - when(w, 10); ck("no ball table: as always", near(full, 20 * one, 1), f"{full:.2f} s for 20 moves, {20 * one:.2f} expected"); ck("never resting", not any(x[2] for x in w))
        w0 = start(H + ball("0,100,0,0", "10,50,0,0", "20.5,null,0,3000", "30,100,0,0") + T); w = watch()
        a = when(w, 19) - when(w, 11); ck("half the speed takes twice as long", near(a, 16 * one, 1) and w0 == "", f"{a:.2f} s, {16 * one:.2f} expected; {w0}")
        b = [x for x in w if x[2]]; ck("it rests between two points, for as long as it says", bool(b) and all(abs(x[1] - 20.5) < .002 for x in b) and near(b[-1][0] - b[0][0], 3, .5), f"{len(b)} looks, {b[-1][0] - b[0][0] if b else 0:.2f} s at {b[0][1] if b else None}")
        a = when(w, 39) - when(w, 31); ck("and at full speed again", near(a, 8 * one, .8), f"{a:.2f} s, {8 * one:.2f} expected")
        start(H + ball("5,100,0,0", "10,20,20,0") + T); w = watch(); a = when(w, 30) - when(w, 10); want = 20 * one * math.log(5) / .8; ck("a speed that changes evenly over 20 points", near(a, want, 1.3), f"{a:.2f} s, {want:.2f} expected")
    if "b" in PARTS:
        w0 = start(H + ball("0,null,0,2000", "8,null,0,2000", "8,20,0,5000", "8,100,0,0", "40,null,0,2000") + T); ck("two rests at one place: a warning", "second rest" in w0, w0); w = watch(); r = lambda p: [x[0] for x in w if x[2] and abs(x[1] - p) < .002]; d = [r(p)[-1] - r(p)[0] if r(p) else 0 for p in (0, 8, 40)]
        ck("a rest at the start, one at point 8 only, one before the end", all(near(x, 2, .5) for x in d), [round(x, 2) for x in d]); a = when(w, 18) - when(w, 9); ck("the second row's speed is not used either", near(a, 9 * one, .9), f"{a:.2f} s, {9 * one:.2f} expected")
        start(H + ball("6,null,0,4000") + T); t.wait("/status", lambda s: s["resting"], 90); time.sleep(1); t.call("POST", "/pause"); s = t.wait("/status", lambda s: s["state"] == "paused", 5); time.sleep(4); s = t.call("GET", "/status")[1]; ck("paused in a rest", s["state"] == "paused" and s["resting"] and abs(s["point"] - 6) < .002, s)
        t.call("POST", "/resume"); a = time.time(); t.wait("/status", lambda s: not s["resting"], 9); a = time.time() - a; ck("the pause doesn't count as rest", 1.7 < a < 3.7, f"{a:.2f} s left, about 3 expected")
        t.call("POST", "/stop"); t.wait("/status", lambda s: not s["playing"], 8)
        start(H + ball("6,null,0,60000") + T); t.wait("/status", lambda s: s["resting"], 90); time.sleep(3); a = time.time(); t.call("POST", "/stop"); s = t.wait("/status", lambda s: not s["playing"], 5); ck("Stop works in a rest", s is not None and s["state"] == "idle" and not s["resting"], f"{time.time() - a:.1f} s")
    if "c" in PARTS:
        # light on the play clock: it goes on while the ball rests, stops while paused, and also after the last point
        t.call("POST", "/dim?level=1"); start(H + light('0,all,"#400000",100,0,null', "5,all,null,0,0,4000") + ball("5,null,0,6000") + T); t.wait("/status", lambda s: s["resting"], 90); a = t.now(); time.sleep(2); t.call("POST", "/pause"); time.sleep(.8); p = [x for x in t.frames()][-1]; time.sleep(3); q = [x for x in t.frames()][-1]
        ck("a change in ms runs while the ball rests, and holds while paused", 0 < level(p[1]) < 12 and abs(level(p[1]) - level(q[1])) <= 1, f"{level(p[1])} and {level(q[1])} of 255"); t.call("POST", "/resume"); time.sleep(3); ck("then it goes on to its end", level([x for x in t.frames()][-1][1]) == 0); t.call("POST", "/stop"); t.wait("/status", lambda s: not s["playing"], 8)
        start(H + light('0,all,"#400000",100,0,null', "40,all,null,0,0,4000") + T); t.wait("/status", lambda s: not s["playing"], 60); p = [x for x in t.frames()][-1]; time.sleep(5); q = [x for x in t.frames()][-1]; ck("after the last point a change in ms runs to its end", level(p[1]) > 2 and level(q[1]) == 0, f"{level(p[1])} then {level(q[1])}")
        w0 = start(H + ball("3,500,0,0", "9,null,0,1000") + T); ck("a speed it can't read: a warning, the rest still counts", "1 speed or rest line can't be read" in w0, w0); t.call("POST", "/stop"); t.wait("/status", lambda s: not s["playing"], 8)
        w0 = start(H.replace(str(N), str(N - 1)) + ball("3,50,0,0") + T); s = t.wait("/status", lambda s: s["state"] == "moving", 30); ck("a changed track: drawn at its own pace, and it says so", "speeds and rests" in w0 and "speeds and rests ignored" in s["note"], (w0, s["note"])); t.call("POST", "/stop"); t.wait("/status", lambda s: not s["playing"], 8)
    if "d" in PARTS:
        # thousands of rows inside a few moves must neither lose the arm nor the way
        many = [f"{5 + i / 1000:.3f},{20 + i % 80},{'0.0005' if i % 2 else 0},{1 if i % 50 == 0 else 0}" for i in range(3000)]; start(H + ball(*many) + T); w = watch(secs=120); s = t.wait("/status", lambda s: s["state"] == "idle", 5) or {"fault": "still moving", "heap_low": 0}; ck("3,000 rows in three moves", max(x[1] for x in w) > 39 and s["fault"] == "" and s["heap_low"] > 40000, (w[-1], s["heap_low"]))
    log = open(OUT + NAME + "serial.log", errors="replace").read(); ck("no crash", not re.search(r"Guru|abort\(\)|panic", log)); ck("the elbow stayed on its own side", not t.catch())
t.result(); sys.exit(t.bad)
