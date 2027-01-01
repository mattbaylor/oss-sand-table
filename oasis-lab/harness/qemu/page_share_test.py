# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Sharing a drawing from the table's page, in a real browser, on a Mac: page_share_test.py [port] [folder for pictures] [chrome|webkit].
First `python3 page_hold.py locked.bin 300 8272` on the VM, and a tunnel. Without a table: `page` in place of the port, for the form alone, out of page/dist.
thrl.ing is the real service from site/share with a stand-in for GitHub behind it (`npm run share` in site/ first), so nothing is sent anywhere."""
import functools, http.server, json, math, pathlib, subprocess, sys, threading, time, urllib.request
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
ROOT = pathlib.Path(__file__).resolve().parents[3]; WHO = sys.argv[3] if len(sys.argv) > 3 else "chrome"; AT = 18690 + (WHO == "webkit") * 2
stand = subprocess.Popen(["node", ROOT / "site/share/try.mjs", str(AT)], stdout=subprocess.PIPE, text=True); stand.stdout.readline()
def hub(p="pulls"): return json.load(urllib.request.urlopen(f"http://127.0.0.1:{AT + 1}/{p}"))
LIST = json.dumps([{"tags": ["spiral", "wipe"]}, {"tags": ["spiral", "calm"]}, {"tags": ["spiral", "flower"]}])
THR = "".join(f"{i * .05:.2f} {.5 + .4 * math.sin(i / 20):.3f}\n" for i in range(300))
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
if PORT == "page": web = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT / "oasis-lab/page/dist")); threading.Thread(target=web.serve_forever, daemon=True).start()
try:
  with sync_playwright() as p:
    b = p.webkit.launch() if WHO == "webkit" else p.chromium.launch(channel="chrome"); c = b.new_context(ignore_https_errors=True, viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, accept_downloads=True)
    asked = []; up = [True]
    def thrl(r):
        asked.append(r.request.method + " " + r.request.url)
        if not up[0]: r.abort()
        elif "/share" in r.request.url: r.fulfill(response=r.fetch(url=r.request.url.replace("https://thrl.ing", f"http://127.0.0.1:{AT}")))
        else: r.fulfill(status=200, headers={"access-control-allow-origin": "*"}, content_type="application/json", body=LIST)
    c.route("https://thrl.ing/**", thrl); c.route("https://github.com/**", lambda r: r.fulfill(status=200, content_type="text/html", body="GitHub"))
    g = c.new_page(); g.set_default_timeout(15000); errs = []; g.on("pageerror", lambda e: errs.append(str(e))); g.on("console", lambda m: errs.append(m.text) if "Content Security Policy" in m.text or "Content-Security-Policy" in m.text else None)
    def enter():
        if PORT == "page": g.goto(f"http://127.0.0.1:{web.server_port}/"); return
        g.goto(f"https://127.0.0.1:{PORT}/"); g.wait_for_selector("#pw, table-now")
        if g.locator("#pw").count(): g.fill("#pw", "harness-owner"); g.press("#pw", "Enter")
        g.wait_for_selector("table-now"); g.click("nav button >> text=Drawings")
    def share():
        if PORT == "page": g.evaluate("t => { const f = document.createElement('share-form'); f.file = 'night-tide.thr'; f.text = t; f.addEventListener('cancel', () => f.remove()); document.body.replaceChildren(f); }", THR)
        else: g.locator("[data-of='night-tide.thr'] button.look").click(); g.locator("#about button", has_text="Share").click()
        g.wait_for_selector("share-form tag-field", timeout=60000)
    enter()
    if PORT != "page":
        with g.expect_file_chooser() as fc: g.click("text=Add drawings")
        fc.value.set_files({"name": "night-tide.thr", "mimeType": "text/plain", "buffer": THR.encode()}); ck("a drawing on the table", until(lambda: g.locator("[data-of='night-tide.thr']").count(), 60))
    ck("nothing is asked of thrl.ing before Share", not asked, asked)
    share(); S = g.locator("share-form"); F = g.locator("tag-field"); I = F.locator("input"); val = lambda: F.evaluate("e => e.value"); head = lambda: S.locator("#next").inner_text() if S.locator("#next").count() else ""
    ck("the page may read the tags", until(lambda: F.locator(".often .tag").count() == 4, 8) and F.locator(".often .tag").first.inner_text().startswith("spiral"), (asked, errs))
    F.scroll_into_view_if_needed(); I.click(); I.press_sequentially("spirals"); ck("the tag in use comes before the new one", F.locator("li").first.inner_text().startswith("spiral\n") and F.locator("li").count() == 2, F.locator("li").all_inner_texts())
    ck("nothing is wider than the phone", g.evaluate("document.documentElement.scrollWidth") <= 390); g.screenshot(path=f"{TO}/share-tags-{WHO}.png"); I.press("Enter"); I.press_sequentially("snow"); ck("one taken", val() == "spiral", val())
    button = lambda t: S.locator("button, a.button").filter(has_text=t)
    button("Share with GitHub").click(); ck("what is missing is said, and nothing is sent", "Say who made it" in S.locator("#problems").inner_text() and val() == "spiral, snow" and not [a for a in asked if "/share" in a], val())
    g.fill("#by", "Ann"); S.locator("input[name=license]").first.check(); S.locator("input[name=mine]").check(); button("Share without").scroll_into_view_if_needed(); g.screenshot(path=f"{TO}/share-ways-{WHO}.png")
    button("Share without an account").click(); ck("without an account it goes in at one press", until(lambda: head().endswith("Sent, waiting for approval")), head()); g.screenshot(path=f"{TO}/share-sent-{WHO}.png")
    h = hub(); ck("one pull request, marked", [x["title"] for x in h["pulls"]] == ["Night tide, by Ann (no account)"], h["pulls"]); ck("with the tags and the line", "#@ tags: spiral, snow\n" in h["commits"][0]["text"] and h["commits"][0]["path"] == "drawings/night-tide.thrl", h["commits"][0]["text"][:120])
    button("Close").click(); ck("Close closes", until(lambda: not S.count(), 5))
    def fill(title): share(); g.fill("#title", title); g.fill("#by", "Ann"); I.click(); I.press_sequentially("calm,"); S.locator("input[name=license]").first.check(); S.locator("input[name=mine]").check()
    fill("Day tide"); button("Share with GitHub").click(); S.locator(".code").wait_for(); ck("the code", S.locator(".code").inner_text() == "WDJB-MJHT"); g.screenshot(path=f"{TO}/share-code-{WHO}.png")
    L = button("open GitHub"); ck("the button is a link to GitHub's own page", L.get_attribute("href") == "https://github.com/login/device" and L.get_attribute("target") == "_blank")
    if WHO != "webkit":      # Playwright's WebKit never tells of a tab that a noopener link opens
        with c.expect_page() as tab: L.click()
        ck("it opens", tab.value.url == "https://github.com/login/device", tab.value.url); tab.value.close()
    ck("it waits", "Sign in" in head()); button("Back").click(); ck("Back finds the words as they were", g.input_value("#title") == "Day tide" and val() == "calm")
    button("Share with GitHub").click(); S.locator(".code").wait_for(); hub("approve"); ck("after the code it goes in by itself", until(lambda: head().endswith("Sent, waiting for approval"), 15), head())
    h = hub(); ck("in the person's name", len(h["pulls"]) == 2 and h["pulls"][1]["title"] == "Day tide, by Ann" and h["commits"][1]["author"]["name"] == "ann-draws", h["pulls"][1:]); button("Close").click(); until(lambda: not S.count(), 5)
    enter(); fill("Third tide"); ck("signed in from now on", button("Share as ann-draws").count() == 1); button("Share as").scroll_into_view_if_needed(); g.screenshot(path=f"{TO}/share-again-{WHO}.png"); n = len(asked); button("Share as").click(); ck("then it is one press", until(lambda: head().endswith("Sent, waiting for approval")) and not [a for a in asked[n:] if "/code" in a] and len(hub()["pulls"]) == 3); button("Close").click(); until(lambda: not S.count(), 5)
    g.evaluate("localStorage.setItem('thrl-pass', JSON.stringify({ pass: 'old.pass', login: 'ann-draws' }))"); enter(); fill("Fourth tide"); button("Share as").click(); ck("a sign-in that ran out starts again by itself", until(lambda: head().endswith("Sent, waiting for approval"), 15) and len(hub()["pulls"]) == 4, head())
    button("Close").click(); until(lambda: not S.count(), 5); fill("Fifth tide"); button("Sign out").click(); ck("signed out", button("Share with GitHub").count() == 1 and g.evaluate("localStorage.getItem('thrl-pass')") is None)
    up[0] = False; button("Share without").click(); ck("out of reach: said, with a way on", until(lambda: "didn't go in" in head()) and "be reached" in S.locator(".bad").inner_text(), head()); g.screenshot(path=f"{TO}/share-failed-{WHO}.png")
    with g.expect_download() as d: button("Save the file").click()
    ck("the file can be saved", "#@ title: Fifth tide" in open(d.value.path()).read()); up[0] = True; button("Try again").click(); ck("Try again sends it", until(lambda: head().endswith("Sent, waiting for approval")) and len(hub()["pulls"]) == 5, head()); button("Close").click(); until(lambda: not S.count(), 5)
    up[0] = False; enter(); share(); ck("without thrl.ing it offers the last tags", until(lambda: F.locator(".often .tag").count() == 4, 5)); g.evaluate("localStorage.removeItem('thrl-tags')"); enter(); share(); I.press_sequentially("calm,"); ck("and without a list any word goes", val() == "calm" and not F.locator(".often").count(), val())
    ck("no script errors, and nothing the page may not do", not errs, errs); b.close()
finally: stand.terminate()
print("RESULT sharing on the page", "PASS" if not bad else f"{bad} FAILED")
