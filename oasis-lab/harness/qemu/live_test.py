# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""The live feed, against what the emulator saw on the pins: live_test.py [PORT] [IMAGE] [SAMPLE.jsonl]
Draws a file with light, a pause and a turn at the centre, and compares the feed with the recorded coils and light."""
import bisect, http.client, json, math, os, re, sys, threading, time
from table import *
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8176; IMG = sys.argv[2] if len(sys.argv) > 2 else "ready.bin"
N = 60; pts = [(i / 10, .6 * (1 - i / 24)) for i in range(25)] + [(2.4 + math.pi / 2 * k / 8, 0) for k in range(1, 9)] + [(2.4 + math.pi / 2 + i / 10, .6 * i / 27) for i in range(1, 28)]
FILE = f'#@ thrl: 1\n#@ leds: 43\n#@ points: {N}\n#@ light[5]{{point,leds,color,level,fade}}:\n#@   0,all,"#4080ff",30,0\n#@   5,0-10,"#ff4000",60,6\n#@   20,all,"#ffffff",10,4\n#@   30,20-30,"#00ff40",80,3\n#@   45,all,"#ff8000",40,8\n' + "".join(f"{a:.5f} {r:.5f}\n" for a, r in pts)
assert len(pts) == N
class Watch(threading.Thread):
    def __init__(s, t, path="/live", key=None):
        super().__init__(daemon=True); s.got, s.end = [], None; s.c = http.client.HTTPSConnection("127.0.0.1", t.port, timeout=10, context=t.ctx)
        s.c.request("GET", path, headers={"Authorization": "Bearer " + key} if key else {"Cookie": "s=" + t.cookie}); s.r = s.c.getresponse(); s.status = s.r.status
        if s.status == 200: s.start()
        else: s.body = s.r.read().decode()
    def run(s):
        kind = None
        try:
            for l in s.r:
                l = l.decode().rstrip("\n")
                if l.startswith("event: "): kind = l[7:]
                elif l.startswith("data: "): s.got.append((time.time(), kind, json.loads(l[6:])))
        except Exception as e: s.end = repr(e)
        s.end = s.end or "ended"
    def of(s, kind): return [d for _, k, d in s.got if k == kind]
    def close(s): s.c.sock and s.c.sock.shutdown(2) if s.c.sock else s.r.fp.raw._sock.shutdown(2)
def binary(t, path):
    c = http.client.HTTPSConnection("127.0.0.1", t.port, timeout=15, context=t.ctx); c.request("GET", path); r = c.getresponse(); return r.status, r.headers, r.read()
with Table(PORT, "live", 420, IMG=IMG) as t:
    ck = t.check; t.up(); ck("a stranger gets nothing", t.call("GET", "/live")[0] == 401 and t.call("PUT", "/editor", b"x")[0] == 401); t.login()
    n, k = t.call("POST", "/keys/add", {"name": "live"}); key = k["key"]; ck("bad rates refused", [t.call("GET", "/live?hz=" + h)[0] for h in ("0", "31", "x")] == [400] * 3)
    ck("another site is refused", t.call("GET", "/live", Origin="https://evil.example")[0] == 403)
    n, h, _ = binary(t, "/editor"); ck("the built-in editor comes, packed", n == 200 and h["Content-Encoding"] == "gzip"); page = b"<!doctype html><title>x</title>" + os.urandom(100000).hex().encode(); ck("a key can't replace the page", t.call("PUT", "/editor", page, Cookie="x=1", Authorization="Bearer " + key)[0] == 403)
    ck("the owner can, and anyone reads it", t.call("PUT", "/editor", page)[0] == 200); n, h, b = t.raw("GET", "/editor", Cookie="x=1"); ck("as a page", n == 200 and b.encode() == page and h["Content-Type"].startswith("text/html") and "connect-src 'self'" in h["Content-Security-Policy"], (n, len(b)))
    ck("and it isn't among the drawings", t.call("GET", "/files")[1] == [])
    a, b, c = Watch(t), Watch(t, "/live?hz=10", key), Watch(t, "/live?hz=5", key); d = Watch(t); ck("three watch, a fourth is told no", (a.status, b.status, c.status, d.status) == (200, 200, 200, 503), getattr(d, "body", ""))
    time.sleep(3); f = a.of("frame"); ck("before homing the ball is unknown", f and f[-1]["state"] == "unhomed" and f[-1]["theta"] is None and f[-1]["rho"] is None); ck("a quiet table sends about one a second", 2 <= len(f) <= 12, len(f))
    ck("starts with hello, drawing, settings", [k for _, k, _ in a.got[:3]] == ["hello", "drawing", "settings"], a.got[:3]); ck("nothing drawn yet", a.of("drawing")[0] == {"run": 0, "playing": False, "file": "", "points": 0, "light": False, "note": ""})
    assert t.call("PUT", "/files/turn.thrl", FILE.encode())[0] == 200 and t.call("POST", "/play?file=turn.thrl")[0] == 200
    t.wait("/status", lambda s: s["point"] > 8, 120); t.call("POST", "/pause"); t.wait("/status", lambda s: s["state"] == "paused", 10); time.sleep(2); t.call("POST", "/speed?mm_s=9"); t.call("POST", "/resume")
    busy = [t.call("GET", "/status")[0] for _ in range(20)]; ck("the table still answers with three watching", busy == [200] * 20)
    c.close(); t.wait("/status", lambda s: not s["playing"], 240); time.sleep(1.5); e = Watch(t); ck("a place comes free again", e.status == 200); t.call("POST", "/keys/remove", {"name": "live"}); time.sleep(3); ck("a cancelled key's feed ends", b.end is not None, b.end); ck("the other goes on", a.end is None)
    time.sleep(.5); F = a.of("frame"); D = a.of("drawing"); print(len(F), "frames", D, a.of("settings"))
    ck("drawing told: start and end", [(x["run"], x["playing"]) for x in D] == [(0, False), (1, True), (1, False)] and D[1] == {"run": 1, "playing": True, "file": "turn.thrl", "points": N, "light": True, "note": ""})
    seen = [x["state"] for x in F]; ck("states in order", [s for i, s in enumerate(seen) if not i or seen[i - 1] != s] == ["unhomed", "homing", "idle", "moving", "paused", "moving", "idle"] or [s for i, s in enumerate(seen) if not i or seen[i - 1] != s] == ["unhomed", "homing", "moving", "paused", "moving", "idle"], [s for i, s in enumerate(seen) if not i or seen[i - 1] != s])
    ck("speed change told", [x["speed"] for x in a.of("settings")][-1] == 9); ts = [x["t"] for x in F]; mv = [(p["t"], q["t"]) for p, q in zip(F, F[1:]) if p["state"] == q["state"] == "moving"]; gaps = sorted(q - p for p, q in mv); ck("about 20 a second while it moves", 45 <= gaps[len(gaps) // 2] <= 60 and gaps[int(.99 * len(gaps))] < 250, (gaps[len(gaps) // 2], gaps[int(.99 * len(gaps))], gaps[-1]))
    T = [json.loads(l) for l in open(OUT + "livetrace.jsonl").read().split("\n")[:-1] if '"ledc"' in l or '"rmt"' in l]
# The coils: motor positions as the emulator decoded them from the pins. The feed's clock starts a little after the emulator's: find by how much.
watched = a.got
M = [(e["t"] / 1e9, e["p0"], e["p1"]) for e in T if e["dev"] == "ledc"]; R = 10240; MT = [m[0] for m in M]
def ball(m0, m1, h0, h1): f = ((m1 - h1) - .2 * (m0 - h0)) / R * 2 * math.pi; return (m0 - h0) / R * 2 * math.pi - math.pi / 2 + f / 2, math.sin(f / 2) / .97
mv = [x for x in F if x["theta"] is not None and x["state"] in ("moving", "paused")]
import statistics
def at(ts): i = bisect.bisect_right(MT, ts) - 1; return M[max(i, 0)]
idle = [x for x in F if x["state"] in ("moving", "idle") and x["rho"] is not None]
def err(shift):
    x0 = idle[0]; h = at(x0["t"] / 1000 + shift)[1:]
    return max(math.hypot(r * math.cos(a) - x["rho"] * math.cos(x["theta"]), r * math.sin(a) - x["rho"] * math.sin(x["theta"])) for x in mv[::5] for _, p, q in [at(x["t"] / 1000 + shift)] for a, r in [ball(p, q, *H)])
# folded and still, right after homing: take the coils' place there as zero
i0 = next(i for i, x in enumerate(F) if x["rho"] is not None)
best = (9, 0)
for s in [i / 50 for i in range(-10, 60)]:
    H = at(F[i0]["t"] / 1000 + s)[1:]; f0 = 2 * math.asin(min(1, F[i0]["rho"] * .97)); th = F[i0]["theta"]
    m0 = (th + math.pi / 2 - f0 / 2) / (2 * math.pi) * R; H = (H[0] - m0, H[1] - (f0 / (2 * math.pi) * R + .2 * m0)); best = min(best, (err(s), s))
t.check("the ball is where the coils put it", best[0] * 95.4 < 1, f"at most {best[0] * 95.4:.2f} mm apart over {len(mv)} frames, clocks {best[1]:.2f} s apart")
# The light: every feed value against the mean of the ring's frames around then
L = [(e["t"] / 1e9, bytes.fromhex(e["bytes"])) for e in T if e["dev"] == "rmt" and e["bits"] == 1032]; LT = [l[0] for l in L]; worst = []; cur = None
for x in F:
    if "leds" in x: cur = x["leds"]
    if cur is None or x["state"] not in ("moving", "paused"): continue
    a, b = bisect.bisect_left(LT, x["t"] / 1000 + best[1] - .12), bisect.bisect_right(LT, x["t"] / 1000 + best[1] + .08); W = [l[1] for l in L[a:b]]
    if W: worst.append(sorted(max(0, min(w[i // 3 * 3 + (1, 0, 2)[i % 3]] for w in W) - v, v - max(w[i // 3 * 3 + (1, 0, 2)[i % 3]] for w in W)) for i, v in enumerate(cur))[-1])
worst.sort(); t.check("the light is what went out on the wire", len(worst) > 200 and worst[int(.97 * len(worst))] <= 1.01, f"{len(worst)} frames: 97% within {worst[int(.97 * len(worst))]:.2f}, worst {worst[-1]:.2f} of 255")
log = open(OUT + "liveserial.log", errors="replace").read(); t.check("no crash, arm never late", not re.search(r"Guru|abort\(\)|panic|late by|overflow", log), re.findall(r"late by.*|Guru.*", log)[:3])
if len(sys.argv) > 3: open(sys.argv[3], "w").writelines(json.dumps({"event": k, "data": d}, separators=(",", ":")) + "\n" for _, k, d in watched)
t.result(); sys.exit(t.bad)
