# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""The table's page (page/) in a real browser, on a Mac: page_test.py [port] [update file with another version]. First, on the VM, `python3 page_hold.py`, and a tunnel to its port."""
import sys, time
from playwright.sync_api import sync_playwright
PORT = sys.argv[1] if len(sys.argv) > 1 else "8270"; bad = 0
def ck(w, ok, i=""):
    global bad; bad += not ok; print("ok   " if ok else "FAIL ", w, i, flush=True)
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); c = b.new_context(ignore_https_errors=True, viewport={"width": 390, "height": 760}, has_touch=True); g = c.new_page(); errs = []; g.on("pageerror", lambda e: errs.append(str(e))); boxes = []; g.on("dialog", lambda d: (boxes.append(d.message), d.accept()))
    g.goto(f"https://127.0.0.1:{PORT}/"); said = lambda: (g.text_content(".said") or "") if g.locator(".said").count() else ""
    def until(f, s=10):
        t = time.time()
        while time.time() - t < s:
            if f(): return True
            time.sleep(.1)
        return False
    g.fill("#pw", "wrong-password"); g.press("#pw", "Enter"); ck("a wrong password is said", until(lambda: g.locator("[role=alert]").count()), g.locator("[role=alert]").first.text_content())
    g.fill("#pw", "harness-owner"); g.press("#pw", "Enter"); g.wait_for_selector("table-now", timeout=8000); ck("signed in, the sand shows", g.locator("canvas").first.is_visible()); ck("nothing is wider than the phone", g.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    ck("the page says that the arm is locked, and offers nothing that needs it", until(lambda: g.locator("#locked").count() == 1 and "Can't draw yet" in g.text_content("table-now h1")) and not g.locator("text=Choose a drawing").count() and not g.locator("text=Find the center").count(), g.text_content("table-now h1"))
    g.click("nav a >> text=Drawings"); ck("on the Drawings tab too", g.locator("#locked").count() == 1)
    with g.expect_file_chooser() as fc: g.click("text=Add")
    fc.value.set_files({"name": "page test.thr", "mimeType": "text/plain", "buffer": b"".join(b"%.3f %.4f\n" % (i / 10, abs(i % 80 - 40) / 40) for i in range(400))}); row = g.locator("[aria-label='Remove Page test']"); ck("a drawing can be added", until(lambda: row.count() == 1))
    g.click("#locked button"); ck("its button leads to the setup", until(lambda: g.locator("#setup").count() and g.locator("#setup").evaluate("e => e.open") and g.is_visible("arm-setup")))
    said2 = lambda: g.locator("arm-setup #top [role=status]").text_content() or ""; ck("the setup says what it needs", g.locator("arm-setup >> text=at least halfway out from the middle").count() == 1)
    g.check("#halfway"); g.click("#begin"); g.wait_for_selector("#question", timeout=9000); ck("first question", "nearest the ball" in g.text_content("#question")); ck("the keyboard goes to it", g.evaluate("(() => { let a = document.activeElement; while (a.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; return a.id; })()") == "question")
    g.click("[aria-label='Next light']"); g.wait_for_timeout(500); g.click("[data-is=yes]"); ck("then it moves, and says so", until(lambda: "eighth" in said2(), 6), said2()); ck("no button meanwhile", until(lambda: g.locator("arm-setup button").count() == 0 and g.is_disabled("#lock"), 5))
    ck("the next question comes by itself", until(lambda: g.locator("#question").count() and "stay with the ball" in g.text_content("#question"), 40)); ck("and is on the screen", g.evaluate("""(() => { const f = (n) => { for (const e of n.querySelectorAll('*')) { if (e.id === 'question') return e; const x = e.shadowRoot && f(e.shadowRoot); if (x) return x; } }; const r = f(document).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()"""))
    g.evaluate("""(() => { const f = (n, s) => { for (const e of n.querySelectorAll('*')) { if (e.matches(s)) return e; const x = e.shadowRoot && f(e.shadowRoot, s); if (x) return x; } };
      window.seen = []; const look = () => { const q = f(document, '#question'), stop = f(document, '#stop-setup'); if (stop) seen.push([q ? q.textContent : 'moving', Math.round(stop.getBoundingClientRect().y), Math.round((f(document, '.answers')?.getBoundingClientRect().y ?? 999) - stop.getBoundingClientRect().bottom)]); requestAnimationFrame(look); }; look(); })()""")
    g.wait_for_timeout(700); g.dblclick("[data-is=yes]"); ck("the answer brings the next question", until(lambda: "as far from the edge" in g.text_content("#question"), 6)); seen = g.evaluate("seen"); ck("without saying in between that the ball moves, and Stop stays in its place, far from the answers", all(q != "moving" for q, _, _ in seen) and len({y for _, y, _ in seen}) == 1 and min(d for _, _, d in seen) > 90, {tuple(x) for x in seen})
    g.wait_for_timeout(700); ck("the second tap of a double one answers nothing", "as far from the edge" in g.text_content("#question"))
    at = lambda: g.evaluate("(() => { const r = document.querySelector('sand-table').shadowRoot.querySelector('stop-bar').shadowRoot.querySelector('#stop-setup').getBoundingClientRect(); return [r.x, r.y]; })()"); was = at(); g.mouse.wheel(0, 300); g.wait_for_timeout(300); low = at(); g.mouse.wheel(0, -3000); g.wait_for_timeout(300); ck("scrolling doesn't move Stop", was == low == at(), [was, low, at()])
    g.click("nav a >> text=Drawings"); g.wait_for_timeout(3500); ck("Stop is on the other tabs too, in the same place", at() == was, at()); g.click("nav [aria-label=Settings]"); g.wait_for_selector("#question")
    g.click("#stop-setup"); ck("Stop ends it, and says so", until(lambda: "Stopped" in said2(), 6), said2()); ck("and it can start again", until(lambda: g.locator("#begin").count() and g.locator("#halfway").count(), 6))
    g.click("#lock"); ck("unlock is refused, and says why", until(lambda: "set up first" in said(), 4), said())
    g.click("summary:has-text('Version')"); g.set_input_files("#bin", {"name": "x.bin", "mimeType": "application/octet-stream", "buffer": b"no firmware" * 500}); g.click("text=Update the table"); head = lambda: g.text_content("new-version h1") or ""
    ck("a wrong program file is refused, in the table's words", until(lambda: "not on the table" in head(), 15) and "program for this table" in g.text_content("new-version section"), head()); g.click("text=Back to Settings")
    g.click("nav a >> text=Drawings"); g.click("[aria-label='Remove Page test']"); Q = g.locator("are-you-sure dialog")
    ck("removing asks first, in the page's own words", until(lambda: "Remove Page test?" in Q.inner_text(), 3), Q.inner_text()[:90].replace("\n", " | ")); ck("the keyboard is on the button that changes nothing", g.evaluate("document.querySelector('are-you-sure').shadowRoot.activeElement?.id") == "no")
    g.keyboard.press("Enter"); ck("Keep it keeps it", until(lambda: Q.count() == 0, 3) and row.count() == 1); g.click("[aria-label='Remove Page test']"); g.keyboard.press("Escape"); ck("Escape too", until(lambda: Q.count() == 0, 3) and row.count() == 1)
    ck("and the keyboard is back where it was", g.evaluate("(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; return e?.ariaLabel; })()") == "Remove Page test")
    g.click("[aria-label='Remove Page test']"); g.click("are-you-sure #yes"); ck("and removed", until(lambda: row.count() == 0, 6), [e.text_content() for e in g.locator("[role=alert]").all()]); 
    if len(sys.argv) > 2:
        want = open(sys.argv[2], "rb").read(80)[48:].split(b"\0")[0].decode(); g.click("nav [aria-label=Settings]"); g.click("summary:has-text('Version')"); g.set_input_files("#bin", sys.argv[2]); g.click("text=Update the table")
        ck("an update has the page to itself, and names the version", until(lambda: want in head()) and g.locator("nav").count() == 0 and g.locator("table-settings").count() == 0, head()); ck("it is sent, and the table restarts", until(lambda: "Restarting" in (g.text_content("new-version li.now") or ""), 90))
        ck("back, it asks to sign in", until(lambda: g.locator("#pw").count(), 60)); g.fill("#pw", "harness-owner"); g.press("#pw", "Enter"); ck("it tries the new one out", until(lambda: "more seconds" in (g.text_content("new-version li.now") or ""), 20)); ck("and says what the table runs now", until(lambda: "now runs version " + want in head(), 60), head())
        g.click("text=Open the table's page"); ck("then the page is back", until(lambda: g.locator("table-now").count(), 15))
    ck("no script errors", not errs, errs); ck("never the browser's own box", not boxes, boxes); b.close()
print("RESULT page", "PASS" if not bad else f"{bad} FAILED")
