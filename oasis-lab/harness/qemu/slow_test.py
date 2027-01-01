# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Slow, silent and broken connections must not stop the page, the API or the drawing. slow_test.py  (about two minutes)"""
import re, socket, ssl, threading, time
from table import *
PORT = int(os.environ.get("PORT", 8082)); t = Table(PORT, "slow" + str(PORT), 270, IMG="ready.bin"); LIMIT = 4.5      # the longest anyone may wait while others misbehave
def tcp(): s = socket.create_connection(("127.0.0.1", t.port), 10); return s
def tls(): return t.ctx.wrap_socket(tcp())
def head(method, path, n): return f"{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{t.port}\r\nCookie: s={t.cookie}\r\nContent-Length: {n}\r\n\r\n".encode()
def ask(path="/status", method="GET"):
    """A fresh caller, as another phone would be: seconds until the answer."""
    a = time.time(); c = http.client.HTTPSConnection("127.0.0.1", t.port, timeout=60, context=t.ctx)
    try: c.request(method, path, b"" if method == "POST" else None, {"Cookie": "s=" + t.cookie}); r = c.getresponse(); r.read(); ok = r.status == 200
    except (OSError, http.client.HTTPException): ok = False
    finally: c.close()
    return ok, time.time() - a
def meanwhile(what, secs=14, limit=LIMIT):
    end = time.time() + secs; worst = 0; n = bad = 0
    while time.time() < end or n < 2: ok, s = ask(("/status", "/")[n % 2]); n += 1; bad += not ok; worst = max(worst, s)
    t.check(what, not bad and worst < limit, f"{n} calls, {bad} failed, longest wait {worst:.1f} s")
def drip(s, data, gap, stop):
    try:
        for b in data:
            if stop.is_set(): return
            s.sendall(bytes([b])); time.sleep(gap)
    except OSError: pass
def dripping(what, s, data, gap):
    stop = threading.Event(); th = threading.Thread(target=drip, args=(s, data, gap, stop), daemon=True); th.start(); meanwhile(what); stop.set(); th.join(5); s.close()
try:
    t.up(); t.login(); line = "".join(f"{i/8:.3f} {.3 + .6 * abs(i%100-50)/50:.4f}\n" for i in range(3000)).encode()
    t.call("PUT", "/files/draw.thr", line); t.call("POST", "/play?file=draw.thr"); s = t.wait("/status", lambda s: s["state"] == "moving", 90); t.check("drawing", bool(s)); t.c.close(); t.c = None
    ok, s = ask(); t.check("usual answer", ok and s < 3, f"{s:.2f} s")
    a = tcp(); meanwhile("one connection that never speaks", 8); a.close()
    a = [tcp() for _ in range(4)]; meanwhile("four that never speak", 20, 13); [x.close() for x in a]
    dripping("a request sent one letter a second", tls(), head("GET", "/status", 0), 1)
    dripping("a small body sent one letter a second", *(lambda s: (s, b"x" * 300))((lambda s: (s.sendall(head("POST", "/login", 300)), s)[1])(tls())), 1)
    dripping("an upload sent one letter a second", *(lambda s: (s, line))((lambda s: (s.sendall(head("PUT", "/files/slow.thr", len(line))), s)[1])(tls())), 1)
    a = tls(); a.sendall(head("PUT", "/files/half.thr", len(line)) + line[:20000]); meanwhile("an upload that stops half way", 10)
    a.close(); a = tls(); a.sendall(head("GET", "/files/draw.thr", 0)); meanwhile("a download nobody reads", 10); a.close()
    for _ in range(12):
        x = tls(); x.sendall(head("PUT", "/files/cut.thr", len(line)) + line[:3000]); x.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, b"\1\0\0\0\0\0\0\0"); x.close()
    ok, s = ask(); t.check("twelve uploads cut off at once", ok and s < LIMIT, f"{s:.1f} s"); time.sleep(7)
    names = [f["name"] for f in t.call("GET", "/files")[1]]; t.check("no half files left", names == ["draw.thr"], names)
    quiet = t.now(); big = line * 6; box = []; a = time.time(); up = threading.Thread(target=lambda: box.append(Table.call(t, "PUT", "/files/big.thr", big)[0])); up.start(); time.sleep(.3); ok, s = ask("/stop", "POST")
    took = time.time() - a; up.join(); t.check("Stop works during a big upload", ok and s < 3, f"{s:.2f} s"); t.check("and the upload still arrives whole", box == [200] and t.call("GET", "/files/big.thr")[1] == big.decode(), f"{len(big)} bytes")
    ev = [e for e in map(json.loads, open(OUT + t.name + "trace.jsonl").read().split("\n")[:-1]) if e["dev"] == "ledc"]; T = [e["t"] / 1e9 for e in ev]
    on = [x for x in T if quiet - 90 < x < quiet]; gap = max(b - a for a, b in zip(on, on[1:])); t.check("the motors never paused meanwhile", gap < .25, f"longest gap {gap * 1000:.0f} ms")
    b = t.call("GET", "/bench")[1]; print("  the elbow's written place was behind by at most", b.get("place_behind"), "steps, the longest write", b.get("place_us"), "us")
    h = t.call("GET", "/status")[1]; t.check("no crash", not re.search(r"Guru|abort\(\)|panic|restarting", open(OUT + t.name + "serial.log", errors="replace").read()), f"least free memory {h['heap_low']}")
finally: t.__exit__()
t.result()
