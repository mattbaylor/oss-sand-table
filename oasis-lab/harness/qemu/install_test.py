# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""The table gets a release by itself: python3 install_test.py   Needs ready.bin and fw-update.bin of the same build.
A small server stands in for GitHub: it sends the table on to another address first, and can break in several ways."""
import http.client, http.server, json, os, re, sys, threading, time
from table import OUT, Table
GOOD = open(OUT + "fw-update.bin", "rb").read(); asked = []; mode = "ok"
def named(v): b = bytearray(GOOD); b[48:80] = v.encode().ljust(32, b"\0"); return bytes(b)      # the checksum at its end no longer fits, so it can't be installed
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"      # the table asks again on the same connection when it is sent on within one host
    def log_message(s, *a): pass
    def do_GET(s):
        asked.append(s.path)
        if mode == "missing": s.send_error(404); return
        if s.path.startswith("/v"): s.send_response(302); s.send_header("Location", "http://10.0.2.100/file?" + "x" * 900); s.send_header("Content-Length", "0"); s.end_headers(); return
        b = {"other": named("9.9"), "foreign": b"\xe9" + b"x" * 9000, "page": b"<html>" * 900}.get(mode, WANT); s.send_response(200); s.send_header("Content-Length", str(len(b))); s.end_headers()
        try:
            if mode == "cut": s.wfile.write(b[:len(b) // 3]); s.close_connection = True; return
            if mode == "silent": s.wfile.write(b[:len(b) // 3]); s.wfile.flush(); time.sleep(40); return
            if mode == "slowly": [(s.wfile.write(b[i:i + 20000]), time.sleep(.3)) for i in range(0, len(b), 20000)]; return
            s.wfile.write(b)
        except OSError: pass
V = "1.1"; WANT = GOOD if GOOD[48:80].split(b"\0")[0] == V.encode() else None
if not WANT: sys.exit(f"build it with OASIS_VERSION={V}, so that it is the release that is asked for")
http.server.ThreadingHTTPServer.handle_error = lambda *a: None
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 9101), H); threading.Thread(target=srv.serve_forever, daemon=True).start(); t = Table(8091, "inst", 420, IMG="ready.bin", HOOK="9101")
def install(v=V):
    n, _, b = t.raw("POST", f"/update?version={v}"); t.c = None
    try: return n, [json.loads(x) for x in b.splitlines()]
    except ValueError: return n, b
P = "".join(f"{i / 4:.4f} {.3 + .3 * (i % 40) / 40:.4f}\n" for i in range(400)); log = lambda: open(OUT + "instserial.log", errors="replace").read()
with t:
    ck = t.check; t.up(); t.login(); runs = t.call("GET", "/status")[1]["version"]
    ck("only a release's number will do", {install(v)[0] for v in ("", "1", "1.", ".1", "1..2", "1.2.3.4", "1.1-rc1", "..", "1.1/../x", "latest", "1.1%2f", "9" * 20 + ".1")} == {400} and not asked, asked)
    key = t.call("POST", "/keys/add", {"name": "prog"})[1]["key"]; own, t.cookie, t.key = t.cookie, None, key; ck("a program's key can't", install()[0] == 403); t.key = None; ck("nor can a stranger", install()[0] == 401); t.cookie = own; ck("and GitHub wasn't asked", not asked)
    ck("half a minute after a start it may", t.wait("/status", lambda s: s["up"] > 31, 40) is not None)
    for mode, want in (("missing", "couldn't get"), ("foreign", "isn't a program"), ("page", "isn't a program"), ("other", "another version"), ("cut", "arrive whole"), ("silent", "arrive whole")):
        a = time.time(); n, l = install(); ck(f"{mode}: refused, and says why", n == 200 and want in l[-1].get("error", "-") and time.time() - a < 35, (l[-1:], f"{time.time() - a:.0f} s"))
        s = t.call("GET", "/status")[1]; ck("   and the table goes on as before", s["version"] == runs and s["up"] > 31 and t.call("POST", "/speed?mm_s=15")[0] == 200)
    t.call("PUT", "/files/draw.thr", P.encode()); mode = "ok"; asked.clear(); t.call("POST", "/play?file=draw.thr"); t.wait("/status", lambda s: s["playing"], 20); ck("never while it draws", install() == (409, [{"error": "stop the drawing first"}]))
    t.wait("/status", lambda s: s["state"] == "moving", 90); t.call("POST", "/pause"); t.wait("/status", lambda s: s["state"] == "paused", 20); ck("nor while a drawing is paused", install()[0] == 409); t.call("POST", "/stop"); t.call("POST", "/home"); ck("nor while the arm finds its center", install()[0] == 409 and not asked, asked); t.wait("/status", lambda s: s["state"] == "idle", 90)
    def two():
        c = http.client.HTTPSConnection("127.0.0.1", 8091, timeout=40, context=t.ctx); c.request("POST", f"/update?version={V}", b"", {"Cookie": "s=" + t.cookie}); return c, c.getresponse()
    mode = "slowly"; c, r = two(); first = json.loads(r.readline()); ck("it says how far it is", first["of"] == len(WANT) and 0 < first["got"] < len(WANT), first)
    no = {p: t.call("POST", p) for p in ("/play?file=draw.thr", "/home", "/bench/setup?ball=left", "/bench/scan", "/reach?percent=98")}; ck("nothing starts the arm meanwhile", all(n == 409 and "being updated" in j["error"] for n, j in no.values()), no); ck("nor a second update", install()[0] == 503 and t.call("PUT", "/update", b"x" * 2000)[0] in (503, 409)); ck("but Stop is always taken", t.call("POST", "/stop")[0] == 200)
    c.sock and c.sock.close(); r.close(); c.close(); time.sleep(1); ck("when nobody waits for it any more, it gives up", t.wait("/status", lambda s: t.call("POST", "/reach?percent=97")[0] == 200, 30) is not None and t.call("GET", "/status")[1]["version"] == runs)
    mode = "ok"; asked.clear(); a = time.time(); n, l = install(); ck("a good one goes on", n == 200 and l[-1] == {"ok": True} and l[-2]["got"] == l[-2]["of"] == len(WANT), (l[-2:], f"{time.time() - a:.0f} s")); ck("from the release's address, and where GitHub sends it", len(asked) == 2 and asked[0] == f"/v{V}/table-update.bin" and len(asked[1]) > 900, [x[:40] for x in asked])
    ck("until the restart nothing starts the arm", t.call("POST", "/play?file=draw.thr")[0] == 409); time.sleep(4); t.c = None; t.up(); t.login(); ck("the table runs it", t.call("GET", "/status")[1]["version"] == V); ck("right after the start it takes no other", install()[0] == 409)
    ck("it stays, in the other place", t.wait("/status", lambda s: "running from ota_1" in log(), 45) is not None); ck("files and the arm's setup are kept", len(t.call("GET", "/files")[1]) == 1 and t.call("GET", "/bench")[1]["unlocked"]); ck("no crash", not re.search(r"Guru|abort\(\)|panic|overflow", log()))
t.result(); sys.exit(t.bad)
