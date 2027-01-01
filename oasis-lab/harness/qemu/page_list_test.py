# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Playlists on the table's page, in a real browser, on a Mac: page_list_test.py [port] [folder for pictures]. First `python3 page_hold.py ready.bin 300 8271` on the VM, and a tunnel."""
import sys, time
from playwright.sync_api import sync_playwright
PORT = (sys.argv + ["8271"])[1]; TO = sys.argv[2] if len(sys.argv) > 2 else "."; bad = 0
def ck(w, ok, i=""):
    global bad; bad += not ok; print("ok   " if ok else "FAIL ", w, i, flush=True)
def until(f, s=10):
    t = time.time()
    while time.time() - t < s:
        if f(): return True
        time.sleep(.1)
    return False
import math
DEEP = """e => { const t = (n) => [...n.childNodes].map((c) => c.nodeType === 3 ? c.data : c.nodeType !== 1 || c.tagName === 'STYLE' ? '' : (c.shadowRoot ? t(c.shadowRoot) : '') + t(c)).join(' '); return (e.shadowRoot ? t(e.shadowRoot) : '') .replace(/\\s+/g, ' '); }"""
text = lambda l: l.evaluate(DEEP)
line = lambda n, f: "".join(f"{i * .05:.2f} {f(i / n):.3f}\n" for i in range(n)).encode()
FILES = [("comet-wipe.thr", line(500, lambda u: 1 - u)), ("two-suns.thr", line(500, lambda u: abs(math.sin(9 * u)))), ("half-turn.thr", line(300, lambda u: .5 + .3 * math.sin(30 * u)))]
def yes(): w = g.locator("are-you-sure dialog").inner_text(); g.click("are-you-sure #yes"); return w        # the page's own question
def add(name): i = P.locator("#add input"); i.fill(name); i.press("Enter"); i.press("Escape")
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); c = b.new_context(ignore_https_errors=True, viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True); g = c.new_page(); errs = []; g.on("pageerror", lambda e: errs.append(str(e))); asked = []; g.on("dialog", lambda d: (asked.append(d.message), d.accept()))
    g.goto(f"https://127.0.0.1:{PORT}/"); g.fill("#pw", "harness-owner"); g.press("#pw", "Enter"); g.wait_for_selector("table-now", timeout=8000)
    g.click("nav button >> text=Drawings")
    for n, d in FILES:
        with g.expect_file_chooser() as fc: g.click("text=Add")
        fc.value.set_files({"name": n, "mimeType": "text/plain", "buffer": d}); ck("added " + n, until(lambda: g.locator(f"[aria-label='Remove {n[0].upper() + n[1:-4].replace('-', ' ')}']").count(), 8))
    g.click("nav button >> text=Table"); P = g.locator("table-playlists"); P.scroll_into_view_if_needed(); g.click("[aria-label='New playlist']"); g.fill("#name", "Sunday evening"); ck("the wipe is suggested", P.locator("#wipe input").input_value() == "Comet wipe", P.locator("#wipe input").input_value())
    P.locator("button.main").click(); ck("an empty one is refused", until(lambda: "Add a drawing first" in text(P), 3))
    add("half turn"); add("two suns"); ck("two in the list", until(lambda: P.locator("ol li").count() == 2, 3)); g.click("[aria-label='Move Two suns up']"); ck("moved", until(lambda: "Two suns" in P.locator("ol li").first.inner_text(), 3))
    P.locator("#wait").fill("1"); P.get_by_text("Start again after the last one").click(); ck("nothing is wider than the phone", g.evaluate("document.documentElement.scrollWidth") <= 390); P.screenshot(path=TO + "/list-edit.png"); P.locator("button.main").click(); ck("saved", until(lambda: "2 drawings, repeats, 1 min between" in text(P), 5), text(P)[:90].replace("\n", " | "))
    g.click("[aria-label='Change Sunday evening']"); ck("opens again as it was", P.locator("#wipe input").input_value() == "Comet wipe" and "Two suns" in P.locator("ol li").first.inner_text() and P.locator("#wait").input_value() == "1"); P.get_by_text("Cancel").click()
    g.click("[aria-label='Play Sunday evening']"); N = g.locator("table-now"); ck("plays, and says so", until(lambda: "Sunday evening, 1 of 2" in text(N) and "omet wipe" in text(N), 20), text(N)[:160].replace("\n", " | ")); time.sleep(9)
    g.evaluate("scrollTo(0, 0)"); g.screenshot(path=TO + "/list-phone.png"); g.set_viewport_size({"width": 1180, "height": 860}); time.sleep(1); g.screenshot(path=TO + "/list-wide.png"); g.set_viewport_size({"width": 390, "height": 844})
    x = N.locator("button", has_text="Skip the wipe"); ck("a Skip button", x.count() == 1, [q.inner_text() for q in N.locator("button").all()]); 
    if x.count(): x.click(); ck("Skip goes on to the drawing", until(lambda: "Two suns" in text(N) and "Skip the wipe" not in text(N), 15), text(N)[:120].replace("\n", " | "))
    g.click("[aria-label='Change Sunday evening']"); g.fill("#name", "Monday"); P.locator("button.main").click(); ck("renamed while it plays: it plays on", until(lambda: "Monday, 2 of 2" in text(N) or "Monday, 1 of 2" in text(N), 8), text(N)[:120])
    g.click("[aria-label='Change Monday']"); P.get_by_text("Remove", exact=True).click(); says = yes(); ck("removing it asks, then stops the table", until(lambda: "Run several drawings" in text(P) and "Monday, " not in text(N) and "Ready to draw" in text(N), 8) and "playing now" in says, (says, text(N)[:80]))
    g.click("[aria-label='New playlist']"); g.fill("#name", "Sunday evening"); add("half turn"); P.locator("button.main").click(); g.click("[aria-label='Play Sunday evening']"); until(lambda: "Sunday evening, 1 of 1" in text(N), 15)
    N.locator("button", has_text="Stop").click(); ck("Stop ends the list", until(lambda: "Sunday evening, " not in text(N), 10), text(N)[:100].replace("\n", " | "))
    g.click("[aria-label='Change Sunday evening']"); P.get_by_text("Remove", exact=True).click(); yes(); ck("removed", until(lambda: "Run several drawings" in text(P), 6)); ck("no script errors", not errs, errs); ck("never the browser's own box", not asked, asked); b.close()
print("RESULT playlists on the page", "PASS" if not bad else f"{bad} FAILED")
