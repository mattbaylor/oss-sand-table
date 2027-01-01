#!/usr/bin/env python3
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""The bar that the table's page and its editor share, on a table whose password is harness-owner.  python3 editor_page_test.py PORT"""
import sys, time
from playwright.sync_api import sync_playwright
U = f"https://localhost:{sys.argv[1]}"; bad = 0
def ck(what, ok, note=""):
    global bad; bad += not ok; print("ok   " if ok else "FAIL ", what, note if not ok else "")
def until(f, s=10):
    end = time.time() + s
    while time.time() < end:
        try:
            if f(): return True
        except Exception: pass
        time.sleep(.1)
    return False
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); c = b.new_context(ignore_https_errors=True, viewport={"width": 390, "height": 760}, has_touch=True); g = c.new_page(); errs = []; boxes = []; g.on("pageerror", lambda e: errs.append(str(e))); g.on("dialog", lambda d: (boxes.append(d.message), d.accept()))
    here = lambda: g.locator("table-bar [aria-current=page]").get_attribute("href"); tabs = lambda: [(a.get_attribute("href"), round(a.bounding_box()["x"]), round(a.bounding_box()["y"])) for a in g.locator("table-bar a").all()]
    g.goto(U + "/#drawings"); ck("no tabs before signing in", until(lambda: g.locator("#pw").count() == 1) and not g.locator("table-bar a").count()); g.fill("#pw", "harness-owner"); g.press("#pw", "Enter")
    ck("the address says which tab", until(lambda: here() == "/#drawings") and g.locator("table-drawings").count() == 1)
    g.evaluate("fetch('/files/editor-test.thr', { method: 'PUT', body: '0 0\\n3 1\\n9 0\\n' }).then((r) => r.status)"); g.reload(); until(lambda: g.locator("table-drawings").count() == 1)       # a drawing of its own
    was = tabs(); ck("four tabs, Settings last and furthest right", [t[0] for t in was] == ["/", "/#drawings", "/editor", "/#settings"] and was[3][1] == max(t[1] for t in was), was)
    ck("Settings has a name for those who can't see the gear", g.locator("table-bar a").nth(3).get_attribute("aria-label") == "Settings"); ck("every tab is big enough to touch", all(a.bounding_box()["height"] >= 42 and a.bounding_box()["width"] >= 44 for a in g.locator("table-bar a").all()))
    g.click("nav [aria-label=Settings]"); ck("Settings", until(lambda: g.locator("table-settings").count() == 1) and here() == "/#settings" and g.url.endswith("/#settings")); g.reload(); ck("a reload stays there", until(lambda: g.locator("table-settings").count() == 1))
    g.click("nav a >> text=Editor"); ck("the editor has the same bar, in the same place", until(lambda: here() == "/editor" and tabs() == was), tabs()); ck("nothing is wider than the phone", g.evaluate("document.documentElement.scrollWidth") <= 390)
    sw = g.locator(".switch button"); ck("one toggle, and it isn't a tab", sw.all_inner_texts() == ["Editor", "Live table"] and not g.locator("text=Open this file").count(), sw.all_inner_texts()); sw.nth(1).click(); ck("the table itself", until(lambda: g.locator("live-view").is_visible()) and not g.locator("thrl-app").is_visible() and sw.nth(1).get_attribute("aria-pressed") == "true"); sw.nth(0).click(); ck("and back", g.locator("thrl-app").is_visible())
    g.locator("thrl-app >> text=Petals").click(); ck("the drawing's name is beside the toggle", until(lambda: "petals" in g.locator(".what h1").inner_text().lower()), g.locator(".what h1").inner_text()); ck("with Undo, Redo and Open another", g.locator(".do button").all_inner_texts() == ["Undo", "Redo", "Open another"])
    g.click("nav a >> text=Drawings"); ck("nothing was changed, so leaving asks nothing", until(lambda: g.locator("table-drawings").count() == 1))
    g.goto(U + "/editor"); g.locator("thrl-app >> text=Petals").click(); g.wait_for_selector(".do button"); g.evaluate("Object.defineProperty(document.querySelector('thrl-live').shadowRoot.querySelector('thrl-app'), 'unsaved', { get() { return this.doc !== this.saved || !this.left; }, configurable: true })")
    Q = g.locator("are-you-sure dialog"); g.click("nav a >> text=Drawings"); ck("light that isn't saved: it asks first", until(lambda: "Leave the editor?" in Q.inner_text(), 3)); g.click("are-you-sure #no"); ck("Stay here stays", "/editor" in g.url and g.locator("thrl-app").is_visible())
    g.click("nav a >> text=Drawings"); g.evaluate("document.querySelector('thrl-live').shadowRoot.querySelector('thrl-app').left = true"); g.click("are-you-sure #yes"); ck("Leave leaves, to the tab that was pressed", until(lambda: g.locator("table-drawings").count() == 1), g.url)
    g.goto(U + "/editor#editor-test.thr"); ck("a drawing from the table opens by its address", until(lambda: "editor-test" in g.locator(".what h1").inner_text()), g.locator(".what h1").inner_text())
    g.click("nav a >> text=Drawings"); g.click("text=Open the editor"); ck("Make your own leads to the editor, with nothing open", until(lambda: g.locator("thrl-app >> text=Choose a file").count() == 1), g.url); g.click("nav a >> text=Drawings")
    g.click("[aria-label='Edit Editor test']"); ck("Edit on a card opens that drawing", until(lambda: g.locator(".what h1").inner_text() == "editor-test" and g.locator(".do button").count() == 3), g.url); g.go_back(); ck("and Back is the Drawings page again", until(lambda: g.locator("table-drawings").count() == 1), g.url)
    g.evaluate("fetch('/files/editor-test.thr', { method: 'DELETE' }).then((r) => r.status)")
    c.clear_cookies(); g.goto(U + "/editor#editor-test.thr"); g.reload(); ck("signed out: to the sign-in", until(lambda: g.locator("#pw").count() == 1), g.url)
    ck("no script errors", not errs, errs); ck("never the browser's own box", not boxes, boxes); b.close()
print("RESULT editor page", f"{bad} FAILED" if bad else "PASS"); sys.exit(bool(bad))
