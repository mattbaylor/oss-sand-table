# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""From an older release straight to this build, as an owner does who skipped the ones between: what was saved and the arm's place must stay.
upgrade_test.py <port> <the older release's fw.bin>      Needs ready.bin and fw-update.bin of this build. old_releases.sh builds the older ones."""
import http.client, sys, time
from table import *
port, old = int(sys.argv[1]), open(sys.argv[2], "rb").read(); new = open(OUT + "fw-update.bin", "rb").read(); IMG = f"upgrade{port}.tmp"; named = lambda b: b[48:80].split(b"\0")[0].decode(errors="replace")
v = named(old[0x20000:]); i = bytearray(open(OUT + "ready.bin", "rb").read()); i[:9 * 4096] = old[:9 * 4096]; i[0x20000:0x420000] = old[0x20000:0x420000]; open(OUT + IMG, "wb").write(i); place(IMG, 2000)
draw = "".join(f"{i / 5:.2f} {.2 + .7 * i / 400:.4f}\n" for i in range(400)).encode()
with Table(port, f"up{port}", 900, IMG=IMG, KEEP="1", OASIS_THIN="1", OASIS_HOME="1500:89:2000") as t:
    def ck(what, ok, info=""): return t.check(f"{v}: {what}", ok, info)
    def last(): return [json.loads(l) for l in open(OUT + t.name + "trace.jsonl").read().split("\n")[:-1] if '"ledc"' in l and '"e"' in l][-1]["e"]
    def home(what):
        r = t.call("POST", "/home")[0]; t.wait("/status", lambda s: s["state"] == "homing", 5); s = t.wait("/status", lambda s: s["state"] in ("idle", "fault", "unhomed"), 200) or {}; ck(what + " homes to the middle, never near the catch", r == 200 and s.get("state") == "idle" and abs(last()) < 10 and not t.catch(), (r, s.get("state"), s.get("fault"), round(last(), 1)))
    def has():
        s = t.call("GET", "/status")[1]; b = t.call("GET", "/bench")[1]; w = {"speed": s.get("speed"), "reach": s.get("reach"), "dimming": s["led"].get("dim"), "drawing": t.raw("GET", "/files/keep.thr")[2].encode(), "sensor's place": b["fold"], "arm unlocked": b["unlocked"], "arm set up": b["ready"], "arm's place known": b["known"]}
        for k, path, f in (("playlists", "/lists", lambda r: [l["name"] for l in r]), ("webhooks", "/hooks", lambda r: [h["name"] for h in r["hooks"]]), ("keys", "/keys", lambda r: [x["name"] for x in r["keys"]])):
            r = t.call("GET", path); w[k] = f(r[1]) if r[0] == 200 else None
        return w
    t.up(); t.login(); key = t.call("POST", "/keys/add", {"name": "upgrade"})[1]["key"]; took = [t.call(m, p, b)[0] for m, p, b in (("PUT", "/files/keep.thr", draw), ("PUT", "/lists/keep", {"drawings": ["keep.thr"], "repeat": False}), ("POST", "/hooks/add", {"name": "keep", "url": "http://10.0.2.100/x"}), ("POST", "/speed?mm_s=12", None), ("POST", "/reach?percent=98", None), ("POST", "/dim?level=0.4", None))]
    print(v, "took the drawing, playlist, webhook, speed, reach and dimming:", took); ck("the drawing at least", took[0] in (200, 201)); home("it"); time.sleep(33); want = has(); before = last(); ck("ready to begin with", want["arm unlocked"] and want["arm set up"] and want["arm's place known"], want)
    t.c = http.client.HTTPSConnection("127.0.0.1", port, timeout=300, context=t.ctx); r = t.call("PUT", "/update", new); ck("takes this build", r[0] == 200, r); t.c = None; time.sleep(5); t.up(); t.cookie = None; ck("same password", t.login() == 200)
    s = t.call("GET", "/status")[1]; ck("this build runs now", s["version"] == named(new) != v, s["version"]); now = has()
    for k in want:
        if want[k] is not None: ck(f"{k} kept", now[k] == want[k], "" if now[k] == want[k] else (want[k], now[k]))
    ck("nothing moved", abs(last() - before) < 2, (before, last())); own, t.cookie, t.key = t.cookie, None, key; ck("a program's key still works", t.call("GET", "/status")[0] == 200); t.cookie, t.key = own, None
    home("this build"); ck("and draws the old file", t.call("POST", "/play?file=keep.thr")[0] == 200 and t.wait("/status", lambda s: s["state"] == "moving" and s["point"] > 3, 120) is not None); t.call("POST", "/stop"); ck("no catch", not t.catch())
os.remove(OUT + IMG); t.result(); sys.exit(bool(t.bad))
