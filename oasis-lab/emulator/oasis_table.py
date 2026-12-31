#!/usr/bin/env python3
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""
Virtual Oasis Mini — a wire-faithful stand-in for the real sand table.

It speaks the same local HTTP protocol the real table does (the one the Home
Assistant `oasis_mini` integration and our own tools already drive), so we can
develop and test against it with zero risk to the hardware. Nothing here talks
to Grounded, and nothing here touches the real table.

Protocol, as used by the integration (all GET, query-param style):
    GET /?GETSTATUS=            -> ';'-separated status line (19 fields, below)
    GET /?GETMAC=               -> MAC string
    GET /?GETID=                -> serial
    GET /?GETSOFTWAREVER=       -> firmware version
    GET /?GETPLAYLIST=          -> current playlist, comma-separated
    GET /?DOWNLOADSTATUS=       -> download percent (0..100)
    GET /?LINESTATUS=           -> '1' when a status line is available
    GET /?CMDPLAY=  /?CMDPAUSE= /?CMDSTOP= /?CMDSLEEP= /?CMDBOOT=
    GET /?CMDCHANGETRACK=<i>
    GET /?WRIJOBLIST=<csv>      /?ADDJOBLIST=<csv>   /?MOVEJOB=<from>;<to>
    GET /?WRIOASISSPEED=<n>     /?WRIWAITAFTER=<opt> /?WRIREPEATJOB=<0|1>
    GET /?WRIAUTOCLEAN=<0|1>
    GET /?WRILED=<effect>;0;<#color>;<speed>;<bright>   (WRILED2 = bottom strip)

GETSTATUS field order (indices 0..18), matching the integration's parser:
    0 status_code   1 error        2 ball_speed   3 playlist(csv)  4 index
    5 progress      6 led_effect   7 led_color_id 8 led_speed      9 brightness
    10 color(#hex)  11 busy        12 dl_progress 13 brightness_max 14 wifi
    15 repeat       16 autoplay    17 auto_clean  18 software_version

Status codes: 0 booting 2 stopped 3 centering 4 playing 5 paused 6 sleeping
              9 error 11 updating 13 downloading 14 busy 15 live

Debug endpoints, ours only (the real firmware does NOT answer these):
    GET /?LEDSTATE=             -> JSON: the 43 pixels currently shown
    GET /?DUMPSTATE=            -> JSON: full internal state
    GET /ui                     -> a live page to watch the table

Config via env:
    OASIS_PORT (default 8714)
    OASIS_REALTIME=1           -> realistic timing (slow); default is fast sim
    OASIS_CENTERING_SECONDS, OASIS_DOWNLOAD_SECONDS, OASIS_SECONDS_PER_POINT
    OASIS_SERIAL, OASIS_MAC, OASIS_FW (defaults mimic a real Mini on 3.74)
"""
from __future__ import annotations

import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, unquote

# ---- timing ---------------------------------------------------------------
REALTIME = os.environ.get("OASIS_REALTIME") == "1"
CENTERING_SECONDS = float(os.environ.get("OASIS_CENTERING_SECONDS", 45 if REALTIME else 3))
DOWNLOAD_SECONDS = float(os.environ.get("OASIS_DOWNLOAD_SECONDS", 90 if REALTIME else 4))
SECONDS_PER_POINT = float(os.environ.get("OASIS_SECONDS_PER_POINT", 1.6 if REALTIME else 0.02))
WAIT_AFTER_SECONDS = {"1": None, "0": 0.0, "4": (1800 if REALTIME else 6)}  # 1=off 0=now 4=30min

NUM_LEDS = 43  # WS2812 ring, per WillyGarage's teardown of the Mini

# Tracks the table already has cached (built-ins). Anything else "downloads"
# first, exactly like the real table. Point counts drive the draw time; unknown
# tracks get a default. Edit cached_tracks.json to match your table.
DEFAULT_POINTS = 5000


def _hex_to_rgb(c: str) -> tuple[int, int, int]:
    c = (c or "").lstrip("#")
    if len(c) != 6:
        return (0, 0, 0)
    try:
        return (int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16))
    except ValueError:
        return (0, 0, 0)


def _hsv_to_rgb(h: float, s: float, v: float) -> tuple[int, int, int]:
    i = int(h * 6) % 6
    f = h * 6 - int(h * 6)
    p, q, t = v * (1 - s), v * (1 - f * s), v * (1 - (1 - f) * s)
    r, g, b = [(v, t, p), (q, v, p), (p, v, t), (p, q, v), (t, p, v), (v, p, q)][i]
    return (int(r * 255), int(g * 255), int(b * 255))


class VirtualTable:
    """All mutable state lives here, guarded by one lock; a stepper thread
    advances time-based state (centering, downloading, drawing)."""

    def __init__(self, cached: set[int], points: dict[int, int]):
        self.lock = threading.RLock()
        self.cached = set(cached)
        self.points = dict(points)

        self.serial = os.environ.get("OASIS_SERIAL", "ON000000000")
        self.mac = os.environ.get("OASIS_MAC", "AA:BB:CC:00:11:22")
        self.fw = os.environ.get("OASIS_FW", "3.74")

        # drawing / playlist
        self.status = 2  # stopped
        self.error = 0
        self.ball_speed = 500
        self.playlist: list[int] = []
        self.index = 0
        self.progress = 0          # points drawn in the current track
        self.total = 0             # points in the current track
        self.busy = False
        self.wifi = True
        self.repeat = False
        self.autoplay = "1"        # 1=off 0=immediately 4=30min
        self.auto_clean = False
        self.brightness_max = 200

        # lights
        self.led_on = True
        self.led_effect = "0"      # "0" == Solid
        self.led_color_id = "0"
        self.led_speed = 0
        self.brightness = 128
        self.color = "#ffffff"
        self.ring = [(0, 0, 0)] * NUM_LEDS

        # phase bookkeeping
        self._phase = None          # 'download' | 'center' | 'draw' | 'wait'
        self._phase_started = 0.0
        self._wait_target = None
        self.dl_progress = 0

        self._recompute_ring()

    # -- helpers ------------------------------------------------------------
    def _track_total(self, tid: int) -> int:
        return self.points.get(tid, DEFAULT_POINTS)

    def _begin_current(self):
        """Start loading whatever track self.index points at."""
        if not self.playlist:
            self.status = 2
            self._phase = None
            return
        self.index = max(0, min(self.index, len(self.playlist) - 1))
        tid = self.playlist[self.index]
        self.total = self._track_total(tid)
        self.progress = 0
        if tid not in self.cached:
            self.status = 13          # downloading
            self._phase = "download"
            self.dl_progress = 0
        else:
            self.status = 3           # centering
            self._phase = "center"
        self._phase_started = time.monotonic()
        self.busy = True

    def _advance_index(self) -> bool:
        """Move to the next track if the playlist / autoplay says so."""
        if self.index + 1 < len(self.playlist):
            self.index += 1
            return True
        if self.repeat:
            self.index = 0
            return True
        return False

    # -- stepper ------------------------------------------------------------
    def step(self):
        with self.lock:
            now = time.monotonic()
            if self._phase == "download":
                frac = (now - self._phase_started) / max(DOWNLOAD_SECONDS, 0.001)
                self.dl_progress = min(100, int(frac * 100))
                if frac >= 1:
                    self.cached.add(self.playlist[self.index])
                    self.dl_progress = 100
                    self.status = 3
                    self._phase = "center"
                    self._phase_started = now
            elif self._phase == "center":
                if now - self._phase_started >= CENTERING_SECONDS:
                    self.status = 4
                    self._phase = "draw"
                    self._phase_started = now
            elif self._phase == "draw":
                if self.status != 4:   # paused mid-draw: hold
                    self._phase_started = now - self.progress * SECONDS_PER_POINT
                else:
                    self.progress = int((now - self._phase_started) / SECONDS_PER_POINT)
                    if self.progress >= self.total:
                        self.progress = self.total
                        wait = WAIT_AFTER_SECONDS.get(self.autoplay, None)
                        if wait is None:               # autoplay off -> stop
                            self.status = 2
                            self.busy = False
                            self._phase = None
                        else:
                            self.status = 2
                            self._phase = "wait"
                            self._wait_target = now + wait
            elif self._phase == "wait":
                if now >= self._wait_target:
                    if self._advance_index():
                        self._begin_current()
                    else:
                        self.busy = False
                        self._phase = None
            self._recompute_ring()

    # -- lights -------------------------------------------------------------
    def _recompute_ring(self):
        """Model the ring from (effect, color, speed, brightness). This is our
        rough guess, good enough to see that a command arrived."""
        b = (self.brightness / 255.0) if self.led_on else 0.0
        eff = self.led_effect
        base = _hex_to_rgb(self.color)
        t = time.monotonic() * (self.led_speed / 100.0)
        ring = []
        for i in range(NUM_LEDS):
            if eff in ("1", "22", "17", "39", "29", "42"):  # rainbow / palette family
                hue = (i / NUM_LEDS + t) % 1.0
                ring.append(_hsv_to_rgb(hue, 1.0, b))
            else:  # treat everything else as solid for now
                ring.append((int(base[0] * b), int(base[1] * b), int(base[2] * b)))
        self.ring = ring

    # -- command handlers ---------------------------------------------------
    def set_playlist(self, csv: str, play: bool):
        with self.lock:
            self.playlist = [int(x) for x in csv.split(",") if x.strip().lstrip("-").isdigit()]
            self.index = 0
            if play and self.playlist:
                self._begin_current()
            else:
                self.status = 2
                self._phase = None
                self.busy = False

    def add_jobs(self, csv: str):
        with self.lock:
            self.playlist += [int(x) for x in csv.split(",") if x.strip().isdigit()]

    def move_job(self, frm: int, to: int):
        with self.lock:
            if 0 <= frm < len(self.playlist):
                self.playlist.insert(to, self.playlist.pop(frm))

    def change_track(self, i: int):
        with self.lock:
            self.index = i
            self._begin_current()

    def play(self):
        with self.lock:
            if self.status == 5:       # resume from pause
                self.status = 4
                self._phase = "draw"
                self._phase_started = time.monotonic() - self.progress * SECONDS_PER_POINT
            elif self._phase is None and self.playlist:
                self._begin_current()

    def pause(self):
        with self.lock:
            # Real table ignores a pause while centering.
            if self.status == 4:
                self.status = 5

    def stop(self):
        with self.lock:
            self.status = 2
            self.busy = False
            self._phase = None
            self.progress = 0

    def sleep(self):
        with self.lock:
            self.status = 6
            self.led_on = False

    def boot(self):
        """Reboot: the real table comes back with the light ON and local HTTP
        mode OFF. We model the light coming on; local-mode toggling is the
        integration's concern, not the wire protocol."""
        with self.lock:
            self.status = 0
            self._phase = None
            self.busy = False
            self.progress = 0
            self.led_on = True

        def finish():
            time.sleep(1.0 if not REALTIME else 8.0)
            with self.lock:
                self.status = 2
        threading.Thread(target=finish, daemon=True).start()

    def set_led(self, payload: str, zone: int = 1):
        # payload: effect;0;#color;speed;brightness
        parts = payload.split(";")
        with self.lock:
            if len(parts) >= 5:
                self.led_effect = parts[0]
                self.color = parts[2] if "#" in parts[2] else self.color
                try:
                    self.led_speed = int(parts[3])
                except ValueError:
                    pass
                try:
                    self.brightness = int(parts[4])
                except ValueError:
                    pass
                self.led_on = self.brightness > 0
            self._recompute_ring()

    # -- serialisation ------------------------------------------------------
    def status_line(self) -> str:
        with self.lock:
            fields = [
                self.status, self.error, self.ball_speed,
                ",".join(map(str, self.playlist)), self.index,
                self.progress, self.led_effect, self.led_color_id, self.led_speed,
                self.brightness, self.color, 1 if self.busy else 0,
                self.dl_progress, self.brightness_max, 1 if self.wifi else 0,
                1 if self.repeat else 0, self.autoplay, 1 if self.auto_clean else 0,
                self.fw,
            ]
            return ";".join(str(f) for f in fields)

    def dump(self) -> dict:
        with self.lock:
            return {
                "serial": self.serial, "mac": self.mac, "fw": self.fw,
                "status": self.status, "phase": self._phase,
                "playlist": self.playlist, "index": self.index,
                "progress": self.progress, "total": self.total,
                "dl_progress": self.dl_progress, "cached": sorted(self.cached),
                "led": {"on": self.led_on, "effect": self.led_effect,
                        "color": self.color, "speed": self.led_speed,
                        "brightness": self.brightness},
            }


class Handler(BaseHTTPRequestHandler):
    table: VirtualTable = None  # set in main()

    def log_message(self, *a):  # quiet
        pass

    def _send(self, body: str, ctype="text/plain"):
        data = body.encode()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/ui":
            return self._send(UI_HTML, "text/html")
        # Parse the query ourselves: the real commands are a single KEY=VALUE
        # whose value can contain ';' and '#' (e.g. WRILED=0;0;#ff0000;0;255).
        # parse_qs splits on ';' and urlparse steals a raw '#' into .fragment,
        # so reconstruct the raw string and split only on '&'.
        raw = parsed.query + (("#" + parsed.fragment) if parsed.fragment else "")
        q, first_val = {}, ""
        for i, part in enumerate(raw.split("&")):
            if not part:
                continue
            k, _, v = part.partition("=")
            k, v = unquote(k), unquote(v)
            q[k] = v
            if i == 0:
                first_val = v
        t = self.table
        val = first_val

        # reads
        if "GETSTATUS" in q:
            return self._send(t.status_line())
        if "GETMAC" in q:
            return self._send(t.mac)
        if "GETID" in q:
            return self._send(t.serial)
        if "GETSOFTWAREVER" in q:
            return self._send(t.fw)
        if "GETPLAYLIST" in q or "GETPLAYLIST_PUSH" in q:
            return self._send(",".join(map(str, t.playlist)))
        if "DOWNLOADSTATUS" in q:
            return self._send(str(t.dl_progress))
        if "LINESTATUS" in q:
            return self._send("1")
        if "LEDSTATE" in q:
            return self._send(json.dumps(t.ring), "application/json")
        if "DUMPSTATE" in q:
            return self._send(json.dumps(t.dump()), "application/json")

        # writes / commands
        if "WRIJOBLIST" in q:
            t.set_playlist(val, play=False)
        elif "ADDJOBLIST" in q:
            t.add_jobs(val)
        elif "MOVEJOB" in q:
            a, b = (val.split(";") + ["0", "0"])[:2]
            t.move_job(int(a or 0), int(b or 0))
        elif "CMDCHANGETRACK" in q:
            t.change_track(int(val or 0))
        elif "CMDPLAY" in q:
            t.play()
        elif "CMDPAUSE" in q:
            t.pause()
        elif "CMDSTOP" in q:
            t.stop()
        elif "CMDSLEEP" in q:
            t.sleep()
        elif "CMDBOOT" in q:
            t.boot()
        elif "WRIOASISSPEED" in q:
            t.ball_speed = int(val or t.ball_speed)
        elif "WRIWAITAFTER" in q:
            t.autoplay = val or t.autoplay
        elif "WRIREPEATJOB" in q:
            t.repeat = val == "1"
        elif "WRIAUTOCLEAN" in q:
            t.auto_clean = val == "1"
        elif "WRILED" in q:
            t.set_led(val, zone=2 if "WRILED2" in q else 1)
        # The integration's play_media sets the list then plays; our tools send
        # WRIJOBLIST then CMDPLAY, so a lone CMDPLAY after WRIJOBLIST works.
        return self._send("OK")


UI_HTML = """<!doctype html><meta charset=utf-8><title>Virtual Oasis</title>
<style>body{background:#111;color:#eee;font:14px system-ui;margin:0;padding:20px;text-align:center}
#ring{margin:20px auto}#s{white-space:pre;color:#8bd;font:12px ui-monospace;text-align:left;display:inline-block}
.bar{height:8px;background:#333;border-radius:4px;overflow:hidden;width:360px;margin:8px auto}
.bar>i{display:block;height:100%;background:#6c9}
</style>
<h2>Virtual Oasis Mini</h2>
<canvas id=ring width=320 height=320></canvas>
<div class=bar><i id=prog style=width:0></i></div>
<div id=s>loading…</div>
<script>
const c=ring.getContext('2d'),N=43;
async function tick(){
 try{
  const led=await (await fetch('/?LEDSTATE=')).json();
  const d=await (await fetch('/?DUMPSTATE=')).json();
  c.clearRect(0,0,320,320);
  for(let i=0;i<N;i++){const a=i/N*2*Math.PI-Math.PI/2,x=160+120*Math.cos(a),y=160+120*Math.sin(a);
   const[r,g,b]=led[i];c.beginPath();c.arc(x,y,9,0,7);c.fillStyle=`rgb(${r},${g},${b})`;c.fill();
   c.strokeStyle='#333';c.stroke();}
  const names={0:'booting',2:'stopped',3:'centering',4:'playing',5:'paused',6:'sleeping',13:'downloading'};
  prog.style.width=(d.total?100*d.progress/d.total:0)+'%';
  s.textContent=`status   ${names[d.status]||d.status}`+(d.phase?` (${d.phase})`:'')+
   `\\nplaylist ${d.playlist.join(', ')}`+
   `\\ntrack    #${d.playlist[d.index]??'-'}  (${d.index+1}/${d.playlist.length})`+
   `\\nprogress ${d.progress}/${d.total}`+(d.status==13?`   dl ${d.dl_progress}%`:'')+
   `\\nLED      effect ${d.led.effect}  ${d.led.color}  speed ${d.led.speed}  bright ${d.led.brightness}  ${d.led.on?'on':'off'}`;
 }catch(e){s.textContent='disconnected';}
}
setInterval(tick,300);tick();
</script>"""


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    cfg_path = os.path.join(here, "cached_tracks.json")
    cached, points = set(), {}
    if os.path.exists(cfg_path):
        cfg = json.load(open(cfg_path))
        cached = set(cfg.get("cached", []))
        points = {int(k): v for k, v in cfg.get("points", {}).items()}

    table = VirtualTable(cached, points)
    Handler.table = table

    def loop():
        while True:
            table.step()
            time.sleep(0.1)
    threading.Thread(target=loop, daemon=True).start()

    port = int(os.environ.get("OASIS_PORT", "8714"))
    srv = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    print(f"Virtual Oasis Mini on http://0.0.0.0:{port}  (watch at /ui)   "
          f"{'REALTIME' if REALTIME else 'fast-sim'}", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
