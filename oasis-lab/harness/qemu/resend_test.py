# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Stop, send the same file again and play it, at once, as the editor's "Send and draw" does.   resend_test.py [port]"""
import sys, time
from table import *
port = int((sys.argv + ["8188"])[1])
t = Table(port, "resend", 260, IMG="ready.bin"); f = b"#@ thrl: 1\n" + b"".join(b"%.4f %.4f\n" % (i * .05, .2 + .6 * (i % 40) / 40) for i in range(2000)); bad = []; slow = 0
with t:
    t.up(); t.login(); t.call("PUT", "/files/again.thrl", f); t.call("POST", "/play?file=again.thrl")
    for _ in range(60):
        if t.call("GET", "/status")[1]["state"] == "moving": break
        time.sleep(1)
    for i in range(12):
        time.sleep(1 + i % 4); a = time.time(); r = [t.call("POST", "/stop")[0]]; slow = max(slow, time.time() - a)
        r += [t.call("PUT", "/files/again.thrl", f), t.call("POST", "/play?file=again.thrl")]; ok = r[0] == r[1][0] == r[2][0] == 200
        if not ok:
            bad.append(r); time.sleep(3); t.call("POST", "/play?file=again.thrl")
    t.check("twelve times: stop, send again, draw again", not bad, bad[:2]); t.check("stop answers in time", slow < 3, round(slow, 2))
t.result()
