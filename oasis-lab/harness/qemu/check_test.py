# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""The look the table takes at a file: what it refuses, what it warns about, and that a file already there is looked at too.   check_test.py [port]"""
import sys, time
from table import *
port = int((sys.argv + ["8214"])[1]); H = "#@ thrl: 1\n#@ leds: 43\n"; T = "".join(f"{i / 5:.3f} 0.5\n" for i in range(20)); L = "#@ light[1]{point,leds,color}:\n#@   0,all,\"#ffffff\"\n"
with Table(port, "chk", 300, IMG="ready.bin") as t:
    t.up(); t.login(); ck = t.check
    put = lambda n, s: t.call("PUT", "/files/" + n, s if isinstance(s, bytes) else s.encode()); names = lambda: [f["name"] for f in t.call("GET", "/files")[1]]; err = lambda r: (r[1] or {}).get("error", "") if isinstance(r[1], dict) else ""
    r = put("good.thrl", H + "#@ points: 20\n" + L + T); ck("a good file: no remark", r[0] == 200 and r[1] == {"ok": True}, r)
    r = put("plain.thr", T); ck("a plain .thr: no remark", r[0] == 200 and r[1] == {"ok": True}, r)
    for what, n, s in (("words", "a.thr", "hello\nworld\n"), ("one point", "b.thr", "0 0.5\n"), ("bytes", "c.thrl", bytes(range(256)) * 40), ("only a heading", "d.thrl", H + L)):
        r = put(n, s); ck(f"{what}: refused", r[0] == 400 and "no drawing" in err(r) and n not in names(), r)
    r = put("cut.thrl", H + "#@ points: 30\n" + L + T); ck("cut short: refused, with both numbers", r[0] == 400 and "30 points and has 20" in err(r) and "cut.thrl" not in names(), r)
    r = put("good.thrl", H + "#@ points: 30\n" + T); ck("a refused file leaves the old one alone", r[0] == 400 and t.call("GET", "/check?file=good.thrl")[1] == {"points": 20, "light": True, "warning": ""}, t.call("GET", "/check?file=good.thrl"))
    r = put("bad.thr", T + "oops\n5 5 x y\nnan 1\n"); w = (r[1] or {}).get("warning", ""); ck("lines it can't read: warned", r[0] == 200 and "can't be read" in w, r)
    r = put("dark.thrl", "#@ thrl: 1\n" + L + T); w = (r[1] or {}).get("warning", ""); ck("light that won't work: warned", r[0] == 200 and "light won't be used" in w, r)
    r = put("row.thrl", H + "#@ light[2]{point,leds,color}:\n#@   0,all,\"#ffffff\"\n#@   2,99,\"#zz\"\n" + T); w = (r[1] or {}).get("warning", ""); ck("a light change it can't read: warned", r[0] == 200 and "1 light change can't" in w, r)
    r = t.call("GET", "/check?file=bad.thr"); ck("the same look at a file that is here", r[0] == 200 and r[1]["points"] == 20 and "can't be read" in r[1]["warning"], r)
    ck("no such file, bad name", [t.call("GET", "/check?file=" + n)[0] for n in ("none.thr", "..%2fx", "")] == [404, 400, 400])
    big = "".join(f"{i / 5:.3f} {abs(i % 800 - 400) / 400:.4f}\n" for i in range(60000)); a = time.time(); r = put("big.thr", big); b = time.time(); c = t.call("GET", "/check?file=big.thr"); print(f"{len(big)} bytes: up in {b - a:.1f} s, looked at in {time.time() - b:.1f} s"); ck("a big file", r[0] == 200 and c[1]["points"] == 60000, (r, c))
    s = t.call("GET", "/status")[1]; ck("memory left, no crash", s["heap_low"] > 40000, s["heap_low"]); t.result()
sys.exit(t.bad)
