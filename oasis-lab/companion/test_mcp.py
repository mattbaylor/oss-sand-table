# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# /// script
# dependencies = ["mcp>=1.10,<2"]
# ///
"""Drives oasis_mcp.py over stdio as an AI client would. OASIS_URL must point at the harness, not the table."""
import asyncio, json, math, os, sys
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
assert "127.0.0.1" in os.environ["OASIS_URL"], "harness only"
bad = 0
def check(n, ok, info=""):
    global bad; bad += not ok; print("ok   " if ok else "FAIL ", n, str(info)[:170], flush=True)
async def main():
    p = StdioServerParameters(command=sys.executable, args=[os.path.join(os.path.dirname(os.path.abspath(__file__)), "oasis_mcp.py")], env=dict(os.environ))
    async with stdio_client(p) as (r, w), ClientSession(r, w) as s:
        await s.initialize()
        async def t(tool, **a):
            x = await s.call_tool(tool, a); return x.isError, "".join(c.text for c in x.content)
        async def until(f, secs):
            for _ in range(int(secs * 4)):
                j = json.loads((await t("table_status"))[1])
                if f(j): return j
                await asyncio.sleep(.25)
        check("tools", True, [x.name for x in (await s.list_tools()).tools])
        spiral = "\n".join(["#@ thrl: 1", "#@ leds: 43", "#@ points: 201", "#@ light[2]{point,leds,color,level,fade}:", '#@   0,all,"#00ff40",40,0', '#@   20.5,0-10,"#ff0000",80,10'] + [f"{i/20*math.pi:.4f} {i/200:.4f}" for i in range(201)])
        check("save", not (e := await t("save_pattern", name="spiral.thrl", pattern=spiral))[0], e[1])
        for n, a in (("bad name", dict(name="../x.thr", pattern=spiral)), ("rho over 1", dict(name="a.thr", pattern="0 0\n1 1.2")), ("not numbers", dict(name="a.thr", pattern="hello world"))):
            e = await t("save_pattern", **a); check("refuses " + n, e[0], e[1])
        e = await t("save_pattern", name="a.thrl", pattern=spiral.replace(",40,0", ",400,0")); check("refuses a bad light line, says where", e[0] and "line 5" in e[1], e[1])
        e = await t("preview_light", pattern=spiral, point=40); j = json.loads(e[1]) if not e[0] else {"leds": []}; red = [x["theta"] for x in j["leds"] if x["color"] == "#e10000" or x["color"].startswith("#d") or x["color"].startswith("#c")]; check("shows the light before saving", len(j["leds"]) == 43 and len(red) == 11, e[1])
        check("not saved", "a.thr" not in (await t("list_patterns"))[1]); check("format guide", "# THRL 1" in (await t("pattern_format"))[1])
        check("dimmer", not (await t("set_dimmer", level=.8))[0] and (await t("set_dimmer", level=3))[0])
        check("listed", "spiral.thrl" in (await t("list_patterns"))[1])
        e = await t("set_light", mode="arc", dir=45, color="#ff0000", width=90); check("light", not e[0] and json.loads(e[1])["dir"] == 45, e[1])
        await t("set_speed", mm_per_second=10)
        check("draw", not (e := await t("draw", name="spiral.thrl"))[0], e[1])
        check("second draw refused", (e := await t("draw", name="spiral.thrl"))[0], e[1])
        j = await until(lambda j: j["state"] == "moving" and j["led"]["mode"] == "pattern", 90); check("homes, draws, light follows", j is not None, j)
        await asyncio.sleep(4); await t("control", action="stop")
        j = await until(lambda j: j["state"] == "idle" and not j["playing"], 5); check("stops, still homed", j is not None, j)
        rho = j and j["rho"]; check("draws again without homing", not (await t("draw", name="spiral.thrl"))[0])
        j = await until(lambda j: j["state"] in ("homing", "moving"), 8); check("no second homing", bool(j) and j["state"] == "moving", j)
        await t("control", action="stop"); await until(lambda j: not j["playing"], 5)
        check("delete", not (await t("delete_pattern", name="spiral.thrl"))[0] and (await t("list_patterns"))[1] in ("", "[]"))
    for n, e in (("a wrong certificate gets nothing", {"OASIS_FINGERPRINT": "0" * 64}), ("a wrong key is refused", {"OASIS_KEY": "x" * 32}), ("plain HTTP is refused", {"OASIS_URL": os.environ["OASIS_URL"].replace("https", "http")})):
        async with stdio_client(StdioServerParameters(command=p.command, args=p.args, env={**os.environ, **e})) as (r, w), ClientSession(r, w) as s:
            await s.initialize(); x = await s.call_tool("table_status", {}); check(n, x.isError, x.content[0].text)
    print("RESULT", "PASS" if not bad else f"{bad} FAILED")
asyncio.run(main())
