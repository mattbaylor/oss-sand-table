# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# /// script
# requires-python = ">=3.10"
# dependencies = ["mcp>=1.10,<2"]
# ///
"""MCP server for the sand table running our firmware.
Run: OASIS_URL=https://sandtable.local OASIS_KEY=... OASIS_FINGERPRINT=... uv run oasis_mcp.py     (stdio)
Make the key on the table's own page, which shows both values once; cancel it there too. The table vouches for itself, so
the key is sent only when the certificate has exactly this fingerprint. All three come from the environment, never from a
tool call."""
import hashlib, http.client, json, math, os, re, ssl, sys, urllib.parse
from typing import Literal
from mcp.server.fastmcp import FastMCP
from mcp.server.fastmcp.exceptions import ToolError
FORMAT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "format")
sys.path.insert(0, FORMAT); import thrl1 as T

URL = os.environ.get("OASIS_URL", "https://sandtable.local").rstrip("/")
KEY = os.environ.get("OASIS_KEY", "")
PIN = os.environ.get("OASIS_FINGERPRINT", "").replace(":", "").lower()
MAX_BYTES = 4_000_000
mcp = FastMCP("oasis-table", log_level="WARNING", instructions=(
    "Controls a sand table: a steel ball draws in sand inside a ring of 43 LEDs. Patterns are .thrl text: one "
    "'theta rho' pair per line, theta in radians (keeps growing over many turns), rho 0 at the centre to 1 at the rim. "
    "Between points theta and rho change evenly, so use many points for straight lines. The ball never lifts: every move "
    "leaves a line. Lines starting '#@' at the top carry the light: a table of changes, each at a point number, for some "
    "of the LEDs. Light from one side shows up the grooves. Call pattern_format before writing a pattern."))

def call(method, path, body=None, **query):
    q = {k: v for k, v in query.items() if v is not None}
    u = urllib.parse.urlsplit(URL)
    if u.scheme != "https" or not KEY or not PIN: raise ToolError("Set OASIS_URL (https), OASIS_KEY and OASIS_FINGERPRINT.")
    ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE   # the pin below decides
    c = http.client.HTTPSConnection(u.hostname, u.port or 443, timeout=15, context=ctx)
    try:
        c.connect()
        if hashlib.sha256(c.sock.getpeercert(True)).hexdigest() != PIN: raise ToolError("This is not the table the key belongs to: its certificate differs. Nothing was sent.")
        c.request(method, path + ("?" + urllib.parse.urlencode(q) if q else ""), body if body is not None else (b"" if method == "POST" else None), {"Authorization": "Bearer " + KEY})
        r = c.getresponse(); text = r.read().decode()
    except (OSError, http.client.HTTPException) as e: raise ToolError(f"Cannot reach the table at {URL}: {e}")
    finally: c.close()
    if r.status >= 400:
        try: why = json.loads(text)["error"]
        except Exception: why = r.reason
        raise ToolError(f"The table refused: {why}")
    return json.loads(text) if text[:1] in "[{" else text

def check_name(name):
    if not re.fullmatch(r"(?=.{5,27}$)[A-Za-z0-9_-][A-Za-z0-9_.-]*\.thrl?", name):
        raise ToolError("Name must be letters, digits, _ or -, end in .thrl or .thr, and be 27 characters at most.")
    return name

def check_pattern(name, text):
    """Points and light lines, or an error that lists what to fix."""
    if len(text.encode()) > MAX_BYTES: raise ToolError("Pattern is over 4 MB.")
    d = T.parse(text.encode()); light = "#@" in text
    # a plain track needs no first line; and a fade that outlasts the drawing is allowed, it just ends with it
    problems = [f"line {n}: {m}" if n else m for n, m in d.problems if (n != 1 or light) and "fade runs past" not in m]
    if problems: raise ToolError("Nothing saved. " + "; ".join(problems[:8]) + (f"; and {len(problems) - 8} more" if len(problems) > 8 else ""))
    return d

def length(points):
    """Metres of line, near enough for a time estimate."""
    return .0954 * sum(math.hypot((a[1] + b[1]) / 2 * (b[0] - a[0]), b[1] - a[1]) for a, b in zip(points, points[1:]))

@mcp.tool()
def table_status() -> dict:
    """What the table is doing: state, pattern, progress 0-1, ball position, speed and light."""
    return call("GET", "/status")
@mcp.tool()
def list_patterns() -> list[dict]:
    """Patterns stored on the table."""
    return call("GET", "/files")
@mcp.tool()
def pattern_format() -> str:
    """The full definition of .thrl patterns, with an example. Read it before writing one."""
    with open(os.path.join(FORMAT, "THRL-1.md"), encoding="utf-8") as f: return f.read()
@mcp.tool()
def save_pattern(name: str, pattern: str) -> str:
    """Check a .thrl (or plain .thr) pattern and store it, replacing one of the same name. Does not start it."""
    check_name(name); text = pattern.strip() + "\n"; d = check_pattern(name, text)
    call("PUT", "/files/" + name, text.encode())
    m = length(d.points); speed = call("GET", "/status")["speed"]
    return f"Saved {name}: {len(d.points)} points, {m:.1f} m of line, {len(d.rows)} light changes, at least {m * 1000 / speed / 60:.0f} min at the current speed."
@mcp.tool()
def preview_light(pattern: str, point: float) -> dict:
    """What the 43 LEDs of this table show when the ball is at a point of a pattern, before saving it. Angles are theta in
    degrees. Colors are as on a screen, already dimmed by level."""
    d = check_pattern("a.thrl", pattern.strip() + "\n")
    if not d.light_used: raise ToolError("This pattern has no light.")
    if not 0 <= point <= len(d.points) - 1: raise ToolError(f"point must be from 0 to {len(d.points) - 1}.")
    screen = lambda v: round(255 * (12.92 * v if v <= .0031308 else 1.055 * v ** (1 / 2.4) - .055))
    ring = T.map_to_table(d.light_at(point), 43, 102, True)
    return {"leds": [{"theta": round((102 - k * 360 / 43) % 360), "color": "#%02x%02x%02x" % tuple(map(screen, c))} for k, c in enumerate(ring)]}
@mcp.tool()
def delete_pattern(name: str) -> str:
    """Delete a stored pattern. It cannot be recovered from the table."""
    call("DELETE", "/files/" + check_name(name)); return f"Deleted {name}."
@mcp.tool()
def draw(name: str) -> str:
    """Start drawing a stored pattern over whatever is in the sand. Homes the arm first if needed."""
    call("POST", "/play", file=check_name(name)); return f"Drawing {name}."
@mcp.tool()
def control(action: Literal["pause", "resume", "stop", "home"]) -> str:
    """Pause, resume or stop the drawing, or home the arm."""
    call("POST", "/" + action); return f"{action}: done."
@mcp.tool()
def set_speed(mm_per_second: float) -> str:
    """Ball speed, 1 to 20 mm/s. 6 is typical, and the motors can do about 5 to 12 depending on the place, so more changes little."""
    call("POST", "/speed", mm_s=mm_per_second); return f"Speed {call('GET', '/status')['speed']} mm/s."
@mcp.tool()
def set_light(mode: Literal["off", "solid", "arc", "follow", "pattern"], color: str | None = None, dir: float | None = None,
              width: float | None = None, falloff: float | None = None, bright: float | None = None) -> dict:
    """Set the ring now. color '#rrggbb'; dir and width in degrees (arc); falloff 0 hard to 1 soft; bright 0-1.
    Anything left out keeps its value. This wins over the drawing's own light until the next drawing; mode 'pattern' hands
    the light back to the drawing."""
    if color is not None and not re.fullmatch(r"#?[0-9a-fA-F]{6}", color): raise ToolError("color must be #rrggbb.")
    call("POST", "/led", mode=mode, color=color and color.lstrip("#"), dir=dir, width=width, falloff=falloff, bright=bright)
    return call("GET", "/status")["led"]
@mcp.tool()
def set_dimmer(level: float) -> str:
    """The owner's dimmer over all light, 0 to 1. Remembered after a restart."""
    call("POST", "/dim", level=level); return f"Dimmer {call('GET', '/status')['led']['dim']:.2f}."
if __name__ == "__main__": mcp.run()
