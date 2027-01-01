# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Power cut in the middle of a playlist's drawing, and while a file is being saved: what the table does when power is back.   power_test.py [port]"""
import os, re, shutil, signal, sys, threading, time
from table import *
F = OUT + "powercut.bin"; shutil.copy(OUT + os.environ.get("IMG", "ready.bin"), F); PORT = int((sys.argv + ["8198"])[1])
def new(n, **env): t = Table(PORT, n, 300, IMG="powercut.bin", KEEP="1", **env); t.up(); t.login(); return t
def stood(n):
    """Where the emulated arm stood at the end: the next one has to begin there, because the table remembers it."""
    e = [json.loads(l) for l in open(OUT + n + "trace.jsonl").read().split("\n")[:-1] if '"ledc"' in l][-1]; return {"OASIS_HOME": f"{(1500 - e['p0']) % 10240:.0f}:89:{e['e']:.0f}"}
def cut(t): os.system(f"pkill -9 -f 'xtensa.*tcp:127.0.0.1:{PORT}-'"); t.q.wait(); time.sleep(.5)
t = new("cutA"); ck = t.check; big = "".join(f"{i * .05:.2f} {.5 + .3 * (i % 100) / 100:.3f}\n" for i in range(3000)).encode()
for n in "ab": t.call("PUT", f"/files/{n}.thr", big)
t.call("PUT", "/lists/eve", {"drawings": ["a.thr", "b.thr"], "repeat": True}); t.call("POST", "/speed?mm_s=15"); t.call("POST", "/play?list=eve")
ck("drawing", bool(t.wait("/status", lambda s: s["state"] == "moving", 60))); time.sleep(3); cut(t)
t = new("cutB", **stood("cutA")); ck = t.check; s = t.call("GET", "/status")[1]; print({k: s[k] for k in ("state", "playing", "speed", "fault")}, s["list"], s["led"])
b = t.call("GET", "/bench")[1]; ck("the arm is still unlocked, and its place known", b["unlocked"] and b["known"]); ck("the ball speed is remembered", s["speed"] == 15, s["speed"]); time.sleep(12); s = t.call("GET", "/status")[1]
ck("it stands still by itself", s["state"] == "unhomed" and not s["playing"] and '"ledc"' not in "".join(l for l in open(OUT + "cutBtrace.jsonl") if '"duty": 1' in l), s["state"])
ck("drawings and playlists are there", [f["name"] for f in t.call("GET", "/files")[1]].count("a.thr") == 1 and t.call("GET", "/lists")[1][0]["name"] == "eve" and t.raw("GET", "/files/a.thr")[2].encode() == big)
ck("playing again finds the center first", t.call("POST", "/play?list=eve")[0] == 200 and t.wait("/status", lambda s: s["state"] == "homing", 5) is not None and t.wait("/status", lambda s: s["state"] == "moving", 200) is not None); t.call("POST", "/stop"); time.sleep(1)
threading.Thread(target=lambda: [t.call("PUT", "/files/b.thr", b"0 0\n" * 9 + big * 3) for _ in range(9)], daemon=True).start(); time.sleep(.5); bad0 = t.bad; cut(t)
t = new("cutC", **stood("cutB")); L = {f["name"]: f["size"] for f in t.call("GET", "/files")[1]}; t.check("a cut while saving leaves the old file or the new one", L.get("b.thr") in (len(big), 36 + 3 * len(big)) and "a.thr" in L, L); cut(t); os.remove(F)
print("RESULT power", "PASS" if not (bad0 + t.bad) else "FAILED")
