# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""The official MCP client straight to the table, with nothing in between. Works with both generations of it:
uv run --no-project --with 'mcp==2.4.1' test_direct.py       or --with 'mcp>=1.10,<2'
OASIS_URL (the harness only), OASIS_KEY, and OASIS_CERT: the table's certificate as a PEM file."""
import asyncio, importlib.metadata, json, math, os, ssl
U = os.environ["OASIS_URL"]; assert "127.0.0.1" in U, "harness only"
H = {"Authorization": "Bearer " + os.environ["OASIS_KEY"]}; V = importlib.metadata.version("mcp"); bad = 0
C = ssl.create_default_context(cafile=os.environ["OASIS_CERT"]); C.check_hostname = False      # reached as 127.0.0.1; the certificate itself is checked
def check(n, ok, info=""):
    global bad; bad += not ok; print("ok   " if ok else "FAIL ", n, str(info)[:200], flush=True)
SPIRAL = "\n".join(["#@ thrl: 1", "#@ leds: 43", "#@ points: 201", "#@ light[2]{point,leds,color,level,fade}:", '#@   0,all,"#00ff40",40,0', '#@   20.5,0-10,"#ff0000",80,10'] + [f"{i/20*math.pi:.4f} {i/200:.4f}" for i in range(201)])
async def use(s):
    async def t(tool, **a):
        x = await s.call_tool(tool, a); return getattr(x, "is_error", getattr(x, "isError", None)), "".join(c.text for c in x.content)
    names = [x.name for x in (await s.list_tools()).tools]; check("tools", len(names) == 11, names)
    check("format guide", "# THRL 1" in (await t("pattern_format"))[1]); e = await t("save_pattern", name="direct.thrl", pattern=SPIRAL); check("save", not e[0], e[1])
    e = await t("save_pattern", name="x.thrl", pattern="hello"); check("a bad pattern comes back as something to fix", e[0], e[1])
    check("preview", len(json.loads((await t("preview_light", pattern=SPIRAL, point=40))[1])["leds"]) == 43); e = await t("draw", name="direct.thrl"); check("draw", not e[0], e[1])
    for _ in range(240):
        j = json.loads((await t("table_status"))[1])
        if j["state"] == "moving": break
        await asyncio.sleep(.3)
    check("it draws, with its own light", j["state"] == "moving" and j["led"]["mode"] == "pattern", j); check("stop", not (await t("control", action="stop"))[0]); await asyncio.sleep(1.5)
    check("delete", not (await t("delete_pattern", name="direct.thrl"))[0] and "direct" not in (await t("list_patterns"))[1])
async def main():
    if V.startswith("1."):
        import httpx
        from mcp import ClientSession
        from mcp.client.streamable_http import streamablehttp_client
        def make(headers=None, timeout=None, auth=None): return httpx.AsyncClient(headers=headers, timeout=timeout, auth=auth, verify=C)
        async with streamablehttp_client(U + "/mcp", headers=H, httpx_client_factory=make) as (r, w, _), ClientSession(r, w) as s:
            i = await s.initialize(); check("greeting", i.serverInfo.name == "sand-table", (V, i.protocolVersion)); await s.send_ping(); await use(s)
    else:
        import httpx2
        from mcp import Client
        from mcp.client.streamable_http import streamable_http_client
        async with httpx2.AsyncClient(headers=H, verify=C, timeout=20) as h, Client(streamable_http_client(U + "/mcp", http_client=h)) as s:
            check("connected without a greeting", s.protocol_version == "2026-07-28", (V, s.protocol_version, s.server_info)); await use(s)
    print("RESULT direct", V, "PASS" if not bad else f"{bad} FAILED")
asyncio.run(main())
