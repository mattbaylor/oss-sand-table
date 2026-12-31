# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Webhooks and updates: python3 hook_test.py
A small server on the VM stands in for the owner's program: it checks every signature, and can be broken in several ways."""
import base64, hashlib, hmac, http.server, json, os, re, socket, sys, threading, time
from table import BUILT, OUT, Table
got = []; mode = "ok"; secret = {}; tries = []
class H(http.server.BaseHTTPRequestHandler):
    def log_message(s, *a): pass
    def do_POST(s):
        b = s.rfile.read(int(s.headers["Content-Length"])); tries.append((time.time(), s.path, mode))
        if mode == "silent": time.sleep(20); return
        if mode == "500": s.send_response(500); s.end_headers(); return
        n, i, w = s.path[1:], s.headers["webhook-id"], s.headers["webhook-timestamp"]
        good = "v1," + base64.b64encode(hmac.new(base64.b64decode(secret[n][6:]), f"{i}.{w}.".encode() + b, hashlib.sha256).digest()).decode() == s.headers["webhook-signature"]
        got.append((n, i, json.loads(b), good)); s.send_response(204); s.end_headers()
http.server.ThreadingHTTPServer.handle_error = lambda *a: print("server:", repr(sys.exc_info()[1])[:150])
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 9100), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
M = OUT + "hook.mon"; t = Table(8088, "hook", 420, IMG="ready.bin", HOOK="9100", MON=f"unix:{M},server,nowait"); U = "http://10.0.2.100/"
def types(n="a"): return [m["type"] for x, _, m, _ in got if x == n]
def until(f, secs):
    e = time.time() + secs
    while time.time() < e:
        if f(): return True
        time.sleep(.2)
    return False
def hook(n): return next((h for h in t.call("GET", "/hooks")[1]["hooks"] if h["name"] == n), None)
def tool(name, /, **a): r = t.call("POST", "/mcp", {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": a}})[1]["result"]; return r["isError"], r["content"][0]["text"]
class As:
    """For a while, talk to the table with a program's key and without the owner's session."""
    def __init__(s, key): s.key = key
    def __enter__(s): s.own, t.cookie, t.key = t.cookie, None, s.key
    def __exit__(s, *a): t.cookie, t.key = s.own, None
def add(n, u): r = t.call("POST", "/hooks/add", {"name": n, "url": u}); secret.update({n: r[1]["secret"]} if r[0] == 200 else {}); return r[0]
P = "".join(f"{i / 4:.4f} {.3 + .3 * (i % 40) / 40:.4f}\n" for i in range(400)); short = "".join(f"{i / 20:.4f} 0.0500\n" for i in range(20))
with t:
    ck = t.check; t.up(); t.login()
    ck("bad addresses refused", [add("x", u) for u in ("ftp://a/", "http://", "http://a b/", "http://a:0/", "http://a:99999/", 'http://a/"', "http://u@a/", "http://" + "a" * 160, "")] == [400] * 9 and add("a b", U) == 400)
    ck("four can be added, a fifth or a double can't", [add("a", U + "a"), add("a", U + "a"), add("b", U + "b"), add("dead", "http://10.0.2.77:81/"), add("d", U + "d"), add("e", U + "e")] == [200, 400, 200, 200, 200, 400])
    ck("removed", t.call("POST", "/hooks/remove", {"name": "d"})[0] == 200 and hook("d") is None and t.call("POST", "/hooks/remove", {"name": "d"})[0] == 400); t.call("POST", "/hooks/remove", {"name": "dead"})
    key = t.call("POST", "/keys/add", {"name": "prog"})[1]["key"]; own, t.cookie, t.key = t.cookie, None, key; ck("a program's key can't see or change them, or update", [t.call("GET", "/hooks")[0], t.call("POST", "/hooks/test", {"name": "a"})[0], t.call("PUT", "/update", b"x" * 2000)[0]] == [403] * 3); t.cookie, t.key = own, None
    every = (("list_webhooks", {}), ("save_webhook", {"name": "m", "url": U + "m"}), ("save_webhook", {"name": "a", "url": U + "x"}), ("delete_webhook", {"name": "a"}), ("test_webhook", {"name": "a"}))
    def shut(key):
        """The same refusal for every webhook tool, that gives no address away; and nothing changed."""
        with As(key): r = [tool(n, **a) for n, a in every]
        return all(no and "may not use webhooks" in s and "10.0.2" not in s for no, s in r) and hook("m") is None and hook("a")["url"] == U + "a"
    ck("MCP: closed to a key that isn't allowed", shut(key)); allow = lambda n, on: t.call("POST", "/keys/allow", {"name": n, "webhooks": on})[0]
    with As(key): ck("a key can't allow itself", allow("prog", True) == 403)
    ck("the owner allows one key", [allow("nobody", True), allow("prog", "yes"), allow("prog", True)] == [400, 400, 200] and t.call("GET", "/keys")[1] == {"keys": ["ai", "prog"], "webhooks": ["prog"]}, t.call("GET", "/keys"))
    with As(key):
        r = tool("save_webhook", name="m", url=U + "m"); secret["m"] = r[1].split()[-1]; ck("MCP: adds one and gives its secret", not r[0] and re.fullmatch(r"whsec_[A-Za-z0-9+/]{32}", secret["m"]), re.sub("whsec_.*", "whsec_...", r[1]))
        l = json.loads(tool("list_webhooks")[1]); ck("MCP: lists them, without secrets", [(h["name"], h["url"]) for h in l] == [(n, U + n) for n in ("a", "b", "m")] and "whsec" not in json.dumps(l), l)
        tool("test_webhook", name="m"); ck("MCP: a test arrives, properly signed", until(lambda: "table.test" in types("m"), 8) and all(g for n, *_, g in got if n == "m"))
        r = tool("save_webhook", name="m", url=U + "m2"); secret["m2"] = secret["m"]; tool("test_webhook", name="m"); ck("MCP: a new address, with the same secret", not r[0] and "whsec" not in r[1] and until(lambda: "table.test" in types("m2"), 8) and all(g for n, *_, g in got if n == "m2"), r[1])
        ck("MCP: bad ones refused, the old address stays", all(tool("save_webhook", **a)[0] for a in ({"name": "m", "url": "ftp://a/"}, {"name": "m"}, {"name": "", "url": U}, {"name": "a b", "url": U}, {"url": U}, {"name": 3, "url": U}, {"name": "m" * 17, "url": U})) and json.loads(tool("list_webhooks")[1])[2]["url"] == U + "m2")
        ck("MCP: a fifth is refused", not tool("save_webhook", name="n", url=U + "n")[0] and tool("save_webhook", name="o", url=U + "o")[0])
        ck("MCP: deletes, once", not tool("delete_webhook", name="n")[0] and not tool("delete_webhook", name="m")[0] and tool("delete_webhook", name="m")[0] and tool("test_webhook", name="m")[0])
        ck("and still nothing else of the owner's", [t.call("GET", "/hooks")[0], t.call("GET", "/keys")[0], t.call("PUT", "/update", b"x" * 2000)[0]] == [403] * 3)
    ck("taken back, it works at once", allow("prog", False) == 200 and shut(key)); allow("prog", True); t.call("POST", "/keys/remove", {"name": "prog"}); key = t.call("POST", "/keys/add", {"name": "prog"})[1]["key"]; ck("a new key of a cancelled one's name isn't allowed", shut(key) and t.call("GET", "/keys")[1]["webhooks"] == [])
    key = t.call("POST", "/keys/add", {"name": "home", "webhooks": True})[1]["key"]
    with As(key): ck("a key can be allowed when it is made", not tool("list_webhooks")[0])
    got.clear(); t.call("POST", "/hooks/test", {"name": "a"}); ck("a test goes to that one only", until(lambda: "table.test" in types(), 8) and "table.test" not in types("b")); h = hook("a"); ck("the page can say so", h["last"] == "delivered" and "secret" not in json.dumps(h), h)
    t.call("PUT", "/files/draw.thr", P.encode()); t.call("PUT", "/files/short.thr", short.encode()); got.clear()
    t.call("POST", "/play?file=draw.thr"); ck("started", until(lambda: "drawing.started" in types(), 90)); t.wait("/status", lambda s: s["point"] > 1, 40)
    t.call("POST", "/pause"); ck("paused", until(lambda: "drawing.paused" in types(), 8)); t.call("POST", "/resume"); ck("resumed", until(lambda: "drawing.resumed" in types(), 8)); t.call("POST", "/stop"); ck("stopped", until(lambda: "drawing.stopped" in types(), 8))
    t.wait("/status", lambda s: not s["playing"], 8); t.call("POST", "/play?file=short.thr"); ck("finished", until(lambda: "drawing.finished" in types(), 60))
    want = ["drawing.started", "drawing.paused", "drawing.resumed", "drawing.stopped", "drawing.started", "drawing.finished"]; time.sleep(1)
    ck("both got everything once, in order, properly signed", types("a") == types("b") == want and all(g for *_, g in got) and len({(n, i) for n, i, *_ in got}) == 12, types())
    s = [m for n, _, m, _ in got if n == "a"]; ck("and it says which drawing and where", s[3]["data"]["file"] == "draw.thr" and 1 < s[3]["data"]["point"] < 399 and s[-1]["data"] == {"file": "short.thr", "point": 19.0} and s[0]["timestamp"] is None, s[3])
    t.call("POST", "/hooks/remove", {"name": "b"}); add("dead", "http://10.0.2.77:81/"); got.clear(); tries.clear(); mode = "500"; t.call("POST", "/hooks/test", {"name": "a"}); ck("a refusal is shown", until(lambda: (hook("a") or {})["last"] == "answered 500", 8))
    until(lambda: len(tries) == 2, 20); mode = "silent"; t.call("POST", "/play?file=draw.thr"); t.wait("/status", lambda s: s["state"] == "moving", 40); slow = []
    for _ in range(60): a = time.time(); t.call("GET", "/status"); slow.append(time.time() - a); time.sleep(.5)
    ck("a silent and a dead address don't slow the table", max(slow) < 1.5, f"slowest answer {max(slow):.2f} s"); h = hook("a"), hook("dead"); ck("and are reported", h[0]["last"] == "no answer" and h[1]["last"] == "could not connect", h)
    until(lambda: False, 35); a = [round(x - tries[0][0]) for x, *_ in tries]; ck("the test message was tried three times over a minute", len(tries) >= 3 and 8 <= a[1] <= 14, a)
    mode = "ok"; t.call("POST", "/stop"); ck("works again afterwards", until(lambda: "drawing.stopped" in types(), 75), types()); t.wait("/status", lambda s: not s["playing"], 8)
    F = open(OUT + "fw.bin", "rb").read()[0x20000:]; n = os.path.getsize(BUILT); F = F[:n]; bad = bytearray(F); bad[n // 2] ^= 255
    ck("something else is no update", t.call("PUT", "/update", b"\xe9" + b"x" * 5000)[0] == 400); r = t.call("PUT", "/update", bytes(bad)); ck("nor is a damaged one", r[0] == 400, r); s = t.call("GET", "/status")[1]; ck("and the table goes on", s["state"] in ("idle", "moving"))
    a = time.time(); r = t.call("PUT", "/update", F); ck("a good one is taken", r[0] == 200, f"{r}, {time.time() - a:.0f} s"); time.sleep(4); t.c = None; t.up(); t.login(); log = lambda: open(OUT + "hookserial.log", errors="replace").read()
    ck("it runs from the other place and stays", until(lambda: "running from ota_1" in log(), 45)); ck("files, messages and unlock kept", len(t.call("GET", "/files")[1]) == 2 and hook("a") and t.call("GET", "/bench")[1]["unlocked"]); ck("the allowed key still is, the other isn't", t.call("GET", "/keys")[1] == {"keys": ["ai", "prog", "home"], "webhooks": ["home"]}, t.call("GET", "/keys")); ck("and says it started", until(lambda: "table.started" in types(), 10))
    ck("another update is taken", t.call("PUT", "/update", F)[0] == 200); time.sleep(4); t.c = None; t.up(); n = len(log()); s = socket.socket(socket.AF_UNIX); s.connect(M); s.sendall(b"system_reset\n"); time.sleep(4); t.c = None; t.up()
    ck("a new version that doesn't stay up half a minute falls back", until(lambda: "running from ota_1" in log()[n:], 45) and log().count("running from ota_0") == 1, re.findall(r"running from \w+", log())); t.login(); ck("with files and messages intact", len(t.call("GET", "/files")[1]) == 2 and hook("a"))
    ck("no crash, arm never late", not re.search(r"Guru|abort\(\)|panic|late by", log()), re.findall(r"late by.*", log())[:3])
t.result(); sys.exit(t.bad)
