# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""GET /log: what the table writes to its USB port, also from before a restart, for the owner alone and without the setup's password.   log_test.py [port]
Needs ready.bin and fw-update.bin of the same build."""
import re, sys, time
from table import *
port = int((sys.argv + ["8216"])[1])
with Table(port, "log", 400, IMG="ready.bin") as t:
    ck = t.check; t.up()
    def log(): n, b = t.call("GET", "/log"); return n, b.decode("utf-8", "replace") if isinstance(b, bytes) else str(b)
    ck("a stranger gets nothing", log()[0] == 401); t.login(); code, s = log(); ck("the owner gets the log", code == 200 and "---- started:" in s and "main: ready" in s, s[-300:])
    own = t.cookie; t.key = t.call("POST", "/keys/add", {"name": "log test"})[1]["key"]; t.cookie = None; ck("a program's key doesn't get it", t.call("GET", "/status")[0] == 200 and log()[0] in (401, 403), log()[0]); t.cookie, t.key = own, None
    t.call("PUT", "/files/x.thr", b"0 0\n0 1\n3 1\n"); t.call("POST", "/play?file=x.thr"); ck("what it draws is in it", any(time.sleep(1) or "playing x.thr" in log()[1] for _ in range(150))); t.call("POST", "/stop")
    before = len(re.findall("---- started", log()[1])); ck("an update", t.call("PUT", "/update", open(OUT + "fw-update.bin", "rb").read())[0] == 200); t.c = None; time.sleep(5); t.up(); t.cookie = None; t.login(); s = log()[1]
    ck("it outlives the restart", "playing x.thr" in s and len(re.findall("---- started", s)) == before + 1 and "restarted by itself" in s, s[:300]); ck("no password, no color codes", "with password" not in s and "\x1b" not in s)
    for i in range(5): t.call("POST", "/login", {"password": "wrong"})
    s = log()[1]; ck("never more than 32 KB", len(s) <= 33000, len(s)); print(s[-900:]); m = t.call("GET", "/status")[1]; ck("memory left, no crash", m["heap_low"] > 40000, m["heap_low"]); t.result()
sys.exit(t.bad)
