# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""The emulated table, and a window to look at it through.

Runs the firmware in QEMU and keeps the table between runs: its flash, its measures (drawn by lot once), and where the arm was left. The firmware's own
page is on port 8443. The window, on port 8480, shows what someone standing beside the table would see and nothing the firmware says: the ball, the ring and
the sand. It also has what they could do with their hands: hold the button, pull the plug, smooth the sand, or break something.

The window has no sign-in, because whoever can see a table may read the code off its ring. So it is for this computer only: see compose.yaml.
Python's own library only."""
import array, hashlib, http.client, http.server, json, math, os, random, signal, socket, ssl, subprocess, sys, threading, time
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, "../harness/qemu")]
import measures
env = os.environ.get
DATA, IMAGE, PAGE = env("TABLE_DATA", "/data"), env("TABLE_IMAGE", "/opt/table/fw.bin"), env("TABLE_PAGE", "/opt/table/window.html")
QEMU, BIOS = env("QEMU", "/opt/qemu/qemu-system-xtensa"), env("QEMU_BIOS", "/opt/qemu/pc-bios")
WINDOW, HTTPS, INNER = 8480, 8443, 18443               # inside the container
SHOWN_AT = int(env("TABLE_PORT", "8443"))              # where the firmware's page is for the person's browser
# In a GitHub codespace each port has an address of its own, and GitHub lets only the codespace's owner in
CLOUD = {p: f"{env('CODESPACE_NAME')}-{p}.{env('GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN') or 'app.github.dev'}" for p in (WINDOW, HTTPS)} if env("CODESPACE_NAME") else {}
FLASH, STATE, BUTTON = (os.path.join(DATA, n) for n in ("flash.bin", "table.json", "button"))
FAULTS = ("", "jam0:4000", "jam1:300", "jam1:900", "jam1:5000", "rev0", "rev1", "swap", "sensor0", "sensor1", "elbowblind")
RIM = 100.0                                            # mm from the middle that the window draws as 1
SAND = 400_000                                         # points of the line kept for a window opened later: some hours of drawing
HZ, WATCHERS = 20, 8
def say(*a): print("table:", *a, flush=True)

class Table:
    def __init__(s):
        s.power = threading.RLock()        # one hand on the plug at a time. Taken before the other lock, never while holding it
        s.lock = threading.RLock(); s.news = threading.Condition(s.lock); s.q = None; s.why = ""; s.held = 0
        s.line = array.array("f"); s.cut = 0; s.sand = 0       # the line in the sand as x, y; how many points were dropped at the start; goes up when smoothed
        s.sum = [0] * 129; s.n = 0; s.leds = [0] * 129; s.turn = 0; s.p0 = 0.0; s.e = None; s.saved = None
        os.makedirs(DATA, exist_ok=True); s.let_go()
        try: s.m = json.load(open(STATE)); assert os.path.getsize(FLASH) == os.path.getsize(IMAGE)
        except (OSError, ValueError, AssertionError): s.new(int(env("TABLE_SEED")) if env("TABLE_SEED") else None)
        else: s.renew()
        if env("OASIS_FAULT") is not None: s.m["fault"] = env("OASIS_FAULT")

    # ---- the table as a thing
    def new(s, seed=None):
        """Another table out of the box: other measures, empty flash, smooth sand."""
        seed = random.SystemRandom().randrange(10**6) if seed is None else seed
        with s.power:
            s.off(); copy(IMAGE, FLASH); m = {"seed": seed, "fault": "", "program": program(IMAGE), **measures.draw(random.Random(seed))}
            with s.lock: s.m, s.p0, s.e = m, 0.0, None; s.smooth(); s.save(); say(f"a new table, seed {seed}")
    def renew(s):
        """The container has another program than the table's flash got: put it in, and leave settings, drawings and setup alone, as harness/qemu/splice.sh does."""
        now = program(IMAGE)
        if s.m.get("program") == now: return
        with open(IMAGE, "rb") as a, open(FLASH, "r+b") as b:
            a.seek(0x8000); b.seek(0x8000)
            if a.read(0x1000) != b.read(0x1000): say("this firmware divides the flash differently, so the table keeps its old one. Take a new table to try it"); return
            for at, n in ((0, 0x9000), (0xF000, 0x2000), (0x20000, 0x400000)): a.seek(at); b.seek(at); b.write(a.read(n))     # start-up code, which program to start, the first program
        s.m["program"] = now; s.save(); say("put the container's firmware into the table")
    def save(s):
        with s.lock:
            m = {**s.m, **s.place()}; new = json.dumps(m, indent=1)
            if new != s.saved:
                with open(STATE + ".new", "w") as f: f.write(new)
                os.replace(STATE + ".new", STATE); s.saved = new
    def place(s):
        """The arm stays where it is while the power is off, but the emulator counts from 0 again."""
        return {"at": (s.m["at"] - s.p0) % measures.REV, "out": s.e} if s.e is not None else {}
    def on(s):
        with s.power, s.lock:
            if s.q: return
            s.m.update(s.place(), caught=False); s.p0, s.e, s.why = 0.0, None, ""; s.let_go(); s.save()
            (r, w), (lr, lw) = os.pipe(), os.pipe()
            e = {**os.environ, "OASIS_TRACE": f"/dev/fd/{w}", "OASIS_THIN": "1", "OASIS_HOLD_MS": "200",      # else a busy computer shows LEDs that the firmware never lit
                 "OASIS_HOME": measures.home(s.m), "OASIS_TABLE": measures.table(s.m), "OASIS_BUTTON": BUTTON}
            e.pop("OASIS_FAULT", 0); e.update({"OASIS_FAULT": s.m["fault"]} if s.m["fault"] else {})
            s.q = subprocess.Popen([QEMU, "-L", BIOS, "-machine", "esp32s3", "-m", "2M", "-display", "none", "-drive", f"file={FLASH},if=mtd,format=raw",
                # restrict: the firmware can be called, but can't call anyone, neither this computer nor the internet
                "-nic", f"user,id=net0,model=open_eth,restrict=on,hostfwd=tcp:127.0.0.1:{INNER}-:443", "-serial", f"file:/dev/fd/{lw}", "-monitor", "none"], env=e, pass_fds=(w, lw), stdin=subprocess.DEVNULL)
            os.close(w); os.close(lw); threading.Thread(target=log, args=(lr,), daemon=True).start(); threading.Thread(target=s.watch, args=(s.q, r), daemon=True).start(); s.tell()
            say("power on" + (f", broken on purpose: {s.m['fault']}" if s.m["fault"] else ""))
    def off(s):
        with s.power:
            with s.lock: q, s.q = s.q, None
            if not q: return
            q.terminate()       # without the other lock: the emulator may be waiting for us to read
            try: q.wait(10)
            except subprocess.TimeoutExpired: q.kill(); q.wait()
            with s.lock: s.dark(); s.save(); s.tell(); say("power off")
    def dark(s): s.leds = [0] * 129; s.n = 0; s.sum = [0] * 129
    def break_it(s, fault):
        with s.power:
            was = bool(s.q); s.off()
            with s.lock: s.m["fault"] = fault; s.save(); s.tell()
            if was: s.on()
    def smooth(s):
        with s.lock: s.line = array.array("f"); s.cut = 0; s.sand += 1; s.tell()
    def let_go(s):
        if os.path.exists(BUTTON): os.remove(BUTTON)
    def hold(s, secs):
        with s.lock:
            if not s.q or s.held > time.time(): return False
            s.held = time.time() + secs; open(BUTTON, "w").close(); threading.Timer(secs, s.let_go).start(); s.tell(); return True

    # ---- what the eye sees
    def ball(s):
        """Theta counts from LED 1, where the cable is, and that is at the top of the picture. rho 1 is the rim."""
        r, a = measures.ball(s.m, s.p0, s.m["out"] if s.e is None else s.e); a = math.radians(a - s.m["ring"]); return r / RIM * math.cos(a), r / RIM * math.sin(a)
    def watch(s, q, r):
        """Follow the emulator's own record of what its pins do. It is a pipe, so nothing piles up on the disk."""
        with open(r, "rb") as f:
            for l in f:
                try: e = json.loads(l)
                except ValueError: continue
                d = e.get("dev")
                with s.lock:
                    if s.q is not q: continue
                    if d == "ledc" and "e" in e: s.p0, s.e = e["p0"], e["e"]; s.draw()
                    elif d == "rmt" and e["bits"] == 1032:
                        s.n += 1
                        for i, v in enumerate(bytes.fromhex(e["bytes"])): s.sum[i] += v
                    elif d in ("catch", "jam"): say("the elbow has folded as far as its catch" if d == "catch" else f"motor {e['motor']} is stuck"); s.m["caught"] = s.m.get("caught") or d == "catch"; s.tell()
        code = q.wait()
        with s.lock:
            if s.q is q: s.q = None; s.why = f"The emulator stopped by itself (code {code}). Its last words are in the container's log."; say(s.why); s.dark(); s.save(); s.tell()
    def draw(s):
        x, y = s.ball(); l = s.line
        if len(l) and math.hypot(x - l[-2], y - l[-1]) < .002: return
        l.extend((x, y))
        if len(l) > 2 * SAND: del l[:SAND // 2]; s.cut += SAND // 4
    def beat(s):
        """Twenty times a second: what the ring showed on average since the last time, as an eye blurs it. Every five seconds: remember the arm's place."""
        k = 0
        while True:
            time.sleep(1 / HZ); k += 1
            with s.lock:
                if s.n: g = [v / s.n for v in s.sum]; s.leds = [round(g[i - i % 3 + (1, 0, 2)[i % 3]], 2) for i in range(129)]; s.sum = [0] * 129; s.n = 0      # the wire has green first
                s.news.notify_all(); k % (5 * HZ) or s.save()
    def tell(s): s.turn += 1; s.news.notify_all()
    def about(s):
        m = s.m; return {"on": bool(s.q), "why": s.why, "fault": m["fault"], "caught": bool(m.get("caught")), "seed": m["seed"], "port": SHOWN_AT, "url": f"https://{CLOUD[HTTPS]}/" if CLOUD else "", "held": max(0, round(s.held - time.time(), 1)),
            "measures": {k: round(m[k], 1) for k in ("switch", "play", "half", "ring", "arm")}}

def door():
    """The table has no route to other computers, so it can only answer one that seems to sit beside it: QEMU shows it a caller from 127.0.0.1 that way. This passes the calls on, unread."""
    def pass_on(a, b):
        try:
            while d := a.recv(65536): b.sendall(d)
            b.shutdown(socket.SHUT_WR)
        except OSError:
            for c in (a, b):
                try: c.shutdown(socket.SHUT_RDWR)
                except OSError: pass
    def call(a):
        with a:
            try: b = socket.create_connection(("127.0.0.1", INNER), 5)
            except OSError: return                  # the plug is out
            with b:
                a.settimeout(None); b.settimeout(None); back = threading.Thread(target=pass_on, args=(b, a), daemon=True); back.start(); pass_on(a, b); back.join()
    with socket.create_server(("", HTTPS)) as s:
        while True: threading.Thread(target=call, args=(s.accept()[0],), daemon=True).start()
def log(r):
    """What the firmware says over USB, into the container's log."""
    with open(r, encoding="utf-8", errors="replace") as f:
        for l in f: print(l.rstrip(), flush=True)
def program(f):
    with open(f, "rb") as h: return hashlib.sha256(h.read(0x420000)).hexdigest()
def copy(a, b):
    with open(a, "rb") as f, open(b + ".new", "wb") as g: g.write(f.read())
    os.replace(b + ".new", b)

def from_here(h, port, method):
    """In a codespace: only our own pages may ask. GitHub's tunnel may put localhost in place of the real Host and Origin, also for a page elsewhere, so what counts is
    Sec-Fetch-Site, which the browser fills in itself and the tunnel leaves alone. A link from elsewhere may open a page, no more."""
    names = {CLOUD[port], f"localhost:{port}", f"127.0.0.1:{port}"}; site = h.get("Sec-Fetch-Site", "none"); origin = h.get("Origin")
    return h.get("Host") in names and (origin is None or origin.split("://")[-1] in names) and (site in ("same-origin", "none") or method == "GET" and h.get("Sec-Fetch-Mode") == "navigate")

class Porch(http.server.BaseHTTPRequestHandler):
    """Stands before the firmware's page in a codespace, in place of door(). GitHub's tunnel ends the browser's HTTPS, and the firmware answers only to its own name over its
    own HTTPS. So this asks the firmware anew, as a browser on this computer would. The firmware's sign-in works as ever."""
    protocol_version = "HTTP/1.1"; timeout = 60; idle = []; few = threading.BoundedSemaphore(4)      # the firmware has room for 7 callers
    tls = ssl.create_default_context(); tls.check_hostname = False; tls.verify_mode = ssl.CERT_NONE    # its certificate is its own, and the way there doesn't leave the container
    def log_message(s, *a): pass
    def no(s, code, why):
        b = json.dumps({"error": why}).encode(); s.close_connection = True; s.send_response(code); s.send_header("Content-Type", "application/json"); s.send_header("Content-Length", str(len(b))); s.send_header("Connection", "close"); s.end_headers(); s.wfile.write(b)
    def ask(s, body):
        h = {k: s.headers[k] for k in ("Accept", "Content-Type", "Authorization", "If-None-Match", "Mcp-Session-Id", "Mcp-Protocol-Version") if k in s.headers}
        h["Host"] = f"localhost:{HTTPS}"
        if "Origin" in s.headers: h["Origin"] = f"https://localhost:{HTTPS}"
        mine = [c.strip() for c in s.headers.get("Cookie", "").split(";") if c.strip().startswith("s=")]      # the tunnel's own cookies are longer than the firmware reads
        if mine: h["Cookie"] = mine[0]
        while True:
            try: c, old = s.idle.pop(), True
            except IndexError: c, old = http.client.HTTPSConnection("127.0.0.1", INNER, timeout=60, context=s.tls), False
            try: c.request(s.command, s.path, body, h); return c, c.getresponse()
            except (OSError, http.client.HTTPException):
                c.close()
                if not old: raise
    def pass_on(s):
        n = s.headers.get("Content-Length", "0")
        if not from_here(s.headers, HTTPS, s.command): return s.no(403, "wrong site")
        if "Transfer-Encoding" in s.headers or not n.isdigit(): return s.no(411, "say how long it is")
        if int(n) > 32 << 20: return s.no(413, "too long")
        body = s.rfile.read(int(n)) if int(n) else None
        s.few.acquire(); waits = True
        try:
            try: c, r = s.ask(body)
            except (OSError, http.client.HTTPException): return s.no(502, "The table doesn't answer. Is it plugged in?")
            live = r.headers.get_content_type() == "text/event-stream"
            if live: s.few.release(); waits = False                 # it stays open as long as the page does, and the firmware counts those itself
            try:
                whole = r.length is not None or s.command == "HEAD"; s.send_response_only(r.status); s.send_header("Date", s.date_time_string())
                for k, v in r.getheaders():
                    if k.lower() not in ("connection", "keep-alive", "transfer-encoding", "date", "server"): s.send_header(k, v)
                if not whole: s.send_header("Connection", "close"); s.close_connection = True      # the end of the connection is the end of the answer
                s.end_headers()
                while d := r.read1(65536): s.wfile.write(d)
                if r.length: raise OSError("cut off")
                if live: c.close()
                else: s.idle.append(c)
            except (OSError, http.client.HTTPException): c.close(); s.close_connection = True
        finally: waits and s.few.release()
    do_GET = do_POST = do_PUT = do_DELETE = do_HEAD = do_PATCH = do_OPTIONS = pass_on

class Window(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"; watchers = threading.BoundedSemaphore(WATCHERS); watching = 0; timeout = 60
    def log_message(s, *a): pass
    def here(s):
        """Only pages of this address, opened by this address. Otherwise any website in the same browser could pull the plug, or read the ring's code."""
        if CLOUD: return from_here(s.headers, WINDOW, s.command)
        host = s.headers.get("Host", ""); name = host.rsplit(":", 1)[0] if not host.endswith("]") else host
        return name in ("localhost", "127.0.0.1", "[::1]") and s.headers.get("Origin", "http://" + host) == "http://" + host
    def send(s, code, body, kind="application/json"):
        b = body if isinstance(body, bytes) else json.dumps(body).encode(); s.send_response(code); s.send_header("Content-Type", kind); s.send_header("Content-Length", str(len(b)))
        s.send_header("Cache-Control", "no-store"); s.send_header("X-Content-Type-Options", "nosniff")
        s.send_header("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
        s.end_headers(); s.wfile.write(b)
    def do_GET(s):
        if not s.here(): return s.send(403, {"error": "wrong site"})
        if s.path == "/": return s.send(200, open(PAGE, "rb").read(), "text/html; charset=utf-8")
        if s.path != "/see": return s.send(404, {"error": "no such page"})
        if not s.watchers.acquire(blocking=False): return s.send(503, {"error": "too many windows are open"})
        with TABLE.lock: Window.watching += 1
        try: s.see()
        except OSError: pass
        finally:
            with TABLE.lock: Window.watching -= 1
            s.watchers.release(); s.close_connection = True
    def see(s):
        s.send_response(200); s.send_header("Content-Type", "text/event-stream"); s.send_header("Cache-Control", "no-store"); s.send_header("Connection", "close"); s.end_headers()
        t = TABLE; turn = sand = None; at = 0; was = None; said = time.time()
        while True:
            out = []
            with t.lock:
                t.news.wait(1)
                if turn != t.turn: turn = t.turn; out.append(("table", t.about()))
                if sand != t.sand: sand, at = t.sand, 0; out.append(("smooth", {}))
                i = max(0, at - 2 * t.cut); new = t.line[i:i + 40000]; at = 2 * t.cut + i + len(new)      # a long line comes in parts
                x, y = t.ball(); f = {"ball": [round(x, 4), round(y, 4)], "leds": t.leds}
                if new: out.append(("line", [round(v, 4) for v in new]))
                if f != was: was = f; out.append(("frame", f))
            if out or time.time() - said > 10:
                said = time.time(); s.wfile.write("".join(f"event: {k}\ndata: {json.dumps(v, separators=(',', ':'))}\n\n" for k, v in out).encode() or b":\n\n"); s.wfile.flush()
    def do_POST(s):
        t = TABLE; n = s.headers.get("Content-Length", ""); s.close_connection = True
        # a page elsewhere can't send this kind without asking first, and it isn't answered
        if not s.here() or s.headers.get("Content-Type") != "application/json": return s.send(403, {"error": "wrong site"})
        if not n.isdigit() or int(n) > 1000: return s.send(413, {"error": "too long"})
        try: b = json.loads(s.rfile.read(int(n))); assert isinstance(b, dict)
        except (ValueError, AssertionError): return s.send(400, {"error": "not JSON"})
        if s.path == "/button":
            if b.get("seconds") not in (5, 10): return s.send(400, {"error": "5 or 10 seconds"})
            if not t.hold(b["seconds"] + 1.5): return s.send(409, {"error": "The table is off, or the button is already held."})
        elif s.path == "/power": t.on() if b.get("on") else t.off()
        elif s.path == "/smooth": t.smooth()
        elif s.path == "/break":
            if b.get("fault") not in FAULTS: return s.send(400, {"error": "no such fault"})
            t.break_it(b["fault"])
        elif s.path == "/new":
            seed = b.get("seed")
            if seed is not None and (type(seed) is not int or not 0 <= seed < 10**6): return s.send(400, {"error": "a seed is a number below a million"})
            t.new(seed); t.on()
        else: return s.send(404, {"error": "no such thing"})
        s.send(200, {"ok": True})

def awake():
    """GitHub stops a codespace after half an hour without a word in its terminal, and the first setup takes about as long. So say something while someone watches the ball move, and only then:
    the hours are limited."""
    was = None
    while True:
        time.sleep(300)
        with TABLE.lock: now = (TABLE.sand, TABLE.cut, len(TABLE.line))
        if now != was and Window.watching: say("drawing, and someone is watching")
        was = now

class Server(http.server.ThreadingHTTPServer): daemon_threads = True
if __name__ == "__main__":
    TABLE = Table(); server = Server(("", WINDOW), Window)
    def stop(*a): threading.Thread(target=server.shutdown).start()
    signal.signal(signal.SIGTERM, stop); signal.signal(signal.SIGINT, stop); threading.Thread(target=TABLE.beat, daemon=True).start(); threading.Thread(target=Server(("", HTTPS), Porch).serve_forever if CLOUD else door, daemon=True).start(); TABLE.on()
    if CLOUD: threading.Thread(target=awake, daemon=True).start()
    say(f"look at the table on https://{CLOUD[WINDOW]}" if CLOUD else f"look at the table on http://localhost:{env('WINDOW_PORT', '8480')}, and use it on https://localhost:{SHOWN_AT}"); server.serve_forever(); TABLE.off()
