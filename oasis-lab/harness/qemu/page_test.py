# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""The table's page (page/) in a real browser, on a Mac: page_test.py [port]. First, on the VM, `python3 page_hold.py`, and a tunnel to its port."""
import sys, time
from playwright.sync_api import sync_playwright
PORT = sys.argv[1] if len(sys.argv) > 1 else "8270"; bad = 0
def ck(w, ok, i=""):
    global bad; bad += not ok; print("ok   " if ok else "FAIL ", w, i, flush=True)
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); c = b.new_context(ignore_https_errors=True, viewport={"width": 390, "height": 760}, has_touch=True); g = c.new_page(); errs = []; g.on("pageerror", lambda e: errs.append(str(e))); g.on("dialog", lambda d: d.accept())
    g.goto(f"https://127.0.0.1:{PORT}/"); said = lambda: (g.text_content(".said") or "") if g.locator(".said").count() else ""
    def until(f, s=10):
        t = time.time()
        while time.time() - t < s:
            if f(): return True
            time.sleep(.1)
        return False
    g.fill("#pw", "wrong-password"); g.press("#pw", "Enter"); ck("a wrong password is said", until(lambda: g.locator("[role=alert]").count()), g.locator("[role=alert]").first.text_content())
    g.fill("#pw", "harness-owner"); g.press("#pw", "Enter"); g.wait_for_selector("table-now", timeout=8000); ck("signed in, the sand shows", g.locator("canvas").first.is_visible()); ck("nothing is wider than the phone", g.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    g.click("nav button >> text=Drawings")
    with g.expect_file_chooser() as fc: g.click("text=Add")
    fc.value.set_files({"name": "page test.thr", "mimeType": "text/plain", "buffer": b"".join(b"%.3f %.4f\n" % (i / 10, abs(i % 80 - 40) / 40) for i in range(400))}); row = g.locator("[aria-label='Remove Page test']"); ck("a drawing can be added", until(lambda: row.count() == 1))
    g.click("nav >> text=Settings"); g.wait_for_selector("#setup", state="attached"); g.click("summary:has-text('Arm')"); 
    if not g.locator("#setup").evaluate("e => e.open"): g.click("#setup > summary")
    said2 = lambda: g.locator("arm-setup #top [role=status]").text_content() or ""; ck("the setup says what it needs", g.locator("arm-setup >> text=at least halfway out from the middle").count() == 1)
    g.click("#begin"); g.wait_for_selector("#question", timeout=9000); ck("first question", "nearest the ball" in g.text_content("#question")); ck("the keyboard goes to it", g.evaluate("(() => { let a = document.activeElement; while (a.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; return a.id; })()") == "question")
    g.click("[aria-label='Next light']"); g.wait_for_timeout(500); g.click("[data-is=yes]"); ck("then it moves, and says so", until(lambda: "eighth" in said2(), 6), said2()); ck("no button but Stop meanwhile", until(lambda: g.locator("arm-setup button").count() == 1 and g.is_disabled("#lock"), 5))
    ck("the next question comes by itself", until(lambda: g.locator("#question").count() and "stay with the ball" in g.text_content("#question"), 40)); ck("and is on the screen", g.evaluate("""(() => { const f = (n) => { for (const e of n.querySelectorAll('*')) { if (e.id === 'question') return e; const x = e.shadowRoot && f(e.shadowRoot); if (x) return x; } }; const r = f(document).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()"""))
    g.evaluate("""(() => { const f = (n, s) => { for (const e of n.querySelectorAll('*')) { if (e.matches(s)) return e; const x = e.shadowRoot && f(e.shadowRoot, s); if (x) return x; } };
      window.seen = []; const look = () => { const q = f(document, '#question'), stop = f(document, '#stop-setup'); if (stop) seen.push([q ? q.textContent : 'moving', Math.round(stop.getBoundingClientRect().y + scrollY)]); requestAnimationFrame(look); }; look(); })()""")
    g.wait_for_timeout(700); g.dblclick("[data-is=yes]"); ck("the answer brings the next question", until(lambda: "as far from the edge" in g.text_content("#question"), 6)); seen = g.evaluate("seen"); ck("without saying in between that the ball moves, and Stop stays in its place", all(q != "moving" for q, _ in seen) and max(y for _, y in seen) - min(y for _, y in seen) <= 2, {tuple(x) for x in seen})
    g.wait_for_timeout(700); ck("the second tap of a double one answers nothing", "as far from the edge" in g.text_content("#question"))
    g.click("#stop-setup"); ck("Stop ends it, and says so", until(lambda: "Stopped" in said2(), 6), said2()); ck("and it can start again", until(lambda: g.locator("#begin").count() and g.is_enabled("#begin"), 6))
    g.click("#lock"); ck("unlock is refused, and says why", until(lambda: "set up first" in said(), 4), said())
    g.click("summary:has-text('Version')"); g.set_input_files("#bin", {"name": "x.bin", "mimeType": "application/octet-stream", "buffer": b"no firmware" * 500}); g.click("text=Update the table"); ck("a wrong program file is refused, in the table's words", until(lambda: said() and "Working" not in said() and "Sending" not in said() and "pattern" not in said() and "pass" not in said(), 15), said())
    g.click("nav button >> text=Drawings"); g.click("[aria-label='Remove Page test']"); ck("and removed", until(lambda: row.count() == 0, 6), [e.text_content() for e in g.locator("[role=alert]").all()]); ck("no script errors", not errs, errs); b.close()
print("RESULT page", "PASS" if not bad else f"{bad} FAILED")
