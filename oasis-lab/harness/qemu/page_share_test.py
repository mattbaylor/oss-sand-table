# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Sharing a drawing from the table's page, and the tags it offers, in a real browser, on a Mac: page_share_test.py [port] [folder for pictures].
First `python3 page_hold.py locked.bin 300 8272` on the VM, and a tunnel. thrl.ing is played by this program, and nothing is sent to GitHub."""
import json, math, sys, time
from playwright.sync_api import sync_playwright
PORT = (sys.argv + ["8272"])[1]; TO = sys.argv[2] if len(sys.argv) > 2 else "."; bad = 0
def ck(w, ok, i=""):
    global bad; bad += not ok; print("ok   " if ok else "FAIL ", w, i, flush=True)
def until(f, s=10):
    t = time.time()
    while time.time() - t < s:
        if f(): return True
        time.sleep(.1)
    return False
THR = "".join(f"{i * .05:.2f} {.5 + .4 * math.sin(i / 20):.3f}\n" for i in range(300)).encode()
LIST = json.dumps([{"tags": ["spiral", "wipe"]}, {"tags": ["spiral", "calm"]}, {"tags": ["spiral", "flower"]}])
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); c = b.new_context(ignore_https_errors=True, viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, accept_downloads=True)
    asked = []; up = [True]
    c.route("https://thrl.ing/**", lambda r: (asked.append(r.request.url), r.fulfill(status=200, headers={"access-control-allow-origin": "*"}, content_type="application/json", body=LIST) if up[0] else r.abort()))
    c.route("https://github.com/**", lambda r: r.fulfill(status=200, content_type="text/html", body="GitHub"))
    g = c.new_page(); g.set_default_timeout(12000); errs = []; g.on("pageerror", lambda e: errs.append(str(e))); g.on("console", lambda m: errs.append(m.text) if "Content Security Policy" in m.text else None)
    def enter(): g.goto(f"https://127.0.0.1:{PORT}/"); g.wait_for_selector("#pw, table-now", timeout=15000); (g.locator("#pw").count() and (g.fill("#pw", "harness-owner"), g.press("#pw", "Enter"))); g.wait_for_selector("table-now", timeout=15000); g.click("nav button >> text=Drawings")
    enter()
    with g.expect_file_chooser() as fc: g.click("text=Add drawings")
    fc.value.set_files({"name": "night-tide.thr", "mimeType": "text/plain", "buffer": THR}); ck("a drawing on the table", until(lambda: g.locator("[data-of='night-tide.thr']").count(), 20))
    ck("nothing is asked of thrl.ing before Share", not asked, asked)
    def share(): g.locator("[data-of='night-tide.thr'] button.look").click(); g.locator("#about button", has_text="Share").click(); g.wait_for_selector("share-form tag-field", timeout=20000)
    share(); F = g.locator("tag-field"); I = F.locator("input"); val = lambda: F.evaluate("e => e.value")
    ck("the table lets its page read the tags", until(lambda: F.locator(".often .tag").count() == 4, 8) and F.locator(".often .tag").first.inner_text().startswith("spiral"), (asked, errs))
    F.scroll_into_view_if_needed(); I.click(); I.press_sequentially("spirals"); ck("the tag in use comes before the new one", F.locator("li").first.inner_text().startswith("spiral\n") and F.locator("li").count() == 2, F.locator("li").all_inner_texts())
    ck("nothing is wider than the phone", g.evaluate("document.documentElement.scrollWidth") <= 390); g.screenshot(path=TO + "/share-tags.png"); I.press("Enter"); I.press_sequentially("snow"); ck("one taken", val() == "spiral", val())
    g.fill("#by", "Ann"); ck("a new one too", val() == "spiral, snow", val()); g.locator("input[name=license]").first.check(); g.locator("input[name=mine]").check(); g.screenshot(path=TO + "/share-form.png")
    with g.expect_download() as d: g.locator("share-form button.main").click()
    t = open(d.value.path()).read(); ck("they are in the file", "#@ tags: spiral, snow\n" in t, t[:160].replace("\n", " | "))
    up[0] = False; enter(); share(); ck("without thrl.ing it offers the last list", until(lambda: F.locator(".often .tag").count() == 4, 5)); g.evaluate("localStorage.removeItem('thrl-tags')"); enter(); share(); I.press_sequentially("calm,"); ck("and without a list any word goes", val() == "calm" and not F.locator(".often").count(), val())
    ck("no script errors, and nothing the page may not do", not errs, errs); b.close()
print("RESULT sharing on the page", "PASS" if not bad else f"{bad} FAILED")
