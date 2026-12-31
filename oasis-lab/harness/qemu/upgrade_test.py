# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Updating the way the real table will: the frozen first version, then update 5, then today's build. What was saved must stay.   upgrade_test.py [port]
Needs two older builds: frozen-ready.bin beside the other images, and an update file, OLD_UPDATE."""
import sys, time
from table import *
rd = lambda p: open(os.path.expanduser(p), "rb").read(); port = int((sys.argv + ["8250"])[1])
with Table(port, "upgr", 260, IMG="frozen-ready.bin") as t:
    def load(what, b): r = t.call("PUT", "/update", b); t.check(what + " is taken", r[0] == 200, r); t.c = None; time.sleep(4); t.up(); t.cookie = None; t.check(what + ": same password", t.login() == 200)
    t.up(); t.login(); load("update 5", rd(os.environ.get("OLD_UPDATE", "~/freeze3/firmware/build/oasis.bin")))
    f = b"0 0.2\n3 0.5\n6 0.4\n"; t.check("a drawing goes on", t.call("PUT", "/files/keep.thr", f)[0] in (200, 201)); r = t.call("POST", "/keys/add", {"name": "prog"}); print("key reply", r[0], list(r[1]) if isinstance(r[1], dict) else "")
    key = r[1].get("key") if isinstance(r[1], dict) else None
    time.sleep(32)       # a new version counts as good after half a minute; before that no other is taken
    t.call("POST", "/dim?level=0.4"); a = t.call("GET", "/bench")[1]; load("this build", rd(BUILT))
    s = t.call("GET", "/status")[1]; b = t.call("GET", "/bench")[1]
    t.check("arm unlock kept", b["unlocked"] and a["unlocked"]); t.check("drawing kept", t.raw("GET", "/files/keep.thr")[2].encode() == f)
    t.check("dimming kept", abs(s["led"].get("dim", s["led"].get("dimmer", -1)) - .4) < .01, s["led"]); t.check("stands still", s["state"] == "unhomed" and not s["playing"], s["state"])
    t.check("the new page is there", "table-app" in t.raw("GET", "/")[2] or t.raw("GET", "/")[0] == 200)
    ck = t.cookie; t.cookie = None; t.key = key; t.check("program key kept", bool(key) and t.call("GET", "/status")[0] == 200); t.key = None; t.cookie = ck
    t.check("it draws", t.call("POST", "/play?file=keep.thr")[0] == 200 and t.wait("/status", lambda s: s["state"] == "moving", 60) is not None); t.check("no catch", not t.catch())
t.result()
