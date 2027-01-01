# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""The sensor scan: the map it makes of the emulated sensor, how far the elbow goes, and Stop.   scan_test.py [port]"""
import shutil, sys, time
from table import *
shutil.copy(OUT + os.environ.get("IMG", "ready.bin"), OUT + "scan.bin"); place("scan.bin", 300)
t = Table(int((sys.argv + ["8184"])[1]), "scan", 560, IMG="scan.bin", OASIS_HOME="1500:89:300"); ck = t.check
with t:
    t.up(); t.login(); ck("starts", t.call("POST", "/bench/scan")[0] == 200); time.sleep(1); t.call("PUT", "/files/a.thr", b"0 0\n1 .5\n"); ck("nothing else meanwhile", [t.call("POST", p)[0] for p in ("/play?file=a.thr", "/home", "/bench/scan")] == [409] * 3)
    b = t.wait("/bench", lambda b: not b["busy"], 480); m = b["map"]; A = [r for r in m if r[1] == 9999]; B = [r for r in m if r[0] == 9999]; print(m)
    ck("both parts are there", b["result"] == "scanned" and len(A) == 23 and len(B) == 9, b["result"]); ck("the shoulder's mark is 178 wide at each elbow angle, about its middle", all(abs(r[3] - r[2] - 178) <= 4 and abs(r[3] + r[2]) <= 6 for r in A)); ck("the elbow switches it off 460 past folded", all(abs(r[3] + 460) <= 12 for r in B))
    e = [json.loads(l) for l in open(OUT + t.name + "trace.jsonl").read().split("\n")[:-1] if '"ledc"' in l]; lo = min(x["p1"] - x["p0"] / 5 + 300 for x in e); ck("never as far as the catch", not t.catch() and lo > -475, round(lo))
    s = t.call("GET", "/status")[1]; ck("ends with the ball at the middle, ready", s["state"] == "idle" and abs(s["rho"]) < .01, s["state"]); ck("and draws", t.call("POST", "/play?file=a.thr")[0] == 200 and t.wait("/status", lambda s: not s["playing"], 40) is not None); time.sleep(2.5)
    t.call("POST", "/bench/scan"); time.sleep(20); a = time.time(); t.call("POST", "/bench/stop"); b = t.wait("/bench", lambda b: not b["busy"], 3); ck("Stop ends it", b and "stopped" in b["result"], b and b["result"])
t.result()
