#!/usr/bin/env python3
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Whether the page says that a newer release is out. In front of a table whose password is harness-owner, with a made-up version and a made-up GitHub: nothing leaves this computer.
updates_page_test.py PORT [folder for pictures]"""
import json, re, sys, time
from playwright.sync_api import sync_playwright
U = f"https://localhost:{sys.argv[1]}"; TO = sys.argv[2] if len(sys.argv) > 2 else None; bad = 0
NEW = {"tag_name": "v1.1", "published_at": "2027-01-15T17:00:00Z", "draft": False, "prerelease": False, "assets": [{"name": "table-update.bin"}, {"name": "table-matter-update.bin"}]}; AT = "https://github.com/mattbaylor/oss-sand-table/releases"
def ck(what, ok, note=""):
    global bad; bad += not ok; print("ok   " if ok else "FAIL ", what, note if not ok else "", flush=True)
def until(f, s=10):
    t = time.time()
    while time.time() - t < s:
        if f(): return True
        time.sleep(.1)
    return False
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    def visit(status, github=NEW, scheme="light", sign_in=True):
        c = b.new_context(ignore_https_errors=True, viewport={"width": 390, "height": 760}, color_scheme=scheme); g = c.new_page(); g.errs = []; g.asked = []; g.on("pageerror", lambda e: g.errs.append(str(e)))
        def table(r):
            try: x = r.fetch(); r.fulfill(response=x, json={**x.json(), "locked": False, "state": "idle", "fault": "", **status})
            except Exception: pass
        def out(r):
            g.asked.append((r.request.url, r.request.headers)); r.fulfill(status=200 if github else 503, headers={"Access-Control-Allow-Origin": "*"}, content_type="application/json", body=json.dumps(github or {}))
        g.route("**/status", table); g.route(re.compile(r"^https://[^/]*github"), out)
        g.goto(U + "/"); g.fill("#pw", "harness-owner"); g.press("#pw", "Enter"); g.wait_for_selector("table-now"); return c, g
    def version(g): g.click("nav [aria-label=Settings]"); g.wait_for_selector("table-settings summary:has-text('WiFi')"); g.click("summary:has-text('Version')"); return g.locator("table-settings details:has(> summary h2:text-is('Version'))")
    news = lambda g: g.locator("#news")
    def shot(g, name):
        if TO: g.wait_for_timeout(300); g.screenshot(path=f"{TO}/updates-{name}.png")

    for scheme, build, name in (("light", "table", "table-update.bin"), ("dark", "matter", "table-matter-update.bin")):
        c, g = visit({"version": "1.0.2", "build": build}, scheme=scheme); ck(f"{build}: a newer release is said on top of the page", until(lambda: news(g).count() == 1) and "Version 1.1 is out" in news(g).inner_text() and "runs 1.0.2" in news(g).inner_text()); shot(g, f"notice-{scheme}")
        ck("   aloud too", "Version 1.1 is out" in " ".join(g.locator("[role=status]").all_text_contents())); ck("   nothing is wider than the phone", g.evaluate("document.documentElement.scrollWidth") <= 390)
        ck("   GitHub was asked once, without cookies or the table's address as referrer", len(g.asked) == 1 and not {"cookie", "referer"} & set(g.asked[0][1]), g.asked)
        g.click("nav a >> text=Drawings"); ck("   on the Drawings tab too", news(g).count() == 1); g.click("#news .main"); v = g.locator("table-settings details:has(> summary h2:text-is('Version'))")
        ck("   its button opens Settings, Version", until(lambda: v.count() == 1 and v.evaluate("e => e.open"))); ck("   where the notice isn't said twice", news(g).count() == 0); t = v.inner_text()
        ck("   with what is new, and the file for this table", v.locator(f"a[href='{AT}/tag/v1.1']").count() == 1 and v.locator("#install").inner_text() == "Install version 1.1" and v.locator(f"a[href='{AT}/download/v1.1/{name}']").count() == 1 and "2027" in t, t); ck("   no green check while something newer is out, and no red mark", v.get_attribute("class") in (None, ""), v.get_attribute("class"))
        shot(g, f"settings-{scheme}"); ck("   nothing is wider than the phone there", g.evaluate("document.documentElement.scrollWidth") <= 390); ck("   no script errors", not g.errs, g.errs); c.close()

    c, g = visit({"version": "1.0.2", "build": "table"}); news(g).wait_for(); g.click("text=Not now"); ck("Not now takes it away", until(lambda: news(g).count() == 0, 3)); ck("   and the keyboard isn't lost", g.evaluate("document.querySelector('sand-table').shadowRoot.activeElement?.localName") == "table-bar")
    g.reload(); g.wait_for_selector("table-now"); g.wait_for_timeout(4500); ck("   also after a reload, without asking GitHub again", news(g).count() == 0 and len(g.asked) == 1, len(g.asked)); v = version(g); ck("   Settings still says it", "1.1 is out" in v.inner_text())
    g.click("#daily"); g.evaluate("localStorage.setItem('new-versions', JSON.stringify({...JSON.parse(localStorage['new-versions']), asked: 1, answered: 1, later: ''}))"); g.reload(); g.wait_for_selector("table-settings"); g.wait_for_timeout(4500)
    ck("switched off, it neither asks nor says anything on top", len(g.asked) == 1 and not g.evaluate("JSON.parse(localStorage['new-versions']).on") and g.evaluate("JSON.parse(localStorage['new-versions']).off"), len(g.asked)); g.click("nav a >> text=Table"); g.wait_for_timeout(3500); ck("   on the Table tab too", news(g).count() == 0)
    v = version(g); g.click("#look"); ck("   but Look now looks", until(lambda: len(g.asked) == 2)); c.close()

    for name, lines, playing in (("refused", '{"got":300,"of":900}\n{"error":"it didn\'t arrive whole"}\n', ""), ("cut off", '{"got":300,"of":900}\n{"go', "draw.thr")):
        c, g = visit({"version": "1.0.2", "build": "table", "playing": playing}); sent = []; g.route(re.compile(r"/(update|stop)"), lambda r: (sent.append(r.request.method + " " + r.request.url.split("/", 3)[3]), r.fulfill(status=200, content_type="application/json", body="{}" if "stop" in r.request.url else lines)))
        v = version(g); g.click("#install")
        if playing: ck("Install asks before it stops a drawing", until(lambda: g.locator("are-you-sure dialog").count() == 1) and not sent, sent); g.click("are-you-sure #yes")
        ck(f"Install, {name}: the page says what is known", until(lambda: ("not on the table" if name == "refused" else "broke off") in (g.text_content("new-version h1") or "") if g.locator("new-version").count() else False) and all(w in g.inner_text("new-version section") for w in (("arrive whole", "still runs version 1.0.2") if name == "refused" else ("may still be installing",))), g.locator("new-version section").all_inner_texts())
        ck("   only that release was asked for, and only once", sent == ["POST stop"] * bool(playing) + ["POST update?version=1.1"], sent); shot(g, f"install-{name.replace(' ', '-')}"); c.close()

    c, g = visit({"version": "1.1", "build": "table"}); v = version(g); ck("nothing newer: a green check, and no Install", until(lambda: "nothing newer" in v.inner_text()) and not v.locator("#install").count() and v.get_attribute("class").strip() == "good", v.inner_text()); shot(g, "newest"); c.close()
    c, g = visit({"version": "1.1-daily.20270114", "build": "table"}); ck("a test build of 1.1 hears that 1.1 is out", until(lambda: news(g).count() == 1)); c.close()
    c, g = visit({"version": "66ba8e6", "build": "table"}); v = version(g); ck("a version without a number: no claim, only what the newest is", until(lambda: "no number to compare" in v.inner_text()) and news(g).count() == 0, v.inner_text()); c.close()
    c, g = visit({"version": "1.0.2", "build": "table"}, github=None); g.wait_for_timeout(4000); ck("GitHub out of reach: not a word about it", news(g).count() == 0 and not g.locator("[role=alert]").count()); v = version(g); g.click("#look"); ck("   unless somebody presses Look now", until(lambda: "GitHub" in (g.text_content(".said") or "") if g.locator(".said").count() else False)); shot(g, "unreachable"); c.close()
    c, g = visit({"version": "1.0.2", "build": "table", "locked": True}); g.wait_for_timeout(4000); ck("a locked arm comes first", g.locator("#locked").count() == 1 and news(g).count() == 0); c.close()
    c, g = visit({"version": "1.0.2"}); v = version(g); g.wait_for_timeout(3500); ck("the emulated table asks nobody", g.asked == [] and news(g).count() == 0 and "emulated table" in v.inner_text() and not v.locator("#look").count(), g.asked)
    ck("the page may reach that one address of GitHub and no other", g.evaluate("""Promise.all(['https://api.github.com/repos/mattbaylor/oss-sand-table/releases/latest', 'https://api.github.com/gists', 'https://github.com/'].map((u) => fetch(u, { mode: 'cors' }).then(() => 1, () => 0)))""") == [1, 0, 0] and len(g.asked) == 1, g.asked); c.close()
    b.close()
print("RESULT updates page", f"{bad} FAILED" if bad else "PASS"); sys.exit(bool(bad))
