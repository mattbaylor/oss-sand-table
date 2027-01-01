# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Shared by the tests: start our firmware in the harness, talk to it over HTTPS, and read the ring as an eye would."""
import http.client, json, math, os, socket, ssl, subprocess, time
HERE = os.path.dirname(os.path.abspath(__file__)); PASSWORD = "harness-owner"
OUT = os.path.join(os.path.expanduser(os.environ.get("FW_RUN", "~/fw-run")), ""); BUILT = os.path.join(HERE, "../../firmware/build/oasis.bin")
def place(img, elbow, sector=0, torn=False):
    """Write into an image where the elbow stands, as if the power had gone while the arm moved (firmware/main/place.c). None: nobody knows."""
    x = 0 if elbow is None else round((elbow + 1000) / 2); rec = x << 4 | 12 - bin(x).count("1"); b = bytearray(b"\xff" * 13 * 4096)
    b[sector * 4096:sector * 4096 + 10] = (1).to_bytes(4, "little") + (0xFFFFFFFE).to_bytes(4, "little") + rec.to_bytes(2, "little")
    if torn: b[sector * 4096 + 10:sector * 4096 + 12] = ((992 << 4 | 7) | 0x0A08).to_bytes(2, "little")       # the next one, and not all of its zeros had been written
    with open(OUT + img, "r+b") as f: f.seek(0x12000); f.write(b)
class Table:
    def __init__(s, port=8080, name="", secs=110, **env):
        s.port, s.name, s.bad, s.cookie, s.key, s.c = port, name, 0, None, None, None
        s.ctx = ssl.create_default_context(); s.ctx.check_hostname = False; s.ctx.verify_mode = ssl.CERT_NONE   # tests only
        s.q = subprocess.Popen(["bash", HERE + "/fw.sh", "run", str(secs)], env={**os.environ, "PORT": str(port), "NAME": name, **env})
    def __enter__(s): return s
    def __exit__(s, *a): s.q.terminate(); s.q.wait()
    def raw(s, method, path, body=None, **h):
        """One request on a kept connection: (status, headers, text)."""
        if s.cookie and "Cookie" not in h: h["Cookie"] = "s=" + s.cookie
        if s.key and "Authorization" not in h: h["Authorization"] = "Bearer " + s.key
        for again in (1, 0):
            try:
                if not s.c: s.c = http.client.HTTPSConnection("127.0.0.1", s.port, timeout=15, context=s.ctx)
                s.c.request(method, path, body if body is not None else (b"" if method == "POST" else None), h)
                r = s.c.getresponse(); return r.status, r.headers, r.read().decode(errors="replace")
            except (OSError, http.client.HTTPException):
                s.c = None
                if not again: raise
    def call(s, method, path, body=None, **h):
        n, hd, t = s.raw(method, path, json.dumps(body).encode() if isinstance(body, dict) else body, **h)
        if hd.get("Set-Cookie"): s.cookie = hd["Set-Cookie"][2:].split(";")[0] or None
        try: return n, json.loads(t)
        except ValueError: return n, t
    def check(s, what, ok, info=""):
        s.bad += not ok; print(("ok    " if ok else "FAIL  ") + s.name + " " + what, str(info)[:260], flush=True); return ok
    def up(s):
        for _ in range(150):
            try: return s.call("GET", "/session")[1]
            except Exception: time.sleep(.2)
        raise SystemExit("never came up")
    def wait(s, path, f, secs):
        end = time.time() + secs
        while time.time() < end:
            j = s.call("GET", path)[1]
            if f(j): return j
            time.sleep(.3)
    def login(s, pw=PASSWORD): return s.call("POST", "/login", {"password": pw})[0]
    def frames(s):
        for l in open(OUT + s.name + "trace.jsonl").read().split("\n")[:-1]:
            if '"rmt"' in l and '"bits":1032' in l: e = json.loads(l); yield e["t"] / 1e9, bytes.fromhex(e["bytes"])
    def ring_code(s, since=0, secs=70):
        """Watch the ring: a white dot goes round, then each number is that many blinks of one colour."""
        end = time.time() + secs
        while time.time() < end:
            groups = None; last = 0; lit = False
            for t, b in s.frames():
                if t < since: continue
                px = [b[i:i+3] for i in range(0, 129, 3)]; on = [p for p in px if any(p)]
                if on and len(on) < 10 and all(p[0] == p[1] == p[2] for p in on):
                    if groups: return "".join(f"{n}{c}" for c, n in groups)
                    groups = []; lit = False
                elif groups is not None and len(on) == 43 and len({bytes(p) for p in on}) == 1 and sum(map(bool, on[0])) == 1:
                    c = ("green", "red", "blue")[[bool(x) for x in on[0]].index(True)]
                    if not lit:
                        if groups and t - last < 1.3: groups[-1][1] += 1
                        else: groups.append([c, 1])
                        last = t
                    lit = True
                elif not on: lit = False
            time.sleep(1)
    def now(s): return max((t for t, _ in s.frames()), default=0)
    def catch(s):
        """Did the elbow ever fold to where WillyGarage's table has its catch?"""
        return '"catch"' in open(OUT + s.name + "trace.jsonl").read()
    def result(s): print("RESULT", s.name, "PASS" if not s.bad else f"{s.bad} FAILED", flush=True)
