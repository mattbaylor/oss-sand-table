# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""The emulated table as it runs in a GitHub codespace: starts a second container that believes it is in one, and asks it what GitHub's tunnel would. Build the image first.
It tries who is let in, and that the firmware's own page and sign-in work through the porch in run.py. Takes a minute."""
import http.client, json, os, subprocess, sys, time
IMAGE, W, P, bad = os.environ.get("IMAGE", "sand-table-emulator"), 18580, 18543, 0
TOP = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../.."); OURS = {8480: "try-me-8480.app.github.dev", 8443: "try-me-8443.app.github.dev"}
def run(*a): return subprocess.run(["docker", *a], check=True, capture_output=True, text=True).stdout.strip()
def ask(port, method="GET", path="/", body=None, **h):
    """Host and the rest as given; by default as the tunnel sends them."""
    h = {k.replace("_", "-"): v for k, v in {"Host": f"localhost:{8480 if port == W else 8443}", "Content_Type": "application/json", "Cookie": "tunnel=" + "x" * 3000, **h}.items()}
    c = http.client.HTTPConnection("127.0.0.1", port, timeout=20)
    try: c.request(method, path, body, h); r = c.getresponse(); return r.status, r.read().decode(errors="replace")
    except OSError: return 0, ""
    finally: c.close()
def check(what, ok, info=""): global bad; bad += not ok; print("ok    " if ok else "FAIL  ", what, "" if ok else info, flush=True)

box = run("run", "-d", "-e", "CODESPACE_NAME=try-me", "-p", f"127.0.0.1:{W}:8480", "-p", f"127.0.0.1:{P}:8443", "-v", f"{os.path.abspath(TOP)}:/repo:ro", "-w", "/repo", IMAGE, "sleep", "600")
try:
    for _ in range(2): run("exec", box, "bash", "oasis-lab/emulated-table/codespace.sh", "start")
    end = time.time() + 60
    while time.time() < end and ask(P)[0] != 200: time.sleep(1)
    check("asked twice, one table runs", run("exec", box, "sh", "-c", "grep -l qemu-system /proc/[0-9]*/comm | wc -l") == "1")
    check("the window opens, under either name", [ask(W)[0], ask(W, Host=OURS[8480])[0]] == [200, 200])
    check("so does the firmware's page", [ask(P)[0], ask(P, Host=OURS[8443])[0]] == [200, 200])
    check("a link from elsewhere may open it", ask(P, Sec_Fetch_Site="cross-site", Sec_Fetch_Mode="navigate")[0] == 200)
    check("the firmware knows nobody yet", json.loads(ask(P, path="/session")[1])["access"] == "none")
    check("and reads what is sent", ask(P, "POST", "/login", '{"password":"wrong"}', Origin="http://localhost:8443", Sec_Fetch_Site="same-origin")[0] in (400, 401, 403) and "wrong site" not in ask(P, "POST", "/login", '{"password":"wrong"}', Origin="https://" + OURS[8443])[1])
    others = [dict(Host="evil.example"), dict(Origin="https://evil.example"), dict(Origin="null"), dict(Sec_Fetch_Site="cross-site"), dict(Sec_Fetch_Site="same-site", Sec_Fetch_Mode="cors"), dict(Host="other-8480.app.github.dev")]
    for port, path, name in ((W, "/power", "window"), (P, "/login", "firmware")):
        got = [ask(port, "POST", path, "{}", **h) for h in others]; check(f"other sites get nothing from the {name}", all(n == 403 and "wrong site" in t for n, t in got), got)
    check("nor may they look", ask(W, path="/see", Sec_Fetch_Site="cross-site", Sec_Fetch_Mode="cors")[0] == 403)
finally: run("rm", "-f", "-v", box)
print("RESULT codespace", "PASS" if not bad else f"{bad} FAILED"); sys.exit(bad > 0)
