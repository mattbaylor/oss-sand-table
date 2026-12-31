#!/usr/bin/env python3
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Reference reader and checker for THRL 1.1 (see THRL-1.1.md). No dependencies.
It reads every THRL 1 file exactly as thrl1.py does, and adds the `ms` light column and the `ball` table.

  thrl1_1.py check FILE...          report every problem; exit 1 if any file has one
  thrl1_1.py light FILE PLACE       reference light of every file LED at a place (JSON)
  thrl1_1.py ball FILE              the ball's speed changes and rests (JSON)
  thrl1_1.py vectors DIR            run every test in DIR/vectors.json; exit 1 on a failure

As a module: parse(bytes) -> Drawing.
  Drawing.light_at(place, journey=None) -> [(r, g, b)] in reference light. A journey is the ball's story so far as
      [[play_clock_ms, place], ...], both never going down; the light is given at its last entry. The play clock
      stops while the table is paused. Without a journey the ball is taken to move one point a second without
      resting, which only matters to rows that use `ms`.
  Drawing.speed_at(place) -> percent of the table's own speed setting the file asks for there.
  Drawing.rests() -> [(place, ms)], in order.
  map_to_table(light, count, zero_deg, clockwise) -> what a table with that ring shows.
"""
import json, math, os, re, sys

MAX_LINE, MAX_LEDS = 255, 1024
FIRST = "#@ thrl: 1"
POINT_NUM = r"[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?"      # a track number, as .thr tools write them
CELL_NUM = r"(?:0|[1-9]\d*)(?:\.\d+)?"                          # a light number: no sign, no exponent
INFO = ("title", "by", "about", "license", "warning", "tags", "table")


class Bad(ValueError):
    pass


def split_tags(text):
    """The tags in the text of a `tags` line: no spaces round them, no empty ones, none twice (A to Z and a to z are the same)."""
    out = {}
    for t in text.split(","):
        t = t.strip(" \t")
        if t:
            out.setdefault(re.sub("[A-Z]", lambda m: m[0].lower(), t), t)
    return list(out.values())


def linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def split_cells(s):
    """Split a row or a field list on commas that are outside double quotes."""
    out, cur, quoted, i = [], "", False, 0
    while i < len(s):
        ch = s[i]
        if quoted and ch == "\\" and i + 1 < len(s):
            cur += s[i:i + 2]; i += 2; continue
        if ch == '"':
            quoted = not quoted
        if ch == "," and not quoted:
            out.append(cur); cur = ""
        else:
            cur += ch
        i += 1
    if quoted:
        raise Bad("has a quote that is never closed")
    out.append(cur)
    return [c.strip(" ") for c in out]


def unquote(c):
    if len(c) >= 2 and c[0] == '"' and c[-1] == '"':
        return re.sub(r"\\(.)", r"\1", c[1:-1])
    if c.startswith('"'):
        raise Bad(f"{c!r} has text after its closing quote")
    return c


def cell_num(c, lo, hi, what):
    if not re.fullmatch(CELL_NUM, c, re.A) or not lo <= float(c) <= hi:
        raise Bad(f"{what}: {c!r}, expected a number from {lo:g} to {hi:g}")
    return float(c)


def cell_color(c):
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", c, re.A):
        raise Bad(f"color: {c!r}, expected a colour such as #ff8000, or null")
    return tuple(linear(int(c[i:i + 2], 16) / 255) for i in (1, 3, 5))


def cell_leds(c, n):
    out = []
    words = [w for w in c.split(" ") if w]
    if not words:
        raise Bad("leds: is empty, expected all, a number, a range such as 0-9, or several separated by spaces")
    for w in words:
        if w == "all":
            out += range(n); continue
        m = re.fullmatch(r"(0|[1-9]\d{0,4})(?:-(0|[1-9]\d{0,4}))?", w, re.A)
        if not m:
            raise Bad(f"leds: {w!r}, expected all, a number, or a range such as 0-9")
        a = int(m[1]); b = int(m[2]) if m[2] is not None else a
        if max(a, b) >= n:
            raise Bad(f"leds: {w} is outside 0 to {n - 1}")
        out += range(a, b + 1) if a <= b else [*range(a, n), *range(b + 1)]
    return out


class Row:
    __slots__ = ("line", "point", "leds", "color", "level", "fade", "ms")


class BallRow:
    __slots__ = ("line", "point", "speed", "over", "rest")


MAX_MS = 600000


class Drawing:
    def __init__(self):
        self.points = []          # (theta, rho)
        self.rows = []            # valid rows, in file order, point made non-decreasing
        self.ball = []            # valid ball rows, the same way
        self.info = {}
        self.leds = None
        self.declared_points = None
        self.version_ok = False
        self.light_used = False   # False: a reader shows no light from this file
        self.problems = []        # (line, text) for the checker

    def tags(self):
        return split_tags(self.info.get("tags", ""))

    # ---- what the LEDs show -------------------------------------------------
    def light_at(self, place, journey=None):
        """Reference light (linear r, g, b, each 0 to 1) of every file LED. See the module text for `journey`."""
        if not self.light_used:
            return None
        last = len(self.points) - 1
        if journey is None:
            place = max(0.0, min(float(place), last)); journey = [(0.0, 0.0), (place * 1000.0, place)]
        journey = [(float(t), max(0.0, min(float(p), last))) for t, p in journey]
        now, place = journey[-1]

        def arrival(p):                      # play-clock time at which the ball first reached place p
            for i, (t, q) in enumerate(journey):
                if q >= p - 1e-9:
                    if i == 0 or q <= p + 1e-9:
                        return t
                    t0, q0 = journey[i - 1]
                    return t0 + (p - q0) / (q - q0) * (t - t0)
            return None

        n = self.leds
        # per LED and per property: start value, destination, kind of change, where or when it began, its length
        col = [[(0.0, 0.0, 0.0), (0.0, 0.0, 0.0), "pt", 0.0, 0.0] for _ in range(n)]     # every LED starts black ...
        lev = [[100.0, 100.0, "pt", 0.0, 0.0] for _ in range(n)]                         # ... at level 100

        def share(st, at, t):
            if st[4] <= 0:
                return 1.0                                          # a jump
            if st[2] == "ms":
                u = (t - st[3]) / st[4]                             # runs on the play clock, also after the last point
            else:
                if at >= last:
                    return 1.0                                      # the track has ended: the destination shows
                u = (at - st[3]) / st[4]
            return 1.0 if u >= 1 - 1e-9 else max(0.0, u)            # 7.123 + 1 must end exactly at 8.123

        def colour(st, at, t):
            u = share(st, at, t); return tuple(a + (b - a) * u for a, b in zip(st[0], st[1]))

        def level(st, at, t):
            u = share(st, at, t); return st[0] + (st[1] - st[0]) * u

        for r in self.rows:
            if r.point > place + 1e-9:
                break
            t = arrival(r.point)
            kind, begin, length = ("ms", t, r.ms) if r.ms is not None else ("pt", r.point, r.fade)
            for k in r.leds:
                dark = level(lev[k], r.point, t) <= 0
                if r.color is not None:
                    col[k] = [colour(col[k], r.point, t), r.color, kind, begin, 0.0 if dark else length]
                if r.level is not None:
                    lev[k] = [level(lev[k], r.point, t), r.level, kind, begin, length]
        out = []
        for k in range(n):
            c = colour(col[k], place, now); g = (level(lev[k], place, now) / 100) ** 2.2
            out.append(tuple(v * g for v in c))
        return out

    # ---- what the ball does -------------------------------------------------
    def speed_at(self, place):
        """Percent of the table's own speed setting that the file asks for at `place`."""
        st = [100.0, 100.0, 0.0, 0.0]                               # start, destination, where it began, length

        def value(at):
            if st[3] <= 0:
                return st[1]
            u = (at - st[2]) / st[3]; u = 1.0 if u >= 1 - 1e-9 else max(0.0, u)
            return st[0] + (st[1] - st[0]) * u

        for r in self.ball:
            if r.point > place + 1e-9:
                break
            if r.speed is not None:
                st = [value(r.point), r.speed, r.point, r.over]
        return value(place)

    def rests(self):
        """[(place, ms)] in order. A place has at most one rest: a second row resting there was ignored by parse()."""
        return [(r.point, r.rest) for r in self.ball if r.rest > 0]


def map_to_table(light, count, zero_deg=0.0, clockwise=False):
    """What a table shows whose `count` LEDs start at `zero_deg` of theta and run clockwise or not."""
    n = len(light); sign = -1 if clockwise else 1
    if count == n:                                   # one to one: turn the file's ring to the nearest whole LED
        shift = round(zero_deg * n / 360)
        return [light[(shift + sign * j) % n] for j in range(count)]
    out = []
    for j in range(count):
        centre = (zero_deg + sign * j * 360 / count) * n / 360        # in file-LED units
        lo, hi = centre - n / count / 2 + 0.5, centre + n / count / 2 + 0.5   # file LED k covers [k, k+1) here
        acc = [0.0, 0.0, 0.0]
        k = math.floor(lo)
        while k < hi:
            w = min(hi, k + 1) - max(lo, k)
            if w > 0:
                for i in range(3):
                    acc[i] += light[k % n][i] * w
            k += 1
        out.append(tuple(v / (hi - lo) for v in acc))
    return out


def parse(data):
    d = Drawing()
    note = lambda no, m: d.problems.append((no, m))
    lines = data.split(b"\n")
    if lines and lines[-1] == b"":
        lines.pop()
    if data.startswith(b"\xef\xbb\xbf"):
        note(1, "starts with a byte order mark; a reader does not see the first line as '#@ thrl: 1'")
    table = None          # None, "light", "ball" or "skip": what indented lines belong to
    cols = None
    ball_cols = None; ball_rows = []; ball_line = 0; ball_declared = None; ball_tables = 0
    seen = set()
    raw_rows = []
    declared_rows = None; header_line = 0
    light_tables = 0
    for no, raw in enumerate(lines, 1):
        if raw.endswith(b"\r"):
            raw = raw[:-1]
        if len(raw) > MAX_LINE:
            note(no, f"is {len(raw)} bytes, ignored; a line is at most {MAX_LINE}"); continue
        try:
            line = raw.decode("utf-8")
        except UnicodeDecodeError:
            note(no, "is not UTF-8, ignored"); continue
        if no == 1:
            d.version_ok = line == FIRST
            if not d.version_ok:
                note(1, f"first line is not {FIRST!r}: the track is drawn and all light is ignored")
            if line.startswith("#@"):
                continue
        if line.startswith("#@"):
            if not d.version_ok:
                continue
            if d.points:
                note(no, "light line after the first point, ignored; all '#@' lines come before the track"); continue
            if not line.startswith("#@ ") and line != "#@":
                note(no, "'#@' is not followed by one space, ignored"); continue
            s = line[3:].rstrip(" ")
            if not s:
                continue
            if s.startswith(" "):                                   # indented: a row of the table above
                if table == "light":
                    if not s.startswith("  ") or s.startswith("   "):
                        note(no, "row is not indented by exactly two spaces, ignored"); continue
                    raw_rows.append((no, s[2:]))
                elif table == "ball":
                    if not s.startswith("  ") or s.startswith("   "):
                        note(no, "row is not indented by exactly two spaces, ignored"); continue
                    ball_rows.append((no, s[2:]))
                elif table is None:
                    note(no, "indented, but not under a table; ignored")
                continue
            table = None
            m = re.fullmatch(r'([A-Za-z_][A-Za-z0-9_.]*)\[([^\]]*)\](?:\{(.*)\})?:(.*)', s)
            if m:
                name = m[1]
                if name == "ball":
                    table = "skip"; ball_tables += 1
                    if ball_tables > 1:
                        note(no, "a second ball table, ignored; only the first is used"); continue
                    if m[3] is None or m[4].strip(" "):
                        note(no, "ball heading must look like ball[N]{point,speed,over,rest}: ; table ignored"); continue
                    try:
                        names = [unquote(c) for c in split_cells(m[3])]
                    except Bad as e:
                        note(no, f"ball heading {e}; table ignored"); continue
                    if len(set(names)) != len(names) or "" in names:
                        note(no, "ball heading names a column twice or leaves one empty; table ignored"); continue
                    if "point" not in names:
                        note(no, "ball heading lacks point; table ignored"); continue
                    ball_cols = names; table = "ball"; ball_line = no
                    ball_declared = int(m[2]) if re.fullmatch(r"0|[1-9]\d*", m[2], re.A) else None
                    if ball_declared is None:
                        note(no, f"row count {m[2]!r} is not a whole number")
                    continue
                if name != "light":
                    table = "skip"; continue
                light_tables += 1
                if light_tables > 1:
                    note(no, "a second light table, ignored; only the first is used"); table = "skip"; continue
                table = "skip"                                      # until the heading proves good
                if m[3] is None or m[4].strip(" "):
                    note(no, "light heading must look like light[N]{point,leds,color,level,fade}: ; table ignored"); continue
                try:
                    names = [unquote(c) for c in split_cells(m[3])]
                except Bad as e:
                    note(no, f"light heading {e}; table ignored"); continue
                if len(set(names)) != len(names) or "" in names:
                    note(no, "light heading names a column twice or leaves one empty; table ignored"); continue
                if "point" not in names or "leds" not in names:
                    note(no, "light heading lacks point or leds; table ignored"); continue
                cols = names; table = "light"; header_line = no
                declared_rows = int(m[2]) if re.fullmatch(r"0|[1-9]\d*", m[2], re.A) else None
                if declared_rows is None:
                    note(no, f"row count {m[2]!r} is not a whole number")
                continue
            k, colon, v = s.partition(":")
            if not colon:
                note(no, f"{s[:40]!r} is neither 'key: value' nor a table heading, ignored"); continue
            v = v.strip(" ")
            if not v:
                table = "skip"; continue                            # a nested block from a later version
            if k in seen:
                note(no, f"{k} is given twice; the first is used"); continue
            seen.add(k)
            try:
                v = unquote(v)
            except Bad as e:
                note(no, f"{k}: {e}; ignored"); continue
            if k == "leds":
                if re.fullmatch(r"[1-9]\d{0,3}", v, re.A) and int(v) <= MAX_LEDS:
                    d.leds = int(v)
                else:
                    note(no, f"leds: {v!r}, expected a whole number from 1 to {MAX_LEDS}; all light is ignored")
            elif k == "points":
                if re.fullmatch(r"0|[1-9]\d{0,8}", v, re.A):
                    d.declared_points = int(v)
                else:
                    note(no, f"points: {v!r}, expected a whole number; ignored")
            elif k in INFO:
                d.info[k] = v
            elif k == "shape":
                d.info[k] = v
            elif k == "thrl":
                note(no, "thrl is only valid on the first line, ignored")
            continue
        if line.lstrip(" \t").startswith("#"):
            continue
        w = line.replace("\t", " ").split(" "); w = [x for x in w if x]
        if not w:
            continue
        if len(w) != 2 or not all(re.fullmatch(POINT_NUM, x, re.A) for x in w):
            note(no, "is not a point (two numbers), ignored; it does not count as a point"); continue
        t, r = float(w[0]), float(w[1])
        if not (math.isfinite(t) and math.isfinite(r)):
            note(no, "is not a point (number too large), ignored"); continue
        if not 0 <= r <= 1:
            note(no, f"rho {w[1]} is outside 0 to 1; a reader uses {min(1.0, max(0.0, r)):g}")
        d.points.append((t, min(1.0, max(0.0, r))))

    if len(d.points) < 2:
        note(0, f"has {len(d.points)} point(s); a drawing needs at least two")
    if not d.version_ok:
        return d
    last = len(d.points) - 1
    mismatch = d.declared_points is not None and d.declared_points != len(d.points)
    where = header_line or ball_line
    if cols is not None or ball_cols is not None:
        if d.declared_points is None:
            note(where, "no 'points:' line; add one so a changed or cut-off track is noticed")
        elif mismatch:
            note(where, f"points: {d.declared_points}, but the track has {len(d.points)}; all light and the ball table are ignored")

    def decimals(no, g, names):
        for name in names:
            v = g.get(name, "")
            if "." in v and len(v.split(".")[1]) > 3:
                note(no, f"{name} {v} has more than 3 decimal places")

    # ---- the ball table: needs no leds line ----
    if ball_cols is not None and not mismatch and last >= 1:
        if ball_declared is not None and ball_declared != len(ball_rows):
            note(ball_line, f"ball[{ball_declared}] but there are {len(ball_rows)} rows; a reader uses every row")
        at = 0.0
        for no, body in ball_rows:
            try:
                cells = [unquote(c) for c in split_cells(body)]
                if len(cells) != len(ball_cols):
                    raise Bad(f"has {len(cells)} cells, expected {len(ball_cols)}: {','.join(ball_cols)}")
                g = dict(zip(ball_cols, cells))
                r = BallRow(); r.line = no
                r.point = cell_num(g["point"], 0, last, "point")
                sp = g.get("speed", "null"); ov = g.get("over", "0"); rs = g.get("rest", "0")
                r.speed = None if sp == "null" else cell_num(sp, 1, 100, "speed")
                r.over = 0.0 if ov == "null" else cell_num(ov, 0, 1e9, "over")
                r.rest = 0.0 if rs == "null" else cell_num(rs, 0, MAX_MS, "rest")
            except Bad as e:
                note(no, f"row ignored: {e}"); continue
            decimals(no, g, ("point", "over", "speed", "rest"))
            if r.speed is None and r.rest == 0:
                note(no, "row changes nothing: speed is null or absent and there is no rest")
            if r.point < at:
                note(no, f"row is out of order (point {r.point:g} after {at:g}); a reader applies it at {at:g}")
                r.point = at
            at = r.point
            if r.rest > 0 and any(q.rest > 0 and abs(q.point - r.point) < 1e-9 for q in d.ball):
                note(no, f"row ignored: there is already a rest at {r.point:g}; one place takes one rest")
                continue
            d.ball.append(r)

    # ---- the light table ----
    if cols is None:
        return d                                                    # no light table: the table's light is left alone
    ok = not mismatch
    if d.leds is None:
        if "leds" not in seen:
            note(header_line, "there is a light table but no 'leds:' line; all light is ignored")
        ok = False
    if d.info.get("shape", "ring") != "ring":
        note(header_line, f"shape {d.info['shape']!r} is not known to version 1; all light is ignored"); ok = False
    if declared_rows is not None and declared_rows != len(raw_rows):
        note(header_line, f"light[{declared_rows}] but there are {len(raw_rows)} rows; a reader uses every row")
    if not ok:
        return d
    at = 0.0
    for no, body in raw_rows:
        try:
            cells = [unquote(c) for c in split_cells(body)]         # any cell may be in quotes
            if len(cells) != len(cols):
                raise Bad(f"has {len(cells)} cells, expected {len(cols)}: {','.join(cols)}")
            g = dict(zip(cols, cells))
            r = Row(); r.line = no
            r.point = cell_num(g["point"], 0, last, "point")
            r.leds = cell_leds(g["leds"], d.leds)
            c = g.get("color", "null"); lv = g.get("level", "null"); f = g.get("fade", "0"); ms = g.get("ms", "null")
            r.color = None if c == "null" else cell_color(c)
            r.level = None if lv == "null" else cell_num(lv, 0, 100, "level")
            r.fade = 0.0 if f == "null" else cell_num(f, 0, 1e9, "fade")
            r.ms = None if ms == "null" else cell_num(ms, 0, MAX_MS, "ms")
        except Bad as e:
            note(no, f"row ignored: {e}"); continue
        decimals(no, g, ("point", "fade", "ms"))
        if r.color is None and r.level is None:
            note(no, "row changes nothing: color and level are both null or absent")
        if r.point < at:
            note(no, f"row is out of order (point {r.point:g} after {at:g}); a reader applies it at {at:g}")
            r.point = at
        at = r.point
        if r.ms is None and r.point + r.fade > last and r.fade > 0:
            note(no, f"fade runs past the last point ({last}); the table shows the destination when the track ends")
        d.rows.append(r)
    d.light_used = True
    return d


# ---- command line -----------------------------------------------------------
def _check(paths):
    bad = False
    for p in paths:
        d = parse(open(p, "rb").read())
        for no, m in d.problems:
            bad = True; print(f"{p}:{no}: {m}" if no else f"{p}: {m}")
        if not d.problems:
            print(f"{p}: ok, {len(d.points)} points, {len(d.rows)} light rows")
    return 1 if bad else 0


def _vectors(folder):
    tests = json.load(open(os.path.join(folder, "vectors.json")))["tests"]
    fails = 0
    for t in tests:
        d = parse(open(os.path.join(folder, t["file"]), "rb").read()); errs = []
        if d.light_used != t["light_used"]:
            errs.append(f"light_used {d.light_used}, expected {t['light_used']}")
        if len(d.points) != t["points"]:
            errs.append(f"{len(d.points)} points, expected {t['points']}")
        if bool(d.problems) != t["problems"]:
            errs.append(f"checker {'reports' if d.problems else 'reports no'} problems, expected the opposite")
        for k, v in t.get("info", {}).items():
            if d.info.get(k) != v:
                errs.append(f"{k}: {d.info.get(k)!r}, expected {v!r}")
        if "tags" in t and d.tags() != t["tags"]:
            errs.append(f"tags {d.tags()}, expected {t['tags']}")
        for want in t.get("speed", []):
            got = d.speed_at(want["at"])
            if abs(got - want["is"]) > 0.005:
                errs.append(f"speed at {want['at']}: {got:g}, expected {want['is']}")
        if "rests" in t and [[a, b] for a, b in d.rests()] != t["rests"]:
            errs.append(f"rests {d.rests()}, expected {t['rests']}")
        for want in t.get("light", []):
            got = d.light_at(want.get("at"), want.get("journey"))
            if "table" in want:
                tb = want["table"]; got = map_to_table(got, tb["count"], tb.get("zero", 0), tb.get("clockwise", False))
            for k, rgb in want["leds"].items():
                if any(abs(a - b) > 0.005 for a, b in zip(got[int(k)], rgb)):
                    errs.append(f"at {want.get('at', want.get('journey'))} LED {k}: {[round(v, 4) for v in got[int(k)]]}, expected {rgb}")
        fails += bool(errs)
        print(("FAIL " if errs else "pass ") + t["file"] + ("".join("\n     " + e for e in errs)))
    print(f"{len(tests) - fails} of {len(tests)} pass")
    return 1 if fails else 0


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) >= 2 and a[0] == "check":
        sys.exit(_check(a[1:]))
    if len(a) == 3 and a[0] == "light":
        d = parse(open(a[1], "rb").read()); L = d.light_at(float(a[2]))
        print(json.dumps(None if L is None else [[round(v, 4) for v in c] for c in L])); sys.exit(0)
    if len(a) == 2 and a[0] == "ball":
        d = parse(open(a[1], "rb").read())
        print(json.dumps(dict(speed=[dict(point=r.point, speed=r.speed, over=r.over) for r in d.ball if r.speed is not None],
                              rests=d.rests()))); sys.exit(0)
    if len(a) == 2 and a[0] == "vectors":
        sys.exit(_vectors(a[1]))
    print(__doc__); sys.exit(2)
