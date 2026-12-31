# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Playlists: saving, order, wipe, wait, next, stop, repeat, shuffle, what is gone, and through the AI.   list_test.py [port]"""
import sys, time
from table import *
port = int((sys.argv + ["8189"])[1]); t = Table(port, "lists", 420, IMG=os.environ.get("IMG", "ready.bin")); ck = t.check
line = lambda a, b: f"0 {a}\n0.5 {b}\n".encode(); st = lambda: t.call("GET", "/status")[1]; put = lambda n, **k: t.call("PUT", "/lists/" + n, {"drawings": ["a.thr", "b.thr", "c.thr"], **k})
def watch(until, secs):
    """What the table does, in order, until `until` is true."""
    out = []; end = time.time() + secs
    while time.time() < end:
        s = st(); x = (s["list"]["doing"], s["list"]["at"], s["playing"] if s["list"]["doing"] != "waiting" else s["list"]["next"])
        if s["list"]["name"] and (s["playing"] or x[0] == "waiting") and (not out or out[-1] != x): out.append(x)
        if until(s, out): return out
        time.sleep(.1)
    ck("in time", False, out); return out
over = lambda s, out: bool(out) and not s["list"]["name"]
with t:
    t.up(); ck("a stranger gets nothing", t.call("GET", "/lists")[0] == 401 and t.call("PUT", "/lists/x", {"drawings": ["a.thr"]})[0] == 401); t.login(); t.call("POST", "/speed?mm_s=10")
    for n, a, b in (("a", .5, .6), ("b", .6, .5), ("c", .5, .55), ("wipe", .55, .6)): t.call("PUT", f"/files/{n}.thr", line(a, b))
    ck("saved and read back", put("evening", wipe="wipe.thr", wait_min=.05)[0] == 200 and t.call("GET", "/lists")[1] == [{"name": "evening", "drawings": ["a.thr", "b.thr", "c.thr"], "shuffle": False, "repeat": False, "wait_min": .05, "wipe": "wipe.thr"}], t.call("GET", "/lists"))
    ck("bad ones refused", [put(n, **k)[0] for n, k in (("a%20b", {}), ("x" * 21, {}), ("..", {}), ("x", {"drawings": []}), ("x", {"drawings": "a.thr"}), ("x", {"drawings": ["none.thr"]}), ("x", {"drawings": ["../../a.thr"]}), ("x", {"drawings": ["a.thr"] * 31}), ("x", {"wipe": "none.thr"}), ("x", {"wait_min": -1}), ("x", {"wait_min": "5"}))] == [400] * 11 and len(t.call("GET", "/lists")[1]) == 1)
    ck("30 long names fit", t.call("PUT", "/files/" + "n" * 22 + ".thrl", line(.5, .6))[0] == 200 and put("long", drawings=["n" * 22 + ".thrl"] * 30, wipe="n" * 22 + ".thrl")[0] == 200 and len(next(l for l in t.call("GET", "/lists")[1] if l["name"] == "long")["drawings"]) == 30); t.call("DELETE", "/lists/long")
    ck("lists aren't among the drawings", all(f["name"].endswith((".thr", ".thrl")) for f in t.call("GET", "/files")[1])); ck("no next without a list", t.call("POST", "/next")[0] == 409); ck("an unknown one is refused", t.call("POST", "/play?list=none")[0] == 404)
    ck("starts", t.call("POST", "/play?list=evening")[0] == 200); w = watch(over, 120)
    ck("wipe, drawing, wait, in order", w == [("wipe", 1, "wipe.thr"), ("drawing", 1, "a.thr"), ("waiting", 2, "b.thr"), ("wipe", 2, "wipe.thr"), ("drawing", 2, "b.thr"), ("waiting", 3, "c.thr"), ("wipe", 3, "wipe.thr"), ("drawing", 3, "c.thr")], w); time.sleep(2); s = st(); ck("then rests", s["state"] == "idle" and not s["playing"], s)
    put("round", repeat=True, wait_min=10); t.call("POST", "/play?list=round"); watch(lambda s, o: o and o[-1][0] == "waiting", 40); s = st()["list"]; ck("a long wait counts down", 590 < s["wait_s"] <= 600, s); ck("no homing or update meanwhile", t.call("POST", "/home")[0] == 409 and t.call("PUT", "/update", b"x" * 2000)[0] == 409)
    t.call("POST", "/next"); w = watch(lambda s, o: o and o[-1][0] == "drawing", 10); ck("Next ends the wait", w[-1][2] == "b.thr", w); t.call("DELETE", "/files/c.thr"); seen = []
    for _ in range(4): t.call("POST", "/next"); time.sleep(.4); s = st(); seen.append((s["list"]["doing"], s["playing"] or s["list"]["next"]))
    ck("it goes round, without the one that is gone", bool(st()["list"]["name"]) and "a.thr" in str(seen) and "c.thr" not in str(seen), seen); a = time.time(); ck("Stop ends the list", t.call("POST", "/stop")[0] == 200 and time.time() - a < 3); time.sleep(2); s = st(); ck("and nothing follows", not s["playing"] and not s["list"]["name"] and s["state"] == "idle", s["list"])
    t.call("POST", "/play?list=round"); watch(lambda s, o: o and o[-1][0] == "waiting", 40); ck("one drawing takes over from a list that waits", t.call("POST", "/play?file=b.thr")[0] == 200 and st()["playing"] == "b.thr" and not st()["list"]["name"]); t.wait("/status", lambda s: not s["playing"], 30)
    put("mix", drawings=["a.thr", "b.thr", "wipe.thr"], shuffle=True, repeat=True); t.call("POST", "/play?list=mix"); got = []
    end = time.time() + 60
    while len(got) < 9 and time.time() < end:
        p = st()["playing"]
        if p and (not got or p != got[-1]): got.append(p); t.call("POST", "/next")
        time.sleep(.1)
    ck("shuffled: each once a round, never twice running", len(got) == 9 and all(len(set(got[i:i + 3])) == 3 for i in (0, 3, 6)), got); t.call("POST", "/stop")
    [t.call("DELETE", f"/files/{f}.thr") for f in ("a", "b", "wipe")]; t.call("POST", "/play?list=mix"); time.sleep(1.5); ck("a list with nothing left ends by itself", not st()["list"]["name"]); ck("removed", t.call("DELETE", "/lists/mix")[0] == 200 and t.call("DELETE", "/lists/mix")[0] == 404)
    t.call("PUT", "/files/a.thr", "".join(f"{i / 5:.1f} .5\n" for i in range(600)).encode()); put("on", drawings=["a.thr"], repeat=True); t.call("POST", "/play?list=on"); t.wait("/status", lambda s: s["state"] == "moving", 40); x = t.call("DELETE", "/lists/on"); s = st()
    ck("one that plays isn't removed just like that", x[0] == 409 and "playing" in x[1]["error"] and s["list"]["name"] == "on" and s["playing"] == "a.thr" and any(l["name"] == "on" for l in t.call("GET", "/lists")[1]), x)
    put("on2", drawings=["a.thr"], repeat=True); x = t.call("DELETE", "/lists/on?renamed=on2"); s = st(); ck("renamed while it plays: it plays on", x[0] == 200 and s["list"]["name"] == "on2" and s["state"] == "moving" and [l["name"] for l in t.call("GET", "/lists")[1] if l["name"][:2] == "on"] == ["on2"], (x, s["list"]))
    put("other", drawings=["a.thr"]); x = t.call("DELETE", "/lists/other?playing=stop"); ck("another one goes and the table plays on", x[0] == 200 and st()["state"] == "moving", x)
    a = time.time(); x = t.call("DELETE", "/lists/on2?playing=stop"); b = time.time() - a; time.sleep(1.5); s = st(); ck("removed and stopped at once", x[0] == 200 and b < 3 and not s["playing"] and not s["list"]["name"] and s["state"] == "idle" and not any(l["name"] == "on2" for l in t.call("GET", "/lists")[1]), (x, round(b, 2), s["list"]))
    r = lambda n, **a: t.call("POST", "/mcp", json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": n, "arguments": a}}).encode(), Accept="application/json, text/event-stream", **{"Content-Type": "application/json"})[1]["result"]
    t.call("PUT", "/files/a.thr", line(.5, .6)); x = [r("save_playlist", name="ai", drawings=["a.thr"]), r("list_playlists"), r("start_playlist", name="ai"), r("delete_playlist", name="ai"), r("control", action="next"), r("start_playlist", name="ai&file=a.thr"), r("control", action="stop"), r("delete_playlist", name="ai")]; ck("AI programs can use them", [y["isError"] for y in x] == [False] * 3 + [True, False, True, False, False] and '"ai"' in x[1]["content"][0]["text"], x)
    s = st(); ck("memory is fine", s["heap_low"] > 60000, s["heap_low"])
t.result()
