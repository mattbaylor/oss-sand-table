# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Draw one THRL file on the emulated table and compare every light frame with the reference: play_test.py FILE [port]
The place comes from the frame itself: the best match near where the last one was. Also counts flashes (WCAG 2.3.1) in what really went out."""
import os, re, sys, time, bisect
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../format")); import thrl1
from table import *
data = open(sys.argv[1], "rb").read(); d = thrl1.parse(data); t = Table(int((sys.argv + ["8199"])[2]), "play", 700, IMG=os.environ.get("IMG", "ready.bin")); ck = t.check
def look(p): c = thrl1.map_to_table(d.light_at(p), 43, 308, True); k = min(1, 500 / max(1, 20 * sum(map(sum, c)))) * 255; return [v * k for r, g, b in c for v in (g, r, b)]
with t:
    t.up(); t.login(); t.call("POST", "/speed?mm_s=15"); ck("saved", t.call("PUT", "/files/p.thrl", data)[0] == 200); a = t.now(); t.call("POST", "/play?file=p.thrl"); at = []
    while True:
        x = t.now(); s = t.call("GET", "/status")[1]; at.append((x, s["point"], s["state"], s["note"], s["fault"]))
        if not s["playing"] and len(at) > 3: break
        time.sleep(.2)
    fr = [(x, b) for x, b in t.frames() if x > a]; go = next(x for x, p, st, *_ in at if st == "moving"); T = [x[0] for x in at]
    ck("no note, no fault", not any(x[3] or x[4] for x in at), at[-1][3:]); print(len(fr), "frames in", round(at[-1][0] - go), "s")
    gaps = [y[0] - x[0] for x, y in zip(fr, fr[1:]) if x[0] > go]; ck("frames keep coming", max(gaps) < .25, f"longest gap {max(gaps):.2f} s")
    bad = []; n = 0
    for x, b in fr[::max(1, len(fr) // 700)]:
        i = bisect.bisect(T, x)
        if x < go + .3 or i >= len(at) - 1: continue
        lo, hi = max(0, at[max(0, i - 2)][1] - .02), at[min(len(at) - 1, i + 1)][1] + .02; n += 1
        g = min(sum(sorted((abs(u - v) for u, v in zip(b, look(lo + (hi - lo) * k / 40))))[:-6]) / 123 for k in range(41)); g > 3 and bad.append((round(at[i][1], 2), round(g, 1)))
    ck("the lights are what the file says", len(bad) <= n * .02, f"{len(bad)} of {n} frames off: {bad[:8]}")
    Y = [(x, [(.2126 * b[k * 3 + 1] + .7152 * b[k * 3] + .0722 * b[k * 3 + 2]) / 255 for k in range(43)]) for x, b in fr if x > go]; most = 0
    mid = lambda i, k: sorted(q[1][k] for q in Y[max(0, i - 2):i + 3])[len(Y[max(0, i - 2):i + 3]) // 2]      # the emulator tears single frames; no eye sees 5 ms
    for k in range(43):
        turns = []; way = 0; lo = hi = Y[0][1][k]
        for i, (x, y) in enumerate(Y):
            v = mid(i, k); lo, hi = min(lo, v), max(hi, v)
            if way <= 0 and v - lo >= .1: turns.append(x); way = 1; lo = hi = v
            elif way >= 0 and hi - v >= .1: turns.append(x); way = -1; lo = hi = v
            elif way > 0 and v >= hi: lo = v
            elif way < 0 and v <= lo: hi = v
        most = max([most] + [(bisect.bisect_left(turns, q + 1) - i) / 2 for i, q in enumerate(turns)])
    ck("under three flashes a second", most <= 3, f"{most} at most, for one LED")
    log = open(OUT + t.name + "serial.log", errors="replace").read(); ck("no crash", not re.search(r"Guru|abort\(\)|panic", log))
t.result()
