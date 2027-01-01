#!/usr/bin/env python3
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""The marks in Settings, with made-up answers in front of a table whose password is harness-owner.  python3 settings_page_test.py PORT [folder for pictures]"""
import sys, time
from playwright.sync_api import sync_playwright
U = f"https://localhost:{sys.argv[1]}"; TO = sys.argv[2] if len(sys.argv) > 2 else None; bad = 0
HOOK = {"name": "home", "url": "http://ha.local/x", "seconds_ago": 9}; WIFI = {"joined": True, "ssid": "Home", "ip": "192.168.1.9", "trying": False, "failed": False, "setup": False}
def ck(what, ok, note=""):
    global bad; bad += not ok; print("ok   " if ok else "FAIL ", what, note if not ok else "")
CASES = {
    "all is well": (dict(WIFI), {"unlocked": True, "ready": True}, {"fault": ""}, ["friend"], [{**HOOK, "last": "delivered"}], ["WiFi good", "Arm good", "Keys for programs good", "Messages to other programs good", "Version good", "Sign-in good"]),
    "nothing set up": (dict(WIFI), {"unlocked": True, "ready": True}, {"fault": ""}, [], [], ["WiFi good", "Arm good", "Keys for programs ", "Messages to other programs ", "Version good", "Sign-in good"]),
    "trouble": ({**WIFI, "joined": False}, {"unlocked": False, "ready": False}, {"fault": ""}, ["friend"], [{**HOOK, "last": "answered 404"}], ["WiFi bad", "Arm bad", "Keys for programs good", "Messages to other programs bad", "Version good", "Sign-in good"]),
    "a fault": (dict(WIFI), {"unlocked": True, "ready": True}, {"fault": "the arm wasn't where it should be"}, [], [{**HOOK, "last": ""}], ["WiFi good", "Arm bad", "Keys for programs ", "Messages to other programs ", "Version good", "Sign-in good"])}
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    for scheme, (name, (wifi, bench, status, keys, hooks, want)) in zip(("light", "dark", "dark", "light"), CASES.items()):
        c = b.new_context(ignore_https_errors=True, viewport={"width": 390, "height": 760}, color_scheme=scheme); g = c.new_page(); errs = []; g.on("pageerror", lambda e: errs.append(str(e)))
        g.goto(U + "/"); g.fill("#pw", "harness-owner"); g.press("#pw", "Enter"); g.wait_for_selector("table-now")
        def over(path, more):
            def f(r):
                try: x = r.fetch(); r.fulfill(response=x, json={**x.json(), **more})
                except Exception: pass
            g.route("**" + path, f)
        over("/wifi", wifi); over("/bench", {"busy": False, "step": 0, "ask": "", **bench}); over("/status", {"locked": not bench["unlocked"], "state": "idle", "version": "1.1", **status}); over("/keys", {"keys": keys}); over("/hooks", {"hooks": hooks})
        g.click("nav [aria-label=Settings]"); g.wait_for_selector("table-settings summary:has-text('WiFi')"); g.wait_for_timeout(500)
        got = [f"{d.locator('h2').first.inner_text()} {(d.get_attribute('class') or '').strip()}" for d in g.locator("table-settings details:has(> summary h2)").all()]; got = [x for x in got if not x.startswith("Smart home")]
        ck(f"{name}: the marks", got == want, got); ck("   in words too, for those who can't see them", all((("all good" if "good" in w else "needs attention") in g.locator(f"table-settings summary:has-text('{w.rsplit(' ', 1)[0]}')").first.text_content()) for w in want if not w.endswith(" "))); ck("   nothing is wider than the phone", g.evaluate("document.documentElement.scrollWidth") <= 390); ck("   no script errors", not errs, errs)
        if TO: g.screenshot(path=f"{TO}/settings-{name.replace(' ', '-')}.png", full_page=True)
        g.unroute_all(behavior="ignoreErrors"); c.close()
    c = b.new_context(ignore_https_errors=True); g = c.new_page(); g.goto(U); g.fill("#pw", "harness-owner"); g.press("#pw", "Enter"); g.wait_for_selector("table-now"); g.click("nav [aria-label=Settings]"); g.click("summary:has-text('Version')")
    with c.expect_page() as tab: g.click("text=The table's log")
    tab.value.wait_for_load_state(); got = tab.value.locator("body").inner_text(); ck("the log opens in a tab of its own, as text", tab.value.url.endswith("/log") and tab.value.evaluate("document.contentType") == "text/plain" and len(got) > 500 and g.locator("table-settings").count() == 1, got[:60]); c.close()
    b.close()
print("RESULT settings page", f"{bad} FAILED" if bad else "PASS"); sys.exit(bool(bad))
