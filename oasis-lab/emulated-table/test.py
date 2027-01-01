# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Goes through the emulated table as a person would, with no more to go by than the window shows. Start the container first. It ends with a new table.
test.py             everything. The first setup of the arm takes half an hour
test.py quick       without that setup, two minutes
test.py FAULT       the setup on a table with that fault, such as jam1:300: it must be refused. The faults are in run.py
TABLE_SEED picks the table. With 4711 the ball starts far out, with 9 near the middle, where a stuck elbow reaches its catch sooner.
WINDOW_PORT and TABLE_PORT as in compose.yaml."""
import http.client, json, math, os, sys, threading, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../harness/qemu"))
import table
from table import PASSWORD, Table
SEED = int(os.environ.get("TABLE_SEED") or 4711); W, P, ONE = int(os.environ.get("WINDOW_PORT", 8480)), int(os.environ.get("TABLE_PORT", 8443)), 360 / 43
def off(a, b): return abs((a - b + 180) % 360 - 180)

class Seen(Table):
    """The harness's own Table, but it starts nothing, and its eyes are the window's feed."""
    def __init__(s):
        s.port, s.name, s.bad, s.cookie, s.key, s.c = P, "", 0, None, None, None; s.ctx = table.ssl.create_default_context(); s.ctx.check_hostname = False; s.ctx.verify_mode = table.ssl.CERT_NONE
        s.about, s.ball, s.leds, s.ring, s.flat, s.run, s.lines = None, (0, 0), [0] * 129, [], [], None, 0; threading.Thread(target=s.look, daemon=True).start()
    def look(s):
        while True:
            try:
                c = http.client.HTTPConnection("localhost", W, timeout=30); c.request("GET", "/see"); r = c.getresponse(); what = ""
                while l := r.readline():
                    if l.startswith(b"event: "): what = l[7:-1].decode()
                    elif l.startswith(b"data: "): s.take(what, json.loads(l[6:]))
            except OSError: pass
            time.sleep(.5)
    def take(s, what, d):
        if what == "table": s.about = d
        elif what == "smooth": s.lines = 0
        elif what == "line": s.lines += len(d) // 2
        elif what == "frame":
            s.ball = d["ball"]; s.leds = d["leds"]; b = [round(v) for v in s.leds]; s.ring.append((time.time(), bytes(b[i - i % 3 + (1, 0, 2)[i % 3]] for i in range(129)))); s.circles()
    def frames(s): return iter(list(s.ring))
    def at(s): x, y = s.ball; return 100 * math.hypot(x, y), math.degrees(math.atan2(y, x))
    def circles(s):
        """Keeps the radius of each whole circle the ball drew."""
        r, a = s.at()
        if s.run and abs(r - s.run[0]) < .35:
            s.run[1] += (a - s.run[2] + 180) % 360 - 180; s.run[2] = a
            if abs(s.run[1]) > 300 and not s.run[3]: s.flat.append(r); s.run[3] = True
        else: s.run = [r, 0, a, False]
    def lit(s):
        """Where the marker's middle is, and how many LEDs wide it is. The soft white around it doesn't count."""
        p = [max(s.leds[i:i + 3]) - min(s.leds[i:i + 3]) for i in range(0, 129, 3)]; on = [-i * ONE for i in range(43) if p[i] > 60]
        return (math.degrees(math.atan2(sum(math.sin(math.radians(a)) for a in on), sum(math.cos(math.radians(a)) for a in on))) if on else 0), len(on)
    def hue(s): r, g, b = max((s.leds[i:i + 3] for i in range(0, 129, 3)), key=lambda x: max(x) - min(x)); return "yellow" if r > b else "blue"
    def do(s, path, **b):
        c = http.client.HTTPConnection("localhost", W, timeout=30); c.request("POST", path, json.dumps(b), {"Content-Type": "application/json"}); return c.getresponse().status
    def until(s, f, secs=30):
        end = time.time() + secs
        while time.time() < end and not f(): time.sleep(.1)
        return f()

def person(t):
    """Answers the first setup's questions by what the window shows."""
    seen, no, n, before, drawn = [None, None], 0, 0, None, 0
    while True:
        b = t.wait("/bench", lambda b: not b["busy"] or b["ask"] and b["no"] != no, 420)
        if not b or not b["busy"]: return b
        q, no = b["ask"], b["no"]; n += 1; time.sleep(.6); r, a = t.at()
        if q == "light":
            k = min(range(43), key=lambda i: off(-i * ONE, a)); t.call("POST", f"/bench/light?led={k}"); t.check("one light, where the person puts it", t.until(lambda: t.lit()[1] == 1 and off(t.lit()[0], a) <= ONE / 2 + .5, 10), t.lit()); say = "yes"
        elif q == "together": say = "yes" if off(t.lit()[0], a) < 1.6 * ONE else "no"
        elif q == "distance": say = "yes" if abs(r - seen[0]) < 3 else "no"
        elif q == "closer": say = "yes" if r < seen[1] - 1 else "no"
        elif q == "roll":
            while b["ask"] == "roll" and b["no"] == no and r > .5: time.sleep(.1); r, a = t.at(); b = t.call("GET", "/bench")[1]
            if b["ask"] != "roll" or b["no"] != no: continue                  # it stopped by itself, before the middle
            say = "there"
        elif q == "pair":       # the newest circle has the marker's color, the one before it the other
            old = t.flat[-2] if b["circles"] - drawn > 1 else before; d = r - old; c = t.hue(); say = "same" if abs(d) < .25 else (c if d > 0 else {"yellow": "blue", "blue": "yellow"}[c]) + ("2" if max(r, old) >= 2 * min(r, old) else "")
        elif q == "still": say = "yes" if r < .7 else "no"
        else: say = "yes" if r < 1 else "no"
        print(f"  {n:2} {q}: ball {r:.1f} mm out, '{say}'", flush=True); seen = [seen[1], r]; drawn = b["circles"]; before = r if q in ("distance", "pair") else before; t.call("POST", f"/bench/answer?no={no}&is={say}")

def raw(method, path, body=None, **h):
    c = http.client.HTTPConnection("127.0.0.1", W, timeout=10); c.request(method, path, body, h); return c.getresponse().status
def sign_in(t):
    t.up(); code = t.ring_code(time.time()); t.check("the ring's code can be read in the window", bool(code), code); t.check("and signs in", t.login(code) == 200)
    n = t.call("POST", "/password", {"password": PASSWORD})[0]; t.check("a password is chosen", n == 200 and t.call("GET", "/session")[1]["access"] == "full")

t = Seen(); ck = t.check; ck("the window shows the table", t.until(lambda: t.about and t.about["on"])); J = {"Content-Type": "application/json"}
ck("other sites get nothing", [raw("GET", "/see", Host="evil.example"), raw("POST", "/power", "{}", Host="evil.example", **J), raw("POST", "/power", "{}", Origin="http://evil.example", **J), raw("POST", "/power", "{}", Origin="null", **J), raw("POST", "/power", "{}")] == [403] * 5)
ck("nonsense is refused", [raw("POST", "/new", '{"seed":-1}', **J), raw("POST", "/break", '{"fault":"x"}', **J), raw("POST", "/button", '{"seconds":60}', **J), raw("POST", "/power", "[]", **J), raw("POST", "/power", " " * 2000, **J), raw("GET", "/../run.py")] == [400] * 4 + [413, 404] and t.about["on"])
ck("a new table", t.do("/new", seed=SEED) == 200 and t.until(lambda: t.about["seed"] == SEED and t.about["on"])); t.ring.clear(); t.cookie = t.c = None; was = t.about["measures"]; sign_in(t)
HOW = (sys.argv + [""])[1]
if HOW not in ("", "quick"):
    t.do("/break", fault=HOW); ck("it is broken, and on", t.until(lambda: t.about["fault"] == HOW and t.about["on"])); t.c = None; t.up(); t.login(); ck("the setup starts", t.call("POST", "/bench/setup?ball=out")[0] == 200); b = person(t)
    s = t.call("GET", "/status")[1]; ck("the setup refuses this table, says why, and stays locked", b and b["result"] not in ("done", "stopped") and s["fault"] == b["result"] and not b["unlocked"], (b["result"], s["fault"])); ck("the elbow stayed away from its catch", not t.about["caught"]); t.name = "emulated table with " + HOW; t.result(); sys.exit(bool(t.bad))
if not HOW:
    T = time.time(); ck("the setup starts", t.call("POST", "/bench/setup?ball=out")[0] == 200); b = person(t); print(f"'{b and b['result']}' after {(time.time() - T) / 60:.0f} minutes")
    ck("the setup finds the middle and unlocks", b and b["result"] == "done" and b["unlocked"], b); ck("the ball is in the middle", t.at()[0] < 1, t.at()); ck("and the elbow never came near its catch", not t.about["caught"])
    t.do("/smooth"); ck("the sand is smooth", t.until(lambda: t.lines < 3)); t.call("PUT", "/files/x.thr", b"0 0\n0 0.8\n6.283 0.8\n"); t.call("POST", "/play?file=x.thr"); far = t.until(lambda: t.at()[0] > 70, 200); ck("it draws", far and t.until(lambda: not t.call("GET", "/status")[1]["playing"], 200) and t.lines > 300, (t.at(), t.lines))
    ck("where the file says", abs(t.at()[0] - .8 * .97 * t.about["measures"]["arm"]) < 1.5 and off(t.at()[1], -t.about["measures"]["ring"]) < ONE, t.at())      # theta 0 is the shoulder's mark, and the window counts from LED 1
    place = t.at(); t.do("/power", on=False); ck("the plug is out: dark, and nobody answers", t.until(lambda: not t.about["on"] and not any(t.leds))); time.sleep(1); ck("the ball stays where it was", abs(t.at()[0] - place[0]) < .5, (place, t.at()))
    t.do("/power", on=True); t.c = None; t.up(); ck("the password is remembered", t.login() == 200); ck("so are the setup and the drawing", t.call("GET", "/bench")[1]["unlocked"] and [f["name"] for f in t.call("GET", "/files")[1]] == ["x.thr"])
    t.call("POST", "/home"); t.wait("/status", lambda s: s["state"] == "homing", 5); ck("it finds the middle by itself", t.wait("/status", lambda s: s["state"] != "homing", 120)["state"] == "idle" and t.until(lambda: t.at()[0] < 1, 3), t.at())
t0 = time.time(); ck("the button is held", t.do("/button", seconds=10) == 200 and t.do("/button", seconds=5) == 409); ck("ten seconds bring a new code", t.wait("/session", lambda s: s["code"], 20) is not None); ck("which signs in", t.login(t.ring_code(t0 + 11)) == 200)
t.do("/break", fault="sensor1"); ck("something breaks, and the table starts again", t.until(lambda: t.about["fault"] == "sensor1" and t.about["on"])); t.c = None; ck("it comes back", bool(t.up())); t.do("/break", fault="")
ck("another table by lot", t.do("/new") == 200 and t.until(lambda: t.about["seed"] != SEED and t.about["measures"] != was)); t.c = t.cookie = None; s = t.up(); ck("it knows nobody", not s["has_password"] and s["code"], s); t.name = "emulated table"; t.result(); sys.exit(bool(t.bad))
