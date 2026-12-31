# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""End-to-end check of our firmware in the harness: python3 fw_test.py
Draws a .thrl file, then judges the line by what the motor coils did, and every light frame against format/thrl1.py at
the place where the ball really was.  fw_test.py judge = only judge the last recording again."""
import bisect, json, math, os, sys, time
import sand
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../format")); import thrl1
from table import Table, OUT, PASSWORD
bad = 0; T0 = None
def call(*a): return T0.call(*a)
def check(name, ok, info=""):
    global bad; bad += not ok; print(("ok    " if ok else "FAIL  ") + name, info, flush=True)
def st(): return call("GET", "/status")[1]
def wait(f, secs):
    end = time.time() + secs
    while time.time() < end:
        s = st()
        if f(s): return s
        time.sleep(.2)
N = 60; P = math.pi
line = [(i/N*2*P, i/N*.5) for i in range(N + 1)] + [(2*P + i/N*2*P, .5 + .25*math.sin(5*i/N*2*P)) for i in range(1, 31)] + [(3*P, 0), (4*P, 0), (4*P, .5)]
light = ["#@ thrl: 1", "#@ title: Test", "#@ leds: 43", f"#@ points: {len(line)}", "#@ light[11]{point,leds,color,level,fade}:",
  '#@   0,all,"#000060",60,0', '#@   0,0-9 20,"#ff4080",100,0', '#@   20.5,0-4,"#00ff00",80,30.25', '#@   30,3,null,30,5', '#@   60,20,null,0,4.5', '#@   66.25,20,"#ffff00",100,3',
  '#@   70,41-1,"#ffffff",null,0', '#@   75.125,5-9,null,20,14', '#@   91.5,30,"#ff00ff",100,0', '#@   92,30,"#00ffff",50,1', '#@   92.5,all,"#402010",80,9']
thr = "\n".join(light + [f"{a:.5f} {b:.5f}" for a, b in line]).encode() + b"\n"
doc = thrl1.parse(thr); assert len(doc.problems) == 1 and "past the last point" in doc.problems[0][1], doc.problems
def drive():
    global T0
    with Table(8080, "", 330, IMG="ready.bin") as T0:
        T0.up(); check("signs in", T0.login() == 200); s = st()
        check("boots and answers", s["state"] == "unhomed", s)
        check("bad names refused", [call("PUT", "/files/" + n, b"0 0\n")[0] for n in ("a.txt", "..%2fx.thr", "a/b.thr", "x" * 40 + ".thr", ".thrl")] == [400] * 5)
        check("bad light refused", call("POST", "/led?mode=arc&dir=abc")[0] == 400 and call("POST", "/led?mode=disco")[0] == 400)
        check("missing file", call("POST", "/play?file=none.thr")[0] == 404)
        check("upload, list, read back", call("PUT", "/files/test.thrl", thr)[0] == 200 and call("GET", "/files")[1] == [{"name": "test.thrl", "size": len(thr), "changed": call("GET", "/files")[1][0]["changed"]}] and call("GET", "/files/test.thrl")[1].encode() == thr)
        call("POST", "/speed?mm_s=10")
        check("play starts by homing", call("POST", "/play?file=test.thrl")[0] == 200 and wait(lambda s: s["state"] == "homing", 3) is not None)
        s = wait(lambda s: s["state"] in ("moving", "fault"), 90); check("homes, then draws", bool(s) and s["state"] == "moving", s)
        check("cannot delete the file being played", call("DELETE", "/files/test.thrl")[0] == 409)
        time.sleep(2); call("POST", "/pause"); check("pauses", wait(lambda s: s["state"] == "paused", 5) is not None)
        a = st(); time.sleep(1); b = st(); check("holds still while paused", (a["theta"], a["rho"]) == (b["theta"], b["rho"]) and b["led"]["mode"] == "pattern")
        call("POST", "/resume"); s = wait(lambda s: not s["playing"], 240); check("finishes", s is not None and abs(s["rho"] - .5) < .01 and abs(s["theta"] - 4*P) < .01, s)
        time.sleep(4)
if sys.argv[1:] != ["judge"]: drive()
ev = [json.loads(l) for l in open(OUT + "trace.jsonl").read().split("\n")[:-1]]
# rising edges while homing: shoulder's mark fast, slowly, and coming back to its middle; then the elbow's, 460 before folded
edge = [e for e in ev if e["dev"] == "home" and e["level"]][:4]; t0 = edge[-1]["t"] / 1e9
pts = [p for p in sand.path(OUT + "trace.jsonl", (edge[-1]["p0"], edge[-1]["p1"] + 460), gap=.4)[1] if p[0] > t0]
pts = pts[next(k for k, p in enumerate(pts) if p[3] < 1.0):]; sand.svg(pts, OUT + "test.svg")
R = 95.45                              # rho 1, mm
h0, h1 = edge[-1]["p0"], edge[-1]["p1"] + 460
fold = min((e["p1"] - h1) - .2 * (e["p0"] - h0) for e in ev if e["dev"] == "ledc" and e["t"] / 1e9 > pts[0][0] + 1.5)      # homing opens onto folded from 460 past it
# the wanted line, finely cut, with distance and the point number reached
fine = []; prev = None
for k, q in enumerate(doc.points):
    if prev: fine += [(prev[0] + (q[0] - prev[0]) * u / 40, prev[1] + (q[1] - prev[1]) * u / 40, k - 1 + u / 40) for u in range(1, 41)]
    prev = q
xy = [(R * r * math.cos(t), R * r * math.sin(t)) for t, r, _ in fine]
# follow the ball along that line, always forwards
i = 0; err = 0.; track = []
for t, x, y, _ in pts:
    j = min(range(i, min(i + 60, len(xy))), key=lambda k: math.hypot(x - xy[k][0], y - xy[k][1])); i = j
    err = max(err, math.hypot(x - xy[j][0], y - xy[j][1])); track.append((t, fine[j][2], math.degrees(fine[j][0])))
check("coils traced the whole line within 1.5 mm", err < 1.5 and i > len(xy) - 5, f"{err:.2f} mm, {len(pts)} points, reached {i} of {len(xy)}")
when = lambda s: next(t[0] for t in track if t[1] >= s - 1e-6)
led = [e for e in ev if e["dev"] == "rmt"]; full = [e for e in led if e["bits"] == 1032]
check("LED frames complete", len(full) > .99 * len(led), f"{len(full)} of {len(led)}; bit timing {full[-1]['t0h']}/{full[-1]['t1h']} ns")
# replay the light with the reference reader, plus the firmware's softening, and compare every frame
mid = [p for p in pts if p[3] < 1.5 and p[0] > when(90.2)]; gone = mid[-1][0] - mid[0][0] if mid else 9
check("goes to the centre, turns the shoulder half round there", 22 < gone < 32, f"{gone:.1f} s within 1.5 mm of it")
check("and never through it: the elbow stays on its side", fold > -8 and not any(e["dev"] == "catch" for e in ev), f"at most {-fold:.1f} steps past folded, of 10240 a turn")
P0 = [t[0] for t in track]
def place(t): k = bisect.bisect_right(P0, t) - 1; return 0. if k < 0 else track[k][1]
def look(pl):
    c = thrl1.map_to_table(doc.light_at(pl), 43, 308, True); k = min(1, 500 / max(1, 20 * sum(map(sum, c)))) * 255      # the table's own power limit
    return [v * k for r, g, b in c for v in (g, r, b)]
T0S = next(e['t'] for e in full if max(abs(a - b) for a, b in zip(look(0), bytes.fromhex(e['bytes']))) <= 1) / 1e9      # play begins, before homing
def late(px, looks):
    # The emulator refills the light's 192-bit buffer in halves, and sometimes late: then what was sent 24 bytes earlier comes out again, from
    # some bit on until the half ends. True when that explains every wrong byte.
    def near(v, i): return any(abs(v - l[i]) <= 6 for l in looks)
    def cut(i): return any(near(px[i] & (0xFF00 >> s & 0xFF) | (int(l[i]) & 0xFF >> s), i) and px[i] & 0xFF >> s == px[i - 24] & 0xFF >> s for s in range(8) for l in looks)
    return all(near(p, i) or i >= 24 and (abs(p - px[i - 24]) <= 1 or near(p, i - 24) or cut(i)) for i, p in enumerate(px))
torn = 0; memo = {}; m = miss = 0; worst = (0,); show = []
for e in full:
    t = e["t"] / 1e9; a, b = place(t - .15), place(t + .05)
    # at the very centre the coils show how far the turn has come only roughly, so allow the whole turn there
    if any(91 - .1 < x < 92 for x in (a, b)): a, b = min(a, 90.9), max(b, 92)
    if t < T0S: continue
    seen = [memo.setdefault(x, look(x)) for x in sorted({round(a, 2), round(b, 2), *(round(r.point, 3) for r in doc.rows if a <= r.point <= b), *(round(r.point - .001, 3) for r in doc.rows if a <= r.point <= b)})]
    px = bytes.fromhex(e["bytes"]); gap = max(max(min(v) - p, p - max(v)) for p, *v in zip(px, *seen)); m += 1; off = gap > 6
    if off and late(px, seen): torn += 1; continue
    miss += off; worst = max(worst, (round(gap, 1), round(t - P0[0], 2), a, b))
    if gap > 6: show.append((round(t - P0[0], 2), round(a, 2), round(b, 2), round(gap)))
check("every light frame is right for the ball's place", m > 1000 and miss <= .001 * m and torn < .03 * m, f"{m} frames, {torn} torn by the emulator, {miss} off by over 6 of 255, worst {worst} {show[:4]} {show[4::max(1, len(show) // 12)]}")
k30 = next(j for j in range(43) if (37 - j) % 43 == 30)      # the file's LED 30 on this ring: turned 37 LEDs (308 degrees), clockwise
pink = [e["t"] / 1e9 for e in full if (lambda p: p[1] > 60 and p[2] > 60 and p[0] < 5)(bytes.fromhex(e["bytes"])[3 * k30:3 * k30 + 3])]
check("a change half way through the turn at the centre", bool(mid and pink) and .35 < (pink[0] - mid[0][0]) / gone < .65, f"pink {pink[0] - mid[0][0]:.1f} s into it" if pink else "never")
check("the final look is exact and stays", max(abs(a - b) for a, b in zip(look(len(line) - 1), bytes.fromhex(full[-1]["bytes"]))) <= 1)
print("RESULT", "PASS" if not bad else f"{bad} FAILED")
