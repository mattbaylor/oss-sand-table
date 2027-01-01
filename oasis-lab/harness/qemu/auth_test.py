# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""First start to ready table, as the owner does it: read the code off the ring, choose a password. The first setup of the arm comes after that,
in setup_test.py good. Leaves locked.bin in FW_RUN (else ~/fw-run) for it and other tests. auth_test.py  (about a minute and a half)"""
import http.client, json, re, shutil, subprocess, sys, time
from table import *
shutil.copy(OUT + "fw.bin", OUT + "first.bin")
with Table(8082, "auth", 170, IMG="first.bin", KEEP="1") as t:
    ck = t.check; s = t.up(); ck("first start asks for a code", s == {"access": "none", "code": True, "has_password": False}, s)
    closed = [t.call(m, p)[0] for m, p in (("GET", "/status"), ("GET", "/files"), ("GET", "/files/a.thr"), ("PUT", "/files/a.thr"), ("DELETE", "/files/a.thr"), ("POST", "/play?file=a.thr"), ("POST", "/home"),
      ("POST", "/led?mode=off"), ("GET", "/wifi"), ("GET", "/wifi/scan"), ("POST", "/wifi"), ("GET", "/keys"), ("POST", "/keys/add"), ("GET", "/log"), ("GET", "/bench"), ("POST", "/bench/setup?ball=out"), ("POST", "/bench/unlock"), ("POST", "/password"), ("POST", "/logout"))]
    ck("everything else needs a sign-in", set(closed) == {401}, closed)
    ck("a made-up session or key is refused", t.call("GET", "/status", Cookie="s=" + "a" * 32)[0] == 401 and t.call("GET", "/status", Authorization="Bearer " + "a" * 32)[0] == 401)
    c = http.client.HTTPConnection("127.0.0.1", 9082, timeout=10); c.request("GET", "/status"); r = c.getresponse(); ck("plain HTTP only points at HTTPS", r.status == 302 and r.headers["Location"] == "https://127.0.0.1/", (r.status, r.headers["Location"]))
    c = http.client.HTTPConnection("127.0.0.1", 9082, timeout=10); c.request("POST", "/login", b"{}"); ck("and takes no password", c.getresponse().status in (404, 405))
    pem = ssl.get_server_certificate(("127.0.0.1", 8082)); open(OUT + "table.pem", "w").write(pem)
    x = subprocess.run(["openssl", "x509", "-noout", "-text", "-nameopt", "multiline", "-fingerprint", "-sha256"], input=pem, capture_output=True, text=True).stdout
    print(re.sub(r"(?m)^\s*([0-9a-f]{2}:)+.*\n", "", x)[:2400]); ck("certificate says why", "device in your home" in x and "Browsers warn" in x and "sandtable.local" in x)
    code = t.ring_code(); ck("ring blinks a readable code", bool(code) and re.fullmatch(r"(\d(red|green|blue)){3}", code), code)
    ck("a wrong code is refused", t.login("1red1red1red" if code != "1red1red1red" else "2red1red1red") == 403)
    spaced = re.sub(r"(\d)([a-z]+)", lambda m: f"{m[1]} {m[2].title()}, ", code); ck("the right one works, however it is typed", t.login(spaced) == 200, spaced)
    ck("but only leads to choosing a password", t.call("GET", "/session")[1]["access"] == "must_set" and t.call("GET", "/status")[0] == 403 and t.call("POST", "/bench/setup?ball=out")[0] == 403)
    ck("the code works once", t.call("POST", "/login", {"password": code}, Cookie="x=1")[0] == 403)
    ck("weak or code-like passwords refused", [t.call("POST", "/password", {"password": p})[0] for p in ("short", "", "4blue3green9red", "x" * 65)] == [400] * 4)
    old = t.cookie; n = t.call("POST", "/password", {"password": PASSWORD})[0]; ck("own password set", n == 200 and t.call("GET", "/session")[1] == {"access": "full", "code": False, "has_password": True})
    ck("the first session is dead", t.call("GET", "/session", Cookie="s=" + old)[1]["access"] == "none"); _, h, _ = t.raw("POST", "/login", json.dumps({"password": PASSWORD}).encode()); ck("cookie is locked down", all(w in h["Set-Cookie"] for w in ("HttpOnly", "Secure", "SameSite=Strict")))
    ck("change needs the old one", t.call("POST", "/password", {"password": "another-one", "old": "nope-nope"})[0] == 403)
    n, k = t.call("POST", "/keys/add", {"name": "ai"}); ck("a key for the AI", n == 200 and len(k["key"]) == 32); fp = re.search(r"ingerprint=(\S+)", x)[1].replace(":", "").lower(); ck("fingerprint matches the certificate", k["fingerprint"] == fp)
    own, t.cookie, t.key = t.cookie, None, k["key"]
    ck("the key can run the table", t.call("GET", "/status")[0] == 200 and t.call("GET", "/files")[0] == 200); ck("but not own it", [t.call(m, p)[0] for m, p in (("POST", "/password"), ("GET", "/keys"), ("POST", "/keys/add"), ("GET", "/wifi"), ("POST", "/wifi"), ("POST", "/bench/stop"), ("POST", "/bench/unlock"), ("POST", "/bench/setup?ball=out"))] == [403] * 8)
    t.cookie, t.key = own, None; n, k2 = t.call("POST", "/keys/add", {"name": "spare"}); ck("names are checked", [t.call("POST", "/keys/add", {"name": b})[0] for b in ("ai", "", "a b", "x" * 17, '"')] == [400] * 5)
    t.call("POST", "/keys/remove", {"name": "spare"}); ck("a cancelled key stops at once, the other goes on", t.call("GET", "/status", Cookie="x=1", Authorization="Bearer " + k2["key"])[0] == 401 and t.call("GET", "/status", Cookie="x=1", Authorization="Bearer " + k["key"])[0] == 200)
    ck("locked: won't draw or home", t.call("PUT", "/files/a.thr", b"0 0\n1 0.5\n")[0] == 200 and t.call("POST", "/play?file=a.thr")[0] == 409 and t.call("POST", "/home")[0] == 409 and t.call("POST", "/bench/unlock")[0] == 409); t.call("DELETE", "/files/a.thr")
    ck("a new table isn't set up", not t.call("GET", "/bench")[1]["ready"]); ck("the first setup begins, and asks", t.call("POST", "/bench/setup?ball=out")[0] == 200 and t.wait("/bench", lambda b: b["ask"] == "light", 10) is not None)
    own, t.cookie, t.key = t.cookie, None, k["key"]; no = t.call("GET", "/bench")[1]["no"]; ck("a program's key can't answer", t.call("POST", f"/bench/answer?no={no}&is=yes")[0] == 403); t.cookie, t.key = own, None
    t.call("POST", "/bench/stop"); ck("Stop ends it", (t.wait("/bench", lambda b: not b["busy"], 4) or {}).get("result") == "stopped"); p = [json.loads(l)["p0"] for l in open(OUT + t.name + "trace.jsonl").read().split("\n")[:-1] if '"ledc"' in l]; ck("and nothing has moved", not p or max(p) - min(p) < 1)
    print("status", t.call("GET", "/status")[1]); own = t.cookie; w = [t.login("wrong-%d" % i) for i in range(6)]; ck("five wrong tries (one was above), then a wait, even for the right one", w == [403] * 4 + [429] * 2 and t.login() == 429, w); t.cookie = own
    ck("signed-in browsers carry on meanwhile", t.call("GET", "/status")[0] == 200); x = [t.call("POST", "/login", b, Cookie="x=1")[0] for b in (b"[" * 399, b'{"a":' * 79, b'{"password":"' + b"[" * 60 + b'"}')]; ck("hundreds of brackets, sent by a stranger, do no harm", set(x) == {429} and t.call("GET", "/status")[0] == 200 and open(OUT + t.name + "serial.log").read().count("rst:") == 1, x)
    json.dump(k, open(OUT + "key.json", "w")); time.sleep(1)
shutil.copy(OUT + "first.bin", OUT + "locked.bin"); t.result()
