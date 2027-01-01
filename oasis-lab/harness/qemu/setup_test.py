# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""The first setup from start to end on an emulated table whose measures are drawn by lot, done by an emulated person who sees only the ball and the ring.
setup_test.py <port> <case> [seed]     A run prints its seed; the same seed gives the same table and the same eyes.
  sound        a random table inside what the firmware should take: it must find the middle, unlock, and home by itself afterwards
  good         a table like the one we measured, with sharp eyes, from locked.bin (auth_test.py). Leaves ready.bin for the other tests
  blind        the elbow never switches the sensor: three yeses to going on, and then it stops     no-further   the same, but the first answer is no
  early | late   it does so where the firmware shouldn't accept it
  swap rev0 rev1   motors crossed or backwards          sensor0 sensor1  sensor dead or stuck      ring   the LEDs run the other way
  recover      a table that was set up before has lost its arm's place, with the ball 10 mm past the middle and the arm locked, as the real one on 2026-12-31:
               it gets this version over WiFi, and the setup brings the ball out. Needs ready.bin
  lost-no      as recover, without the update, and the person chooses the circles as the ball is in the middle: it must find the middle with them
  lost-blind   the same with a sensor that has failed, and a person who says yes each time: five yeses, then the circles, and it ends short of the catch
  lost-far     a good sensor, and the ball began further out: it asks on the way, goes on after a yes, and the setup ends as usual
  lost-untapped   the same failed sensor, and nobody taps: it stops and asks by itself, a no leads to the circles, and it ends short of the catch
  lean:N       the sensor's place differs by N steps with the side the shoulder came to its mark from: 17 to 19 on the real table, and v1.0.1 stopped there.
               Three setups in a row may not move the middle. Needs ready.bin
  late:N:P     a sensor at P that lets go N steps further in from the setup's own homing on. Up to 40 steps, and never beyond 475 in all, it must find it. Further:
               locked, the ball out again, and a second try stays short of the catch as well. So 25:430 passes, while 45:430 and 25:460 end that way.
               35:430 may end either way: 475 counts from the middle the person saw, and half a millimeter there is 18 steps
  again:HOW:WHERE   a short setup is broken off, and then the elbow's sensor fails. The next try must know where the arm stands, and end before the catch. Needs ready.bin.
               HOW: cut (the power), stop, or sound: a power cut, but the sensor is fine, so the next try must find the middle. WHERE: sense, circle, last (homing at its end)
  pushed       the arm was pushed while it stood still, and the setup that says so is stopped: what the table knew before may not count again. Needs ready.bin
  slip:N       as sound, but the answer N about circles or standing still is wrong: it must find the middle all the same. 2 when no N is given
  jam0:N jam1:N    a motor stops turning after N steps  taps   someone who always takes the first answer     stop   Stop, then on from there
A sound run takes about half an hour, most faults a minute or two. test_setup.c tries the decisions on many more tables and people."""
import math, os, random, shutil, sys, time
import measures
from table import *
PORT, CASE = int(sys.argv[1]), sys.argv[2]; SEED = int(sys.argv[3]) if len(sys.argv) > 3 else random.randrange(10**6); R = random.Random(SEED); NAME = "s-" + CASE.replace(":", "-") + (f"-{SEED}" if CASE.startswith(("sound", "blind", "slip", "lost-far")) else "")
GOOD = CASE == "good"; ONE = 360 / 43; CATCH = measures.CATCH
switch, play, at, half, out, ring, arm = (460, 0, 1500, 89, 1300, 308.0, 98.4) if GOOD else measures.draw(R).values()
if CASE in ("recover", "pushed", "lost-no", "lost-blind", "lost-untapped", "lost-far") or CASE.startswith(("lean", "late:", "again:")): switch, play, at, half, out, ring, arm = 460, 0, 1500, 89, -324, 308.0, 98.4
eye = 0 if GOOD else .3
if CASE == "early": switch = R.uniform(150, 270)
if CASE == "late": switch = R.uniform(500, 520)
turned = 1 if CASE == "ring" else -1              # LEDs run clockwise, theta doesn't
fault = "elbowblind" if CASE in ("blind", "no-further") else CASE if CASE.startswith(("swap", "rev", "sensor", "jam")) else ""
print(f"seed {SEED}: sensor lets go at {switch:.0f}, play {play:.0f}, mark at {at:.0f} and {2 * half:.0f} wide, ball starts {arm * math.sin(out / 10240 * math.pi):.0f} mm out, LED 1 at {ring:.0f} degrees, arm {arm:.1f} mm", flush=True)

def events(t, what='"ledc"'): return (json.loads(l) for l in open(OUT + t.name + "trace.jsonl").read().split("\n")[:-1] if what in l)
def last(t):
    """The newest motor event, read from the end: the trace grows to gigabytes."""
    with open(OUT + t.name + "trace.jsonl", "rb") as f:
        f.seek(0, 2); n = f.tell(); f.seek(max(0, n - 3000000)); l = [x for x in f.read().split(b"\n")[1:-1] if b'"ledc"' in x and b'"e"' in x]
    return json.loads(l[-1]) if l else {"p0": 0, "e": out}
def ball(t):
    """What the eye sees: how far out the ball is, in mm, and in which direction, in degrees."""
    m = last(t); s, e = (m["p0"] - at) / 10240 * 360, m["e"] / 10240 * 360; r = arm * math.sin(math.radians(e / 2)); return abs(r), (s - 90 + e / 2 + (180 if r < 0 else 0)) % 360
def off(a, b): return abs((a - b + 180) % 360 - 180)
def led_angle(i): return ring + turned * i * ONE
def colored(b):
    """How strongly each light stands out: by its color, where the rest of the ring is white."""
    c = [max(b[i:i + 3]) - min(b[i:i + 3]) for i in range(0, 129, 3)]; return c if max(c) > 30 else [sum(b[i:i + 3]) for i in range(0, 129, 3)]
def lit(t):
    """The direction of the middle of the marker, which is one to five lights wide, from what the ring was sent. Only pictures that
    left on time: when the computer is busy, the emulated ring gets some with a stray light in them, and says so (`late`)."""
    with open(OUT + t.name + "trace.jsonl", "rb") as f:
        f.seek(0, 2); n = f.tell(); f.seek(max(0, n - 4000000)); l = [x for x in f.read().split(b"\n")[1:-1] if b'"rmt"' in x and b'"bits":1032' in x and b'"late":0,' in x]
    b = bytes.fromhex(json.loads(l[-1])["bytes"]); p = [x if x > 30 else 0 for x in colored(b)]; x = sum(v * math.cos(math.radians(led_angle(i))) for i, v in enumerate(p)); y = sum(v * math.sin(math.radians(led_angle(i))) for i, v in enumerate(p)); return math.degrees(math.atan2(y, x)) % 360, sum(x > 0 for x in p)
def glow(t):
    """How many lights shine softly in white."""
    with open(OUT + t.name + "trace.jsonl", "rb") as f:
        f.seek(0, 2); n = f.tell(); f.seek(max(0, n - 4000000)); l = [x for x in f.read().split(b"\n")[1:-1] if b'"rmt"' in x and b'"bits":1032' in x and b'"late":0,' in x]
    b = bytes.fromhex(json.loads(l[-1])["bytes"]); return sum(b[i] == b[i + 1] == b[i + 2] > 25 for i in range(0, 129, 3))
def hue(t, n=1):
    """The color of the brightest light, in what the ring was sent: the newest, or n pictures back."""
    with open(OUT + t.name + "trace.jsonl", "rb") as f:
        f.seek(0, 2); k = f.tell(); f.seek(max(0, k - 4000000)); l = [x for x in f.read().split(b"\n")[1:-1] if b'"rmt"' in x and b'"bits":1032' in x and b'"late":0,' in x]
    b = bytes.fromhex(json.loads(l[-n])["bytes"]); g, r, b = max((b[i:i + 3] for i in range(0, 129, 3)), key=lambda x: max(x) - min(x)); return "white" if r == g == b else "pink" if r > b > g else "yellow" if r > g > b else "blue" if b > g > r else "green" if g > r == b else (r, g, b)
STEPS = {"light": (1,), "together": (2, 3), "distance": (2, 3), "closer": (4,), "roll": (4,), "pair": (4, 5, 6, 7), "still": (5, 6, 7), "middle": (7,), "further": (4, 5, 7), "risk": (4,), "blind": (4,), "short": (4,)}
HUES = {"closer": ("pink",), "roll": ("pink",), "pair": ("yellow", "blue"), "still": ("green",)}
class Watch:
    """The deepest the elbow has been, kept up while the run goes on."""
    def __init__(s, t): s.t, s.at, s.low = t, 0, out
    def look(s):
        with open(OUT + s.t.name + "trace.jsonl", "rb") as f:
            f.seek(s.at); d = f.read(); k = d.rfind(b"\n") + 1; s.at += k
        for l in d[:k].split(b"\n"):
            i = l.find(b'"e":')
            if i > 0 and b'"ledc"' in l: s.low = min(s.low, float(l[i + 4:-1]))
        return s.low

done = []
def person(t, stop_at=None, leave=None):
    """Answers what the page asks, until the setup ends, or comes to the question `leave`."""
    done.clear(); seen = [None, None]; no = 0; before = None; drawn = 0; was = "yellow"; slip = int((CASE.split(":") + [2])[1]) if CASE.startswith("slip") else 0; asked = []; w = Watch(t)
    while True:
        b = t.wait("/bench", lambda b: done.append((b["doing"], b.get("percent"), b["ask"])) or not b["busy"] or b["ask"] and b["no"] != no, 420); w.look()
        if b is None: t.check("it goes on", False, t.call("GET", "/bench")); return None, asked, w.low
        if not b["busy"]: return b, asked, w.low
        q, no = b["ask"], b["no"]; asked.append(q); time.sleep(.3); r, a = ball(t)
        if q == leave: return b, asked, w.low
        if q in HUES and hue(t) not in HUES[q]: t.check("the light has the color of its question", False, (q, hue(t)))
        if b["step"] not in STEPS[q]: t.check("the page shows the right step", False, (q, b["step"]))
        if stop_at and len(asked) >= stop_at: t.call("POST", "/bench/stop"); stop_at = None; continue
        if q == "light":
            i = min(range(43), key=lambda i: off(led_angle(i), a)); t.call("POST", "/bench/light?led=43"); t.check("one light, where the person puts it", t.call("POST", f"/bench/light?led={i}")[0] == 200); end = time.time() + 8; d, n = lit(t)
            while time.time() < end and (off(d, a) > ONE / 2 + .1 or n != 1): time.sleep(.3); d, n = lit(t)
            t.check("the rest of the ring is lit too, so that the sand shows", glow(t) >= 36, glow(t)); t.check("next to the ball", off(d, a) <= ONE / 2 + .1 and n == 1, (round(off(d, a), 1), n)); say = "yes"
        elif q == "together": d, _ = lit(t); say = "yes" if off(d, a) < 1.6 * ONE else "no"; print(f"  light {off(d, a):.0f} degrees from the ball")
        elif q == "distance": say = "yes" if abs(r - seen[0]) < 3 else "no"; print(f"  {r - seen[0]:+.1f} mm")
        elif q == "closer": say = "yes" if r < seen[1] - 1 else "no"
        elif q == "roll":
            say, to = "there", R.uniform(-10, 40) if CASE == "lost-blind" else R.uniform(-60, 20) if CASE == "lost-far" else R.gauss(0, 60) if eye else 0
            while CASE != "taps" and b["ask"] == "roll" and b["no"] == no and (last(t)["e"] > to or CASE == "lost-untapped"): time.sleep(.2); b = t.call("GET", "/bench")[1]; w.look()
            if b["ask"] != "roll" or b["no"] != no: print("  the ball stopped before the middle"); continue
            r, a = ball(t)
        elif q == "pair":
            c = hue(t); new = b["circles"] - drawn; old = first(t) if new > 1 else before; other = "blue" if c == "yellow" else "yellow"; d = r - old + R.gauss(0, eye)
            if (c == was) != (new > 1): t.check("the colors take turns", False, (c, was, new))
            was = c
            say = "same" if abs(d) < (.45 if eye else .25) else (c if d > 0 else other) + ("2" if max(r, old) >= 2 * min(r, old) else "")
        elif q in ("risk", "blind"): say = "no" if CASE == "lost-no" else "yes"
        elif q == "short": say = "yes" if last(t)["e"] > 0 else "no"
        elif q == "further": say = "no" if CASE.startswith("no-further") else "yes"
        elif q == "still": say = "yes" if r + R.gauss(0, eye / 3) < .7 else "no"
        else: say = "yes" if r < 1 else "no"
        if slip and q in ("pair", "still") and asked.count("pair") + asked.count("still") == slip: slip = 0; say = {"yellow": "blue", "blue": "yellow", "same": "yellow", "yes": "no", "no": "yes"}[say.strip("2")]; print("  a slip")
        if CASE == "taps": say = {"roll": "there", "pair": "yellow2"}.get(q, "yes")
        if q in ("distance", "pair"): before = r
        drawn = b["circles"]
        if q not in ("light", "together"): print(f"  {len(asked):2} {q}: ball {r:.1f} mm out, '{say}'", flush=True)
        seen = [seen[1], r]; n = t.call("POST", f"/bench/answer?no={no}&is={say}")[0]
        if n != 200: t.check("the answer is taken", False, (q, say, n))
        if len(asked) == 3: t.check("a second tap isn't taken for the next answer", t.call("POST", f"/bench/answer?no={no}&is={say}")[0] == 409)
def first(t):
    """The first of two circles: the distance the ball kept for most of a turn before the last one."""
    seg, prev = [], None
    with open(OUT + t.name + "trace.jsonl", "rb") as f:
        f.seek(0, 2); n = f.tell(); f.seek(max(0, n - TURNS)); f.readline()
        for l in f:
            if b'"ledc"' not in l: continue
            try: e = json.loads(l)
            except ValueError: continue
            if prev is None or abs(e["p0"] - prev) >= 256: seg.append((e["p0"], e["e"])); prev = e["p0"]
    end = seg[-1][0]; m = [x[1] for x in seg if 14000 < end - x[0] < 16500]
    return abs(arm * math.sin(math.radians(sorted(m)[len(m) // 2] / 10240 * 180)))
TURNS = 8_000_000
def mine(b): return b and b["result"]
if CASE == "pushed" or CASE.startswith("again:"):
    img = f"setup-{NAME}.tmp"; shutil.copy(OUT + "ready.bin", OUT + img); place(img, 1700); out = 1700; how, where = (CASE.split(":") + ["", ""])[1:3]
    def on(n, **env): return Table(PORT, NAME + n, 1500, IMG=img, KEEP="1", OASIS_THIN="1", OASIS_HOME=f"{at}:{half}:{out}", OASIS_TABLE=f"{switch}:{CATCH}:0", **env)
    with on("") as t:
        ck = t.check; t.up(); t.login(); start = lambda b: t.call("POST", "/bench/setup?ball=" + b)[0] == 200; end = lambda: t.wait("/bench", lambda b: not b["busy"], 20)
        if CASE == "pushed":
            ck("starts where the person says it isn't where it was", start("near")); time.sleep(2); t.call("POST", "/bench/stop"); b = end(); ck("stopped while it rolls out: the place isn't known", b and not b["known"], b); ck("so that way isn't open", not start("left"))
            ck("again", start("near")); b, _, _ = person(t, leave="closer"); t.call("POST", "/bench/stop"); b = end(); ck("the same later on", b and not b["known"], b); time.sleep(3); t.call("POST", "/home"); time.sleep(3); b = t.call("GET", "/bench")[1]; ck("and Home locks it", not b["unlocked"] and abs(last(t)["e"] - last(t)["e"]) < 1, b)
        else:
            ck("starts", start("left")); b, _, _ = person(t, leave={"sense": "closer", "circle": "still", "last": "middle"}[where]); ck("so far so good", b and b["ask"], b)
            if where != "circle":
                t.call("POST", f"/bench/answer?no={b['no']}&is=yes"); ck("it goes in past the middle", t.wait("/bench", lambda b: ("sensor responds" if where == "sense" else "Finding the middle") in b["doing"], 60) is not None); stop = time.time() + 90
                while time.time() < stop and not (last(t)["e"] < -150 and not (where == "last" and t.call("GET", "/bench")[1]["let_go"] == 0)): time.sleep(.1)
            if how == "stop": t.call("POST", "/bench/stop"); ck("stopped", end() is not None); time.sleep(4)
        m = last(t); bad = t.bad
    if CASE != "pushed":
        at, out = round(at - m["p0"]) % 10240, round(m["e"]); print(f"  broken off at {out}")
        with on("b", **({} if how == "sound" else {"OASIS_FAULT": "elbowblind"})) as t:
            ck = t.check; t.up(); t.login(); b = t.call("GET", "/bench")[1]; ck("it knows where the arm stands", b["known"] and b["quick"], b); ck("starts", t.call("POST", "/bench/setup?ball=left")[0] == 200); b, asked, low = person(t); ck("never as far as the catch", low > -CATCH and not t.catch(), round(low))
            ck("one question before the last steps, and none when the sensor is fine", 1 <= asked.count("further") <= 3 if how != "sound" else not asked.count("further"), asked); ck("finds the middle" if how == "sound" else "ends with the reason, locked", b and ((b["result"] == "done" and abs(last(t)["e"]) < 25) if how == "sound" else ("didn't respond" in b["result"] and not b["unlocked"])), b and b["result"]); t.bad += bad
    os.remove(OUT + img); t.name = "setup " + NAME; t.result(); sys.exit(bool(t.bad))
if CASE.startswith("lost-"):
    if CASE == "lost-far": out = 600
    img = f"setup-{NAME}.tmp"; shutil.copy(OUT + "ready.bin", OUT + img); place(img, None)
    with Table(PORT, NAME, 3500, IMG=img, KEEP="1", OASIS_THIN="1", OASIS_HOME=f"{at}:{half}:{out}", OASIS_TABLE=f"{switch}:{CATCH}:0", **({"OASIS_FAULT": "elbowblind"} if CASE in ("lost-blind", "lost-untapped") else {})) as t:
        ck = t.check; t.up(); t.login(); t.call("POST", "/home"); time.sleep(2); b = t.call("GET", "/bench")[1]; ck("locked, and lost", not b["unlocked"] and not b["known"] and b["ready"], b); ck("the setup brings the ball out", t.call("POST", "/bench/setup?ball=near")[0] == 200); b, asked, low = person(t)
        ck("it asks at the tap, then before every step", (asked.count("risk"), 0 if CASE == "lost-far" and asked.count("blind") <= 5 else asked.count("blind")) == {"lost-blind": (1, 5), "lost-no": (1, 0), "lost-far": (1, 0)}.get(CASE, (0, 0)) and (CASE not in ("lost-untapped", "lost-far") or "short" in asked), asked[:14]); ck("never as far as the catch", low > -CATCH and not t.catch(), round(low)); ck("then the circles" if CASE != "lost-far" else "the short way", b and (b["circles"] > 12) == (CASE != "lost-far"), b and b["circles"])
        if CASE in ("lost-no", "lost-far"): ck("done, in the middle", b and b["result"] == "done" and b["unlocked"] and abs(last(t)["e"]) <= 25, b and (b["result"], round(last(t)["e"], 1)))
        else: ck("and a last question before every 10 steps; then it is locked", asked.count("further") == 3 and "didn't respond" in b["result"] and not b["unlocked"], (asked.count("further"), b["result"]))
    os.remove(OUT + img); t.name = "setup " + NAME; t.result(); sys.exit(bool(t.bad))
if CASE == "recover":
    img = "setup-recover.tmp"; shutil.copy(OUT + "ready.bin", OUT + img); place(img, None)
    with Table(PORT, NAME, 1500, IMG=img, KEEP="1", OASIS_THIN="1", OASIS_HOME=f"{at}:{half}:{out}", OASIS_TABLE=f"{switch}:{CATCH}:0") as t:
        ck = t.check; t.up(); t.login(); t.call("POST", "/home"); time.sleep(2); b = t.call("GET", "/bench")[1]; ck("locked, and lost", not b["unlocked"] and not b["known"] and b["ready"], b); ck("nothing moved", last(t)["e"] == out)
        ck("the update is taken over the network", t.call("PUT", "/update", open(OUT + "fw-update.bin", "rb").read())[0] == 200); t.c = None; time.sleep(5); t.up(); t.cookie = None; ck("same password", t.login() == 200)
        b = t.call("GET", "/bench")[1]; s = t.call("GET", "/status")[1]; ck("still locked and standing still, and it was the update that restarted it", not b["unlocked"] and not b["known"] and b["ready"] and b["quick"] and s["started"] == "restarted by itself", s["started"])
        ck("no Home, no unlocking it into a move, after the restart too", [t.call("POST", p)[0] for p in ("/home", "/bench/unlock")] == [409] * 2); ck("the setup brings the ball out", t.call("POST", "/bench/setup?ball=near")[0] == 200); b, asked, low = person(t); e = last(t)["e"]
        ck("done after about 3 circles", b and b["result"] == "done" and b["unlocked"] and b["circles"] <= 5, b and (b["result"], b["circles"])); ck("in the middle, and never as far as the catch", abs(e) <= 25 and low > -CATCH and not t.catch(), (round(e, 1), round(low))); ck("learned this sensor", abs(b["let_go"] - switch) < 12, (b["let_go"], b["fold"]))
        t.call("PUT", "/files/x.thr", b"0 0\n0 1\n1 1\n"); time.sleep(4); t.call("POST", "/home"); ck("homes", t.wait("/status", lambda s: s["state"] == "homing", 5) and (t.wait("/status", lambda s: s["state"] in ("idle", "fault"), 200) or {}).get("state") == "idle"); t.call("POST", "/play?file=x.thr"); ck("and draws", t.wait("/status", lambda s: s["state"] == "moving", 90) is not None and t.wait("/status", lambda s: not s["playing"], 90) is not None and not t.call("GET", "/status")[1]["fault"])
    os.remove(OUT + img); t.name = "setup " + NAME; t.result(); sys.exit(bool(t.bad))
if CASE.startswith(("lean", "late:")):
    img = f"setup-{NAME}.tmp"; N = float(CASE.split(":")[1]); switch = float((CASE.split(":") + [switch])[2]); FAR = CASE.startswith("late") and N > min(40, 475 - switch); shutil.copy(OUT + "ready.bin", OUT + img); place(img, 1700); out = 1700; got = []
    with Table(PORT, NAME, 2400, IMG=img, KEEP="1", OASIS_THIN="1", OASIS_HOME=f"{at}:{half}:{out}", OASIS_TABLE=f"{switch}:{CATCH}:0", OASIS_FAULT=CASE) as t:
        ck = t.check; t.up(); t.login()
        if FAR:
            ck("starts", t.call("POST", "/bench/setup?ball=left")[0] == 200); b, asked, low = person(t); e = last(t)["e"]; ck("it asked before it went on", asked.count("further") >= 1, asked.count("further")); ck("it ends at the last move, locked, and the sensor isn't blamed", b and "never reached its mark" in b["result"] and not b["unlocked"] and b["ready"] and b["quick"] and b["once"], b)
            ck("never as far as the catch", low > -CATCH and not t.catch(), round(low)); ck("the ball is halfway out again", 1650 < e < 1760, round(e)); ck("no Home, no drawing", [t.call("POST", p)[0] for p in ("/home", "/play?file=a.thr")] == [409] * 2)
            ck("no unlocking after a failed setup", not b["can_unlock"] and t.call("POST", "/bench/unlock")[0] == 409); ck("it still knows where the arm stands", b["known"], b["known"]); ck("so the next try has its limit too", t.call("POST", "/bench/setup?ball=left")[0] == 200); b, asked, low = person(t)
            ck("which a sensor that moved this far is beyond: locked again", b and b["result"] not in ("done", "stopped") and not b["unlocked"], b and b["result"]); ck("and never as far as the catch", low > -CATCH and not t.catch(), round(low)); e = last(t)["e"]; ck("the ball is out again", e > 1600, round(e))
        for i in range(0 if FAR else 3):
            ck("starts", t.call("POST", "/bench/setup?ball=left")[0] == 200); b, asked, low = person(t); ck(f"setup {i + 1}", b and b["result"] == "done" and low > -CATCH and not t.catch(), b and b["result"]); time.sleep(3); t.call("POST", "/home"); t.wait("/status", lambda s: s["state"] == "homing", 5)
            t.wait("/status", lambda s: s["state"] in ("idle", "fault"), 200); b = t.call("GET", "/bench")[1]; got.append((b["fold"], round(last(t)["e"], 1), b.get("strayed"))); print("  fold, where homing ends, strayed:", got[-1], flush=True)
        if got: ck("no setup moves the middle", max(abs(g[1] - got[0][1]) for g in got) <= 6 and max(abs(g[0] - got[0][0]) for g in got) <= 6, got); ck("and it is where the person saw it", all(abs(g[1]) <= 25 for g in got), got)
    os.remove(OUT + img); t.name = "setup " + NAME; t.result(); sys.exit(bool(t.bad))
env = {"OASIS_HOME": f"{at:.0f}:{half:.0f}:{out:.0f}", "OASIS_THIN": "1", "OASIS_TABLE": f"{switch:.0f}:{CATCH}:{play:.0f}", **({"OASIS_FAULT": fault} if fault else {})}
img = f"setup-{NAME}.tmp"; shutil.copy(OUT + "locked.bin", OUT + img)
with Table(PORT, NAME, 3500, IMG=img, KEEP="1", **env) as t:
    ck = t.check; t.up(); t.login(); b = t.call("GET", "/bench")[1]; ck("a new table is locked and knows nothing", not b["unlocked"] and not b["ready"] and not b["known"], b)
    ck("so it can't unlock, home, or begin with the ball just anywhere", [t.call("POST", p)[0] for p in ("/bench/unlock", "/home", "/bench/setup?ball=left", "/bench/setup?ball=", "/bench/answer?no=0&is=yes", "/bench/light?led=1")] == [409, 409, 409, 400, 409, 409])
    T = time.time(); ck("starts", t.call("POST", "/bench/setup?ball=out")[0] == 200); b, asked, low = person(t, stop_at=(9 if b["quick"] else 11) if CASE == "stop" else None); print(f"'{mine(b)}' after {(time.time() - T) / 60:.0f} minutes, {b and b['circles']} circles; elbow at most {-low:.0f} steps past the middle")
    ck("never as far as the catch", low > -CATCH and not t.catch(), round(low)); much = [p for d, p, a in done if d.startswith("Drawing the first") and not a and p is not None]
    whole = "pair" in asked or not CASE.startswith(("jam", "swap", "rev", "ring"))        # such a table can be refused before the first circle is closed
    if whole: ck("the page can show how much of a long move is done", much and min(much) < 15 and max(much) > 85 and len(set(much)) > 20, much[:3] + much[-3:])
    else: ck("as far as it came, the page can show how much of the first circle is done", much == sorted(much) and (not much or 0 <= much[0] < 15 and much[-1] <= 100), much[:3] + much[-3:])
    ck("and while it asks there is none", all(p is None for d, p, a in done if a and a != "roll"))
    if CASE == "stop":
        ck("Stop ends it, and nothing is wrong", b["result"] == "stopped" and t.call("GET", "/status")[1]["fault"] == "" and not b["unlocked"], b); ck("it knows the way back out", b["known"]); now = last(t)["e"]; time.sleep(1)
        t.q.terminate(); t.q.wait(); t.c = None; time.sleep(.5); env["OASIS_HOME"] = f"{at:.0f}:{half:.0f}:{now:.0f}"; u = Table(PORT, NAME, 400, IMG=img, KEEP="1", **env); t.q = u.q; t.up(); t.login()
        ck("also after a power cut", t.call("GET", "/bench")[1]["known"]); t.call("POST", "/bench/setup?ball=left"); t.wait("/bench", lambda b: b["ask"] == "light", 60); ck("and goes back to where it began", abs(last(t)["e"] - out) < 45, (round(now), round(last(t)["e"]), round(out))); t.call("POST", "/bench/stop")
    elif CASE in ("sound", "good") or CASE.startswith("slip"):
        e = last(t)["e"]; ck("it is done, and unlocked", b["result"] == "done" and b["unlocked"] and b["ready"], b["result"]); ck("the ball is in the middle", abs(e) <= 25, round(e, 1)); ck("it learned where this elbow switches the sensor", abs(b["let_go"] - switch) <= 45, (b["let_go"], round(switch)))
        ck("all lights as before", t.call("GET", "/status")[1]["state"] == "idle"); time.sleep(4); n = time.time(); ck("homes by itself afterwards", t.call("POST", "/home")[0] == 200 and t.wait("/status", lambda s: s["state"] == "homing", 5) and t.wait("/status", lambda s: s["state"] != "homing", 120)["state"] == "idle"); ck("to the same middle", abs(last(t)["e"] - e) <= 6, round(last(t)["e"], 1))
        t.call("PUT", "/files/x.thr", b"0 0\n0 0.8\n"); t.call("POST", "/led?mode=follow&width=20&bright=1&color=ffffff"); t.call("POST", "/play?file=x.thr"); time.sleep(3); t.wait("/status", lambda s: not s["playing"], 200); time.sleep(1.5); r, a = ball(t); d, _ = lit(t); ck("the ring knows where the ball is", off(d, a) <= ONE + 1, (round(d), round(a)))
        ck("the owner may lock and unlock", [t.call("POST", "/bench/" + p)[0] for p in ("lock", "unlock")] == [200, 200]); t.call("DELETE", "/files/x.thr"); ck("never as far as the catch, in all of it", not t.catch())
        t.call("POST", "/bench/lock"); T = time.time(); ck("the setup again, now that the sensor is known to respond", t.call("GET", "/bench")[1]["quick"] and t.call("POST", "/bench/setup?ball=left")[0] == 200); b, asked, low2 = person(t); e = last(t)["e"]
        ck("takes about 3 circles", b and b["result"] == "done" and b["unlocked"] and b["circles"] <= 5, b and (b["result"], b["circles"], round((time.time() - T) / 60))); ck("and finds the middle again", abs(e) <= 25 and low2 > -CATCH and not t.catch(), (round(e, 1), round(low2)))
        if GOOD: ck("the ring back where the other tests expect it", t.call("POST", "/lights_at?deg=308")[0] == 200); t.call("POST", "/home"); time.sleep(3)         # cut off while it moves, so that the image holds no resting place: the other tests start the arm elsewhere
    elif CASE == "taps": ck("tapping gets nowhere", b["result"] != "done" and not b["unlocked"], b["result"])
    else:
        if CASE in ("blind", "no-further"): n = asked.count("further"); ck("it asks before it goes on, and stops by itself", n == (3 if CASE == "blind" else 1) and -low <= (476 if CASE == "blind" else 447) + 25, (n, round(low)))
        s = t.call("GET", "/status")[1]; ck("it refuses this table, and says so", "this table" in b["result"] and not b["unlocked"] and s["fault"] == b["result"], b["result"]); ck("and stays locked", [t.call("POST", p)[0] for p in ("/bench/unlock", "/home")] == [409, 409])
if GOOD and not t.bad: place(img, 2000); os.replace(OUT + img, OUT + "ready.bin")        # where the emulated arm stands when a test names no place
else: os.remove(OUT + img)
if not t.bad and not os.environ.get("KEEP_TRACE"): os.remove(OUT + t.name + "trace.jsonl")
t.name = "setup " + NAME; t.result(); sys.exit(bool(t.bad))
