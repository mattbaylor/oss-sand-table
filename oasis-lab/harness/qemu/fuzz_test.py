# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Malformed and oversized messages at everything that can be reached without signing in, then the same with a program's key.
fuzz_test.py [port] [seed] [seconds]     The table must not restart, must keep answering, and must not lose memory."""
import json, os, random, re, socket, ssl, struct, sys, time
from table import *
port, seed, secs = (int(x) for x in (sys.argv[1:] + ["8187", "1", "300"][len(sys.argv) - 1:])); R = random.Random(seed); name = f"fuzz{seed}"
t = Table(port, name, secs * 2 + 240, IMG=os.environ.get("READY", "ready.bin")); ck = t.check; sent = {}; replies = {}; WAIT = 1.5
rnd = lambda n: bytes(R.getrandbits(8) for _ in range(n))
def raw(data, tls=True, wait=WAIT, p=0):
    """Send bytes, return what comes back; never fails."""
    out = b""
    try:
        s = socket.create_connection(("127.0.0.1", p or port + (0 if tls else 1000)), 5); s.settimeout(8)
        if tls: s = t.ctx.wrap_socket(s)
        s.settimeout(wait)
        for part in data if isinstance(data, list) else [data]: s.sendall(part)
        while len(out) < 200000:
            b = s.recv(4096)
            if not b: break
            out += b
            m = re.search(rb"(?i)content-length: (\d+)\r\n.*?\r\n\r\n", out, re.S)
            if m and len(out) >= m.end() + int(m[1]): break
    except (OSError, ValueError): pass
    try: s.close()
    except Exception: pass
    return out
def note(kind, r): sent[kind] = sent.get(kind, 0) + 1; c = r[9:12].decode("latin1") if r[:5] == b"HTTP/" else "closed"; replies[c] = replies.get(c, 0) + 1; return c
def req(m="GET", p="/", h=(), body=b"", host="127.0.0.1", length=None):
    b = lambda x: x if isinstance(x, bytes) else x.encode("latin1")
    lines = [b(m) + b" " + b(p) + b" HTTP/1.1"] + ([b"Host: " + b(host)] if host is not None else []) + [b(k) + b": " + b(v) for k, v in h] + ([b"Content-Length: " + b(str(len(body) if length is None else length))] if body or length is not None else [])
    return b"\r\n".join(lines) + b"\r\n\r\n" + body
def log(): return open(OUT + name + "serial.log", errors="replace").read()
def alive(): return log().count("rst:") == 1 and not re.search("Guru|assert|abort|CORRUPT|stack overflow", log())
def heap(): time.sleep(6); s = t.call("GET", "/status")[1]; return s.get("heap", 0), s["heap_low"]          # after the last connections are gone
ROUTES = [("GET", p) for p in ("/", "/session", "/sandtable.pem", "/status", "/files", "/files/a.thr", "/keys", "/hooks", "/bench", "/wifi", "/wifi/scan", "/mcp", "/none")] + [("POST", p) for p in ("/login", "/password", "/logout", "/keys/add", "/keys/remove", "/hooks/add", "/hooks/test", "/bench/setup?ball=out", "/bench/answer?no=1&is=yes", "/bench/light?led=3", "/wifi", "/mcp", "/play?file=a.thr", "/led?mode=arc", "/speed?mm_s=3", "/dim?level=1", "/none")] + [("PUT", "/files/a.thr"), ("PUT", "/update"), ("DELETE", "/files/a.thr"), ("DELETE", "/mcp")]
BODIES = [b"", b"{", b"[" * 399, b'{"a":' * 79, b'"' * 399, b'{"password":' + b"9" * 380 + b"}", b'{"password":1e99999}', b'{"password":"\\ud800"}', b'{"password":"\\u0000x"}', b'{"password":"\\', b'{"password":"' + b"a" * 380 + b'"}', b'{"password":null}', b'{"password":["x"]}', b"\0" * 399, b"\xff" * 399, b"{}" * 199, b" " * 399, b"x" * 400, b"x" * 401, b"x" * 5000, b'{"password":"' + b"\\u20ac" * 60 + b'"}']
def fixed(keyed=()):
    k = list(keyed)
    for m, p in ROUTES:
        for b in (b"", b"[" * 399, b"x" * 3000): note("each address", raw(req(m, p, k, b)))
        note("a length that is a lie", raw(req(m, p, k, b"ab", length=R.choice([10**6, 2**31, 2**32 + 5, 2**64, -1, "x", ""]))))
    for b in BODIES: note("sign-in bodies", raw(req("POST", "/login", k, b)))
    for h in ([("Cookie", "s=" + "a" * n)] for n in (0, 31, 32, 33, 64, 300, 900)): note("cookies", raw(req("GET", "/status", h)))
    for v in ("", " ", "Bearer", "Bearer ", "Bearer " + "a" * 31, "Bearer " + "a" * 33, "Bearer " + "a" * 900, "Basic " + "=" * 100, "Bearer \xff\xfe"): note("keys", raw(req("GET", "/status", [("Authorization", v)])))
    for h in ("", ":", ":::", "a" * 300, "[::1]", "127.0.0.1:" + "9" * 200, "%s%n%x", "\xff" * 60, "sandtable.local.evil.example", None): note("host names", raw(req(host=h))); note("plain HTTP", raw(req(host=h), tls=False))
    for o in ("null", "https://", "https://" + "a" * 500, "file://", "\0", "https://127.0.0.1.evil"): note("origins", raw(req("POST", "/login", [("Origin", o)] + k, b"{}")))
    for d in (b"GET /" + b"a" * 600 + b" HTTP/1.1\r\n\r\n", b"GET / HTTP/1.1\r\n" + b"X: " + b"y" * 9000 + b"\r\n\r\n", b"GET / HTTP/1.1\r\n" + b"".join(b"H%d: v\r\n" % i for i in range(400)) + b"\r\n", b"GET / HTTP/9.9\r\n\r\n", b"\r\n" * 200, b"GET\r\n\r\n", b"GET / HTTP/1.1\r\nno colon\r\n\r\n",
        b"GET / HTTP/1.1\r\nHost:127.0.0.1\r\nA: b\r\n folded\r\n\r\n", b"\0" * 1000, b"GET \0 HTTP/1.1\r\n\r\n", b"POST /login HTTP/1.1\r\nHost: 127.0.0.1\r\nTransfer-Encoding: chunked\r\n\r\nFFFFFFFF\r\n{}\r\n", b"POST /login HTTP/1.1\r\nHost: 127.0.0.1\r\nTransfer-Encoding: chunked\r\nContent-Length: 5\r\n\r\n0\r\n\r\n",
        b"POST /login HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 2\r\nContent-Length: 900\r\n\r\n{}", b"GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: x\r\nSec-WebSocket-Version: 13\r\n\r\n", b"GET /files/%00%ff%2e%2e%2f HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n", b"GET /files/../../x.thr HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n",
        b"POST /login?" + b"a=" * 240 + b" HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n", b"PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n", b"GET http://evil/ HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n", b"GET //// HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n", b"GET ? HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n", (req("GET", "/session") * 30)):
        note("broken HTTP", raw(d)); note("plain HTTP", raw(d, tls=False))
HELLO = bytes.fromhex("16030100c8010000c40303") + bytes(range(32)) + b"\x20" + bytes(32) + bytes.fromhex("0008c02bc02f130113030100") + bytes.fromhex("0073")
def tls_junk():
    ext = rnd(R.randint(0, 115)); h = bytearray(HELLO + ext)
    k = R.randint(0, 7)
    if k == 0: h = bytearray(rnd(R.randint(1, 600)))
    elif k == 1: h = h[:R.randint(1, len(h))]
    elif k == 2: h[3:5] = struct.pack(">H", R.choice([0, 1, 16384, 16385, 65535]))
    elif k == 3: h[6:9] = b"\xff\xff\xff"
    elif k == 4: h = bytearray(b"\x16\x03\x03" + struct.pack(">H", 16384) + rnd(16384))
    elif k == 5: h = bytearray(R.choice([b"\x15", b"\x17", b"\x14", b"\x18", b"\x00"]) + b"\x03\x03\x00\x02\x02\x28") * R.randint(1, 40)
    elif k == 6: h = bytearray(req())
    else: h[R.randrange(len(h))] ^= 1 << R.randrange(8)
    note("broken encryption", raw([bytes(h)], tls=False, wait=.6, p=port))
def mutate(d):
    d = bytearray(d)
    for _ in range(R.choice([1, 1, 2, 4, 12])):
        i = R.randrange(len(d) + 1); k = R.randint(0, 6)
        if k == 0 and d: d[i % len(d)] = R.getrandbits(8)
        elif k == 1: d[i:i] = rnd(R.randint(1, 20))
        elif k == 2: del d[i:i + R.randint(1, 20)]
        elif k == 3: d[i:i] = R.choice([b"\r\n", b"\0", b"%", b'"', b"\\", b"{", b"[", b":", b"\xff", b" "]) * R.choice([1, 2, 50, 300])
        elif k == 4: d[i:i] = d[i:i + R.randint(1, 100)] * R.randint(1, 8)
        elif k == 5: d[i:i] = R.choice([b"99999999999999999999", b"-1", b"0x7fffffff", b"1e309", b"nan"])
        else: d = d[:i] or d
    return bytes(d)
def random_round(until, keyed=()):
    k = list(keyed); mcp = [("Content-Type", "application/json"), ("MCP-Protocol-Version", "2026-07-28"), ("Mcp-Method", "tools/call"), ("Mcp-Name", "set_light")]
    P = "io.modelcontextprotocol/"; call = lambda n, a: json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": n, "arguments": a}}).encode()
    good = [("changed requests", lambda: req(*R.choice(ROUTES), k + [("Cookie", "s=" + "a" * 32)], R.choice(BODIES)))] * 3 + [("changed sign-in", lambda: req("POST", "/login", k, b'{"password":"4blue3green9red"}'))]
    if k:
        thrl = '#@ thrl: 1\n#@ leds: 43\n#@ points: 3\n#@ light[2]{point,leds,color,level,fade}:\n#@   0,all,"#00ff40",40,0\n#@   1.5,0-10,"#ff0000",80,1\n0 0\n1 0.5\n2 1\n'
        good += [("changed AI messages", lambda: (lambda b: req("POST", "/mcp", k + R.choice([[], mcp]), b))(mutate(R.choice([call("set_light", {"mode": "arc", "dir": 45, "color": "#ff0000"}), call("save_pattern", {"name": "f.thrl", "pattern": mutate(thrl.encode()).decode("latin1")}), call("preview_light", {"pattern": mutate(thrl.encode()).decode("latin1"), "point": 1.2}), call("set_speed", {"mm_per_second": 5})]))))] * 6 + [("changed uploads", lambda: req("PUT", "/files/f.thrl", k, mutate(thrl.encode())))] * 2
    while time.time() < until and alive():
        if not k and R.random() < .3: tls_junk(); continue
        kind, f = R.choice(good); d = f(); note(kind, raw(d if kind in ("changed AI messages", "changed uploads") else mutate(d), wait=.6))
        if not k and R.random() < .1: note("plain HTTP", raw(mutate(d), tls=False, wait=.6))
with t:
    t.up(); t.login(); key = t.call("POST", "/keys/add", {"name": "fuzz"})[1]["key"]; own = t.cookie; h0 = heap()
    fixed(); ck("fixed set, not signed in: no restart", alive(), dict(sent)); h1 = heap(); sessions = t.call("GET", "/session")[1]["access"]; ck("the owner is still signed in", sessions == "full")
    random_round(time.time() + secs * .3); h2 = heap(); random_round(time.time() + secs * .3); h3 = heap(); ck("random set, not signed in: no restart", alive(), sent)
    K = [("Authorization", "Bearer " + key)]; fixed(K); random_round(time.time() + secs * .4, K); ck("the same with a program's key: no restart", alive(), sent); busy = heap(); t.call("POST", "/stop"); h4 = heap(); print("before the drawing was stopped", busy)   # a drawing holds its points and light while it runs
    ck("no memory lost over time", min(h3[0], h4[0]) > h1[0] - 8000 and h4[1] > 60000, f"free now, and least of the fast memory: start {h0}, {h1}, {h2}, {h3}, {h4}")
    a = time.time(); s = t.call("GET", "/status"); ck("still quick and right", s[0] == 200 and time.time() - a < 1.5 and s[1]["state"] in ("idle", "unhomed", "homing", "moving", "paused"), s); ck("nothing got in: no key or program added, password the same", t.call("GET", "/hooks")[1] == {"hooks": []} and len(t.call("GET", "/keys")[1]["keys"]) == 2, t.call("GET", "/keys")[1])
    if not alive(): print(re.findall(r".*(?:Guru|assert|abort|rst:|Backtrace).*", log())[:8])
    print("replies", replies)
print("RESULT", name, "PASS" if not t.bad else f"{t.bad} FAILED")
