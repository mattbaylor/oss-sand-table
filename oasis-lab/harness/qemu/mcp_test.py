# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""The table's own MCP endpoint: the rules of the protocol, bad messages, big patterns, and that the table stays quick meanwhile."""
import base64, json, os, sys, math, socket, ssl, threading, time
from table import *
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../format")); import thrl1 as R
t = Table(8086, "mcpt", 300, IMG="ready.bin"); ck = t.check; P = "io.modelcontextprotocol/"; NEW = "2026-07-28"
def rpc(method, params=None, id=1, modern=False, drop=(), **over):
    m = {"jsonrpc": "2.0", "method": method, "params": params or {}}; h = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
    if id is not None: m["id"] = id
    if modern:
        m["params"] = {**m["params"], "_meta": {P + "protocolVersion": NEW, P + "clientInfo": {"name": "t", "version": "1"}, P + "clientCapabilities": {}}}
        h |= {"MCP-Protocol-Version": NEW, "Mcp-Method": method} | ({"Mcp-Name": m["params"]["name"]} if method == "tools/call" else {})
    h |= over.pop("h", {}); [h.pop(k, None) for k in drop]; m["params"].get("_meta", {}).update(over.pop("meta", {}))
    return t.call("POST", "/mcp", json.dumps(m).encode(), **h)
def tool(tool_name, modern=False, /, **a):
    n, j = rpc("tools/call", {"name": tool_name, "arguments": a}, modern=modern); r = j["result"]; return r["isError"], r["content"][0]["text"]
err = lambda x: (x[0], x[1]["error"]["code"]) if isinstance(x[1], dict) and "error" in x[1] else x
def pat(n, light=True): return "\n".join((["#@ thrl: 1", "#@ leds: 43", f"#@ points: {n}", "#@ light[2]{point,leds,color,level,fade}:", '#@   0,all,"#00ff40",40,0', '#@   20.5,0-10,"#ff0000",80,10'] if light else []) + [f"{i/20*math.pi:.4f} {i/n:.5f}" for i in range(n)])
with t:
    t.up(); ck("nothing without a key", rpc("tools/list")[0] == 401); t.login()
    key = t.call("POST", "/keys/add", {"name": "mcptest"})[1]["key"]; full = t.cookie; t.cookie = None; t.key = key
    ck("another web site is refused", rpc("tools/list", h={"Origin": "https://evil.example"})[0] == 403); ck("GET and DELETE say POST only", [t.raw(m, "/mcp")[0] for m in ("GET", "DELETE")] == [405, 405])
    n, j = rpc("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}}); ck("greets a client of last year in its version", n == 200 and j["result"]["protocolVersion"] == "2025-06-18" and "tools" in j["result"]["capabilities"], j)
    ck("offers the newest greeted version to an unknown one", rpc("initialize", {"protocolVersion": "1999-01-01"})[1]["result"]["protocolVersion"] == "2025-11-25")
    n, _, b = t.raw("POST", "/mcp", b'{"jsonrpc":"2.0","method":"notifications/initialized"}'); ck("news is accepted without an answer", (n, b) == (202, "")); ck("ping", rpc("ping")[1]["result"] == {})
    a, b = rpc("tools/list")[1]["result"], rpc("tools/list", modern=True)[1]["result"]; ck("lists 19 tools the same to both", len(a["tools"]) == 19 and a["tools"] == b["tools"] and set(a) == {"tools"} and b["resultType"] == "complete" and b["cacheScope"] == "public" and all(x["inputSchema"]["type"] == "object" for x in a["tools"]))
    n, j = rpc("server/discover", modern=True); ck("discovery", n == 200 and NEW in j["result"]["supportedVersions"] and j["result"]["_meta"][P + "serverInfo"]["name"] == "sand-table", j)
    ck("header and body must agree", [err(rpc("tools/call", {"name": "table_status"}, modern=True, h=h)) for h in ({"Mcp-Name": "draw"}, {"Mcp-Method": "tools/list"}, {"MCP-Protocol-Version": "2025-11-25"})] == [(400, -32020)] * 3)
    ck("missing headers", [err(rpc("tools/call", {"name": "table_status"}, modern=True, drop=[h])) for h in ("Mcp-Name", "Mcp-Method", "MCP-Protocol-Version")] == [(400, -32020)] * 3)
    ck("an encoded name counts", rpc("tools/call", {"name": "table_status"}, modern=True, h={"Mcp-Name": "=?base64?" + base64.b64encode(b"table_status").decode() + "?="})[0] == 200)
    x = rpc("tools/list", modern=True, h={"MCP-Protocol-Version": "2030-01-01"}, meta={P + "protocolVersion": "2030-01-01"}); ck("an unknown version is told which ones work", err(x) == (400, -32022) and NEW in x[1]["error"]["data"]["supported"], x)
    ck("unknown method", [err(rpc("x/y", modern=m)) for m in (True, False)] == [(404, -32601), (200, -32601)]); ck("the greeting is gone from the new version", err(rpc("initialize", modern=True)) == (404, -32601)); ck("unknown tool", err(rpc("tools/call", {"name": "nope"})) == (200, -32602))
    ck("missing capabilities", err(rpc("tools/list", modern=True, meta={P + "clientCapabilities": None})) == (400, -32602))
    ck("rubbish", [err(t.call("POST", "/mcp", b))[0] for b in (b"", b"{", b"[]", b"[{}]", b"3", b'{"jsonrpc":"2.0","id":1}', b'{"jsonrpc":"2.0","id":{},"method":"ping"}', b"\0\0", b"[" * 3000, b'{"a":' * 700)] == [400] * 10)
    ck("rubbish arguments", all(tool(*x[:1], **x[1])[0] for x in (("draw", {}), ("draw", {"name": "../x.thr"}), ("draw", {"name": 3}), ("draw", {"name": "none.thr"}), ("control", {"action": "wipe"}), ("set_speed", {"mm_per_second": "fast"}), ("set_speed", {"mm_per_second": 1e300}), ("set_dimmer", {"level": 3}), ("set_light", {"mode": "x&y"}), ("set_light", {"mode": "arc", "dir": "n"}), ("set_light", {"mode": "arc", "color": "#zzzzzz"}), ("delete_pattern", {"name": "none.thr"}), ("save_pattern", {}))))
    ck("a pattern's faults are named by line, nothing saved", [tool("save_pattern", name="a.thrl", pattern=p) for p in ("0 0\n1 1.2", "hello", "0 0", pat(50).replace(",40,0", ",400,0"), pat(50).replace("points: 50", "points: 49"))] and tool("list_patterns")[1] == "[]", [tool("save_pattern", name="a.thrl", pattern=p)[1] for p in ("0 0\n1 1.2", pat(50).replace(",40,0", ",400,0"), pat(50).replace("points: 50", "points: 49"))])
    e = tool("save_pattern", True, name="s.thrl", pattern=pat(200)); f = t.raw("GET", "/files/s.thrl"); ck("saves exactly what it was given", not e[0] and f[2] == pat(200) + "\n", e[1])
    big = pat(14000); a = time.time(); w = [0]; stop = [False]
    def poll():
        o = Table.__new__(Table); o.port, o.name, o.bad, o.cookie, o.key, o.c, o.ctx = t.port, "poll", 0, None, key, None, t.ctx
        while not stop[0]: b = time.time(); o.call("GET", "/status"); w[0] = max(w[0], time.time() - b); time.sleep(.05)
    th = threading.Thread(target=poll); th.start(); time.sleep(.5); e = tool("save_pattern", name="big.thrl", pattern=big); d = time.time() - a; stop[0] = True; th.join()
    ck(f"a {len(big)//1000} KB pattern is saved while the table keeps answering", not e[0] and t.raw("GET", "/files/big.thrl")[2] == big + "\n" and w[0] < 2, f"{e[1]} {d:.1f} s, longest wait {w[0]:.2f} s")
    ck("a bigger one is refused, with the way round", t.call("POST", "/mcp", b" " * 300001)[0] == 413); t.c = None
    sc = lambda v: round(255 * (12.92 * v if v <= .0031308 else 1.055 * v ** (1 / 2.4) - .055)); d = R.parse(pat(200).encode()); bad = []
    for at in (0, 20.5, 25, 40, 199):
        got = [[int(x["color"][k:k+2], 16) for k in (1, 3, 5)] for x in json.loads(tool("preview_light", pattern=pat(200), point=at)[1])["leds"]]; want = [list(map(sc, c)) for c in R.map_to_table(d.light_at(at), 43, 308, True)]
        bad += [(at, k, a, b) for k, (a, b) in enumerate(zip(got, want)) if max(abs(x - y) for x, y in zip(a, b)) > 1] + ([] if len(got) == 43 else [len(got)])
    ck("shows the light before saving, as the reference has it", not bad, bad[:3])
    ck("the definition can be read", "# THRL 1" in tool("pattern_format")[1]); ck("light and dimmer by hand", json.loads(tool("set_light", mode="arc", dir=45, color="#ff0000", width=90)[1])["dir"] == 45 and not tool("set_dimmer", level=.8)[0]); ck("speed", tool("set_speed", mm_per_second=10)[1] == "Speed 10.0 mm/s.")
    e = tool("draw", True, name="s.thrl"); s = t.wait("/status", lambda s: s["state"] == "moving", 90); ck("draws", not e[0] and bool(s) and s["playing"] == "s.thrl", e); ck("not twice, and not away with it", tool("draw", name="s.thrl")[0] and tool("delete_pattern", name="s.thrl")[0] and tool("save_pattern", name="s.thrl", pattern=pat(20))[0])
    a = time.time(); tool("control", action="stop"); ck("stop", time.time() - a < 1 and bool(t.wait("/status", lambda s: s["state"] == "idle" and not s["playing"], 8))); ck("deletes", not tool("delete_pattern", name="s.thrl")[0] and "s.thrl" not in tool("list_patterns")[1])
    c = ssl.create_default_context(); c.check_hostname = False; c.verify_mode = ssl.CERT_NONE; der = c.wrap_socket(socket.create_connection(("127.0.0.1", t.port))).getpeercert(True)
    n, _, pem = t.raw("GET", "/sandtable.pem"); ck("gives its certificate", n == 200 and ssl.PEM_cert_to_DER_cert(pem) == der); c = ssl.create_default_context(cadata=pem)
    try: c.wrap_socket(socket.create_connection(("127.0.0.1", t.port)), server_hostname="sandtable.local"); e = ""
    except Exception as x: e = repr(x)
    ck("a program that is given the certificate accepts it by name", not e, e); s = t.call("GET", "/status")[1]; log = open(OUT + "mcptserial.log").read(); ck("no crash", log.count("rst:") == 1 and "Guru" not in log, f"least free memory {s['heap_low']}")
print("RESULT mcp", "PASS" if not t.bad else f"{t.bad} FAILED")
