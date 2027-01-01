# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""From the last release to this build and back again, and once more: settings, drawings, keys and the arm's place must survive each time, also after a power
cut in the middle of a drawing. daily.sh runs it, in harness/qemu.   swap_test.py <port> <release fw.bin> <release fw-update.bin>      Needs ready.bin and fw-update.bin"""
import http.client, os, shutil, sys, time
from table import *
PORT = int(sys.argv[1]); IMG = "swap.tmp"; read = lambda p: open(p, "rb").read(); NEW = read(OUT + "fw-update.bin"); OLD = read(sys.argv[3]); bad = 0
named = lambda b: b[48:80].split(b"\0")[0].decode(errors="replace")
# A table that runs the release: what splice.sh does, with the release's program
i = bytearray(read(OUT + "ready.bin")); r = read(sys.argv[2]); i[:9 * 4096] = r[:9 * 4096]; i[0x20000:0x420000] = r[0x20000:0x420000]; open(OUT + IMG, "wb").write(i); place(IMG, 2000)
DRAW = "".join(f"{i / 5:.2f} {.2 + .7 * i / 400:.4f}\n" for i in range(400)).encode()
def events(t): return [json.loads(l) for l in open(OUT + t.name + "trace.jsonl").read().split("\n")[:-1] if '"ledc"' in l and '"e"' in l]
def on(name, mark=1500, elbow=2000): t = Table(PORT, name, 900, IMG=IMG, KEEP="1", OASIS_THIN="1", OASIS_HOME=f"{mark}:89:{elbow}"); t.up(); t.login(); return t
def home(t, what):
    r = t.call("POST", "/home")[0]; t.wait("/status", lambda s: s["state"] == "homing", 5); s = t.wait("/status", lambda s: s["state"] in ("idle", "fault", "unhomed"), 200) or {}
    e = events(t); t.check(what + ": homes to the middle, never near the catch", r == 200 and s.get("state") == "idle" and abs(e[-1]["e"]) < 10 and not t.catch(), (r, s.get("state"), s.get("fault"), round(e[-1]["e"], 1)))
def has(t):
    """All that an owner would miss."""
    s = t.call("GET", "/status")[1]; b = t.call("GET", "/bench")[1]
    return {"speed": s["speed"], "reach": s["reach"], "dimming": s["led"].get("dim", s["led"].get("dimmer")), "drawings": sorted((f["name"], f["size"]) for f in t.call("GET", "/files")[1]), "playlists": [l["name"] for l in t.call("GET", "/lists")[1]],
            "webhooks": [h["name"] for h in t.call("GET", "/hooks")[1]["hooks"]], "keys": t.call("GET", "/keys")[1]["keys"], "fold": b["fold"], "unlocked": b["unlocked"], "arm set up": b["ready"], "knows its place": b["known"]}
def load(t, b, what, want):
    time.sleep(33)          # a version counts as good after half a minute, and only then is another one taken
    before = events(t)[-1]["e"] if events(t) else None; t.c = http.client.HTTPSConnection("127.0.0.1", t.port, timeout=300, context=t.ctx)     # with the usual 15 seconds a busy computer sends it twice, and the second is refused
    r = t.call("PUT", "/update", b); t.check(what + " is taken", r[0] == 200, r); t.c = None; time.sleep(5); t.up(); t.cookie = None; t.check(what + ": same password", t.login() == 200)
    s = t.call("GET", "/status")[1]; t.check(what + " is what runs now", s.get("version", named(b)) == named(b), (s.get("version"), named(b))); now = has(t)
    for k in want: t.check(f"{what}: {k} kept", now[k] == want[k], "" if now[k] == want[k] else (want[k], now[k]))
    t.check(what + ": nothing moved", before is None or abs(events(t)[-1]["e"] - before) < 2); k, t.key = t.cookie, KEY; t.cookie = None; t.check(what + ": a program's key still works", t.call("GET", "/status")[0] == 200); t.cookie, t.key = k, None
t = on("swap"); ck = t.check; print("release", named(OLD), "this build", named(NEW))
KEY = t.call("POST", "/keys/add", {"name": "swap"})[1]["key"]; ck("a drawing and a playlist go on", t.call("PUT", "/files/keep.thr", DRAW)[0] in (200, 201) and t.call("PUT", "/lists/keep", {"drawings": ["keep.thr"], "repeat": False})[0] in (200, 201))
ck("settings are taken", [t.call("POST", p)[0] for p in ("/speed?mm_s=12", "/reach?percent=98", "/dim?level=0.4")] == [200] * 3); ck("a webhook too", t.call("POST", "/hooks/add", {"name": "keep", "url": "http://10.0.2.100/x"})[0] == 200)
home(t, "release"); time.sleep(4); WANT = has(t); print(WANT); ck("the arm is ready to begin with", WANT["unlocked"] and WANT["knows its place"] and WANT["arm set up"])
load(t, NEW, "this build", WANT); home(t, "this build")
ck("this build draws the release's file", t.call("POST", "/play?file=keep.thr")[0] == 200 and t.wait("/status", lambda s: s["state"] == "moving" and s["point"] > 3, 120) is not None)
e = events(t)[-1]; t.q.kill(); os.system(f"pkill -9 -f 'xtensa.*tcp:127.0.0.1:{PORT}-'"); t.q.wait(); time.sleep(.5); e = events(t)[-1]; bad += t.bad     # the plug is pulled
t = on("swapcut", round(1500 - e["p0"]) % 10240, round(e["e"])); t.check("after a power cut this build knows the arm's place", t.call("GET", "/bench")[1]["known"])
load(t, OLD, "back to the release, before it has homed", WANT); home(t, "the release again"); time.sleep(4)
load(t, NEW, "this build a second time", WANT); home(t, "this build a second time"); bad += t.bad; t.q.terminate(); t.q.wait(); os.remove(OUT + IMG)
print("RESULT swap", "PASS" if not bad else f"{bad} FAILED", flush=True); sys.exit(bool(bad))
