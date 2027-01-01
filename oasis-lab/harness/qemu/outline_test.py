# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""The outlines the page asks for: right, far smaller than the file, and never in the way of a drawing.  outline_test.py [folder with drawings]  (about three minutes)"""
import glob, math, re, struct, sys, tempfile, threading, time
from table import *
PORT = int(os.environ.get("PORT", 8084)); t = Table(PORT, "outline" + str(PORT), 400, IMG=os.environ.get("READY", "ready.bin")); W = tempfile.mkdtemp(); X = W + "/outline"
subprocess.run(["cc", "-O2", "-o", X, HERE + "/../../format/test_outline.c", HERE + "/../../firmware/main/thrl.c", "-lm"], check=True)
def flower(n, a): return "".join(f"{i / 40:.4f} {.5 + .45 * math.sin(i / a):.4f}\n" for i in range(n))
light = "".join(f"#@   {i},{i % 43},#ff8800,80,5\n" for i in range(3000))
files = {f"f{k}.thrl": f"#@ thrl: 1\n#@ title: Flower {k}\n#@ tags: round, soft\n#@ leds: 43\n#@ points: 4000\n#@ light[3000]{{point,leds,color,level,fade}}:\n{light}{flower(4000, 20 + k)}".encode() for k in range(4)}
files["plain.thr"] = flower(3000, 17).encode(); files["bad.thr"] = b"hello\n1 0.5\nnope\n900 1\n-900 0\n"
if len(sys.argv) > 1: files = {os.path.basename(f): open(f, "rb").read() for f in sorted(glob.glob(sys.argv[1] + "/*.thr*"))}
def get(c, path):
    c.request("GET", path, None, {"Cookie": "s=" + t.cookie}); r = c.getresponse(); return r.status, r.read()
def line(): return http.client.HTTPSConnection("127.0.0.1", t.port, timeout=30, context=t.ctx)
def parts(b):
    """The words, and the line's points. Two computers may round a hair apart, and then keep another point here and there."""
    head, body = b.split(b"\n\n", 1); p = []; n = 0
    if body:
        a, r = struct.unpack_from("<iH", body); p = [(a, r)]
        for turn, r, k in struct.iter_unpack("<hHB", body[6:]): a += turn; n += k; p.append((a, r))
    return head, n, p
def alike(a, b): (h, n, p), (i, m, q) = parts(a), parts(b); return h == i and n == m and p[:1] == q[:1] and p[-1:] == q[-1:] and abs(len(p) - len(q)) <= 2 + len(q) // 50
def native(d): open(W + "/f", "wb").write(d); return subprocess.run([X, W + "/f"], capture_output=True, check=True).stdout
try:
    t.up(); t.login()
    for n, d in files.items(): s, a = t.call("PUT", "/files/" + n, d); s == 200 or t.check("upload " + n, False, a)
    c = line(); get(c, "/session"); wrong = []; size = [0, 0]; took = [0, 0]; slowest = 0
    for n, d in files.items():
        for k, q in enumerate(("?outline", "")):
            a = time.time(); s, b = get(c, "/files/" + n + q); a = time.time() - a; took[k] += a; size[k] += len(b); slowest = max(slowest, 0 if k else a)
            if s != 200 or not (b == d if k else alike(b, native(d))): wrong.append((n + q, s, len(b)))
    t.check("every outline is what this source makes of the file, and every file comes back whole", not wrong, wrong[:4])
    t.check("outlines are small", size[0] * 4 < size[1], f"{len(files)} files: outlines {size[0]} bytes in {took[0]:.1f} s, slowest {slowest:.2f} s; whole {size[1]} bytes in {took[1]:.1f} s")
    t.check("no such file", get(c, "/files/none.thr?outline")[0] == 404 and get(c, "/files/..%2fx.thr?outline")[0] == 400 and get(c, "/files?outline")[0] in (200, 400))
    got = []; names = list(files)
    def many(): k = line(); got.extend(get(k, f"/files/{n}?outline")[0] for n in names * 2); k.close()
    th = [threading.Thread(target=many) for _ in range(3)]; [x.start() for x in th]; [x.join() for x in th]; t.check("three at once: each gets it or is told to ask again, on the same connection", len(got) == 6 * len(names) and set(got) <= {200, 503}, {s: got.count(s) for s in set(got)})
    if t.call("GET", "/bench")[1]["ready"]:
        t.call("PUT", "/files/draw.thr", flower(3000, 31).encode()); t.call("POST", "/play?file=draw.thr"); ok = t.wait("/status", lambda s: s["state"] == "moving", 90); t.check("drawing", bool(ok))
        def gaps(a, b):
            at = [e["t"] / 1e9 for e in map(json.loads, open(OUT + t.name + "trace.jsonl").read().split("\n")[:-1]) if e["dev"] == "ledc"]; at = [x for x in at if a < x < b]; d = sorted(y - x for x, y in zip(at, at[1:])); return d[-1], d[len(d) * 999 // 1000], len(d)
        time.sleep(3); a = t.now(); time.sleep(25); b = t.now(); n = 0; end = time.time() + 25
        while time.time() < end: n += get(c, f"/files/{names[n % len(names)]}?outline")[0] == 200
        e = t.now(); calm, busy = gaps(a, b), gaps(b, e)
        t.check("the motors don't notice outlines without a pause", busy[0] < max(.03, 1.5 * calm[0]) and busy[1] < max(.01, 1.5 * calm[1]), f"{n} outlines; longest gap between steps {busy[0] * 1000:.1f} ms, without {calm[0] * 1000:.1f}; 1 in 1000 {busy[1] * 1000:.2f}, without {calm[1] * 1000:.2f}; steps {busy[2]}, without {calm[2]}")
        s = t.call("GET", "/status")[1]; t.check("still drawing, no fault", s["state"] == "moving" and not s["fault"], s["state"])
    else: print("the arm isn't set up in this image: not tried while drawing")
    h = t.call("GET", "/status")[1]; t.check("no crash", not re.search(r"Guru|abort\(\)|panic|restarting|overflow", open(OUT + t.name + "serial.log", errors="replace").read()), f"least free memory {h['heap_low']}")
finally: t.__exit__()
t.result()
