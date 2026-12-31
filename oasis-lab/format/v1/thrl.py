#!/usr/bin/env python3
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Reference reader for THRL 1 (see THRL.md). No dependencies.
  thrl.py check FILE...            report every problem; exit 1 if there are any
  thrl.py preview FILE OUT.html    see the light move over the sand"""
import json, math, re, sys
NUM = r"[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?"
LIGHTS = ("ring", "arc1", "arc2", "arc3", "arc4")
DEFAULT = dict(color=(1., 1., 1.), bright=1., dir=(False, 0.), width=90., soft=1.)
INFO = ("title", "by", "about", "license")
class Bad(ValueError): pass

def num(s, lo=-math.inf, hi=math.inf):
    if not re.fullmatch(NUM, s, re.A): raise Bad(f"{s!r} is not a number")
    v = float(s)
    if not math.isfinite(v) or not lo <= v <= hi: raise Bad(f"{s} is outside {lo:g} to {hi:g}")
    return v
def linear(c): return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
def setting(k, v):
    if k == "color":
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", v): raise Bad(f"color {v!r} is not #rrggbb")
        return tuple(linear(int(v[i:i + 2], 16) / 255) for i in (1, 3, 5))
    if k == "bright" or k == "soft": return num(v, 0, 1)
    if k == "width": return num(v, 1, 360)
    if k == "fade":
        if v[-1:] not in ("s", "r"): raise Bad(f"fade {v!r} needs s or r")
        return num(v[:-1], 0, 10000), v[-1]
    if v.startswith("ball"):
        if v == "ball": return True, 0.
        if v[4] not in "+-": raise Bad(f"dir {v!r}")
        return True, num(v[4:], -36000, 36000)
    return False, num(v, -36000, 36000)

def parse(data):
    """-> (items, info, problems). items: ('point', theta, rho) ('light', name, {setting: value}) ('speed', n) ('wait', n)"""
    items, info, problems, known = [], {}, [], False
    for n, raw in enumerate(data.split(b"\n"), 1):
        if raw.endswith(b"\r"): raw = raw[:-1]
        def note(m): problems.append(f"line {n}: {m}")
        if len(raw) > 200: note("longer than 200 bytes, ignored"); continue
        try: line = raw.decode()
        except UnicodeDecodeError: note("not UTF-8"); line = raw.decode("latin-1")
        w = [x for x in re.split(r"[ \t]+", line) if x]
        if n == 1:
            known = w == ["#@", "thrl", "1"]
            if not known: note("first line is not '#@ thrl 1': only the points are used")
            if w[:2] == ["#@", "thrl"]: continue
        if not w: continue
        if w[0][0] != "#":
            try:
                if len(w) != 2: raise Bad("a point is two numbers")
                th, rho = num(w[0], -20000, 20000), num(w[1])
                if not 0 <= rho <= 1: note(f"rho {rho:g} is outside 0 to 1"); rho = min(1., max(0., rho))
                items.append(("point", th, rho))
            except Bad as e: note(f"{e}, ignored")
            continue
        if w[0] != "#@" or not known: continue
        try:
            if len(w) < 2: raise Bad("empty directive")
            d = w[1]
            if d in LIGHTS:
                got = {}
                for x in w[2:]:
                    k, eq, v = x.partition("=")
                    if not eq: raise Bad(f"{x!r} has no '='")
                    if k not in ("color", "bright", "fade") and not (k in ("dir", "width", "soft") and d != "ring"):
                        note(f"unknown setting {k!r}, ignored"); continue
                    if k in got: raise Bad(f"{k} given twice")
                    got[k] = setting(k, v)
                if not set(got) - {"fade"}: raise Bad("changes nothing")
                items.append(("light", d, got))
            elif d == "speed" and len(w) == 3: items.append(("speed", num(w[2], .1, 1)))
            elif d == "wait" and len(w) == 3 and w[2][-1] == "s": items.append(("wait", num(w[2][:-1], 0, 60)))
            elif d in INFO: info[d] = line.strip(" \t")[2:].strip(" \t")[len(d):].strip(" \t")
            elif d in ("speed", "wait"): raise Bad(f"bad {d}")
            else: raise Bad(f"directive {d!r} not known here")
        except Bad as e: note(f"{e}, ignored")
    pts = 0; recent = []
    for it in items:
        pts += it[0] == "point"
        if it[0] == "light":
            recent = [p for p in recent if p > pts - 64] + [pts]
            if len(recent) == 65: problems.append(f"near point {pts}: over 64 light lines within 64 points")
    if pts < 2: problems.append("a drawing needs at least two points")
    return items, info, problems

def step(a, b): return math.hypot((a[1] + b[1]) / 2 * (b[0] - a[0]), b[1] - a[1])

class Scene:
    """The five lights. now = seconds, s = table radii travelled, ball = theta in degrees (not wrapped)."""
    def __init__(self): self.l = {}
    def value(self, name, k, now, s, ball):
        a, b, start, length, unit = self.l[name][k]
        u = 1. if length <= 0 else min(1., max(0., ((now if unit == "s" else s) - start) / length))
        if k == "color": return tuple(x + (y - x) * u for x, y in zip(a, b))
        if k == "dir": b = b[1] + (ball if b[0] else 0)
        return b if u >= 1 else a + (b - a) * u
    def apply(self, name, got, now, s, ball):
        length, unit = got.get("fade", (0., "s")); t = now if unit == "s" else s
        new = {k: v for k, v in got.items() if k != "fade"}
        if name not in self.l:
            self.l[name] = {k: [0. if k in ("dir", "bright") else v, v, t, 0., "s"] for k, v in DEFAULT.items()}
            self.l[name]["bright"][1] = 0.
            new = {**DEFAULT, **new}
        cur = {k: self.value(name, k, now, s, ball) for k in DEFAULT}
        dark = cur["bright"] <= 0 and self.l[name]["bright"][1] <= 0
        for k, v in new.items():
            a = cur[k]
            if k == "dir" and (v[0] or self.l[name][k][1][0]):       # to or from the ball: the shorter way
                a = (v[1] + (ball if v[0] else 0)) - math.remainder(v[1] + (ball if v[0] else 0) - a, 360)
            self.l[name][k] = [a, v, t, 0. if dark and k != "bright" else length, unit]
    def at(self, x, now, s, ball):
        out = [0., 0., 0.]
        for name in self.l:
            v = {k: self.value(name, k, now, s, ball) for k in DEFAULT}; w = 1.
            if name != "ring":
                d = abs(math.remainder(x - v["dir"], 360)); h = v["width"] / 2; e = h * v["soft"]
                w = 1. if d <= h - e else 0. if d >= h else (h - d) / e
            for i in range(3): out[i] += v["color"][i] * v["bright"] * w
        return [min(1., c) for c in out]

def play(items, speed=.3, dt=.1, tail=3.):
    """Yield (now, theta, rho, s, scene) as an ideal table would. speed = table radii per second."""
    sc, now, s, k, at = Scene(), 0., 0., 1., None
    for it in items:
        ball = math.degrees(at[0]) if at else 0.
        if it[0] == "light": sc.apply(it[1], it[2], now, s, ball)
        elif it[0] == "speed": k = it[1]
        elif it[0] == "wait":
            end = now + it[1]
            while now < end - 1e-9:
                if at: yield now, *at, s, sc
                now = min(end, now + dt)
        else:
            to = it[1:]
            if at:
                d = step(at, to); n = max(1, math.ceil(d / (speed * k * dt)), math.ceil(abs(to[0] - at[0]) / .2)); s0, t0 = s, now
                for i in range(n):
                    u = i / n; now, s = t0 + d / (speed * k) * u, s0 + d * u
                    yield now, at[0] + (to[0] - at[0]) * u, at[1] + (to[1] - at[1]) * u, s, sc
                now, s = t0 + d / (speed * k), s0 + d
            at = to
    end = now + tail
    while at and now <= end: yield now, *at, s, sc; now += dt

if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "check":
        bad = 0
        for f in sys.argv[2:]:
            items, info, p = parse(open(f, "rb").read()); bad += bool(p)
            pts = [i[1:] for i in items if i[0] == "point"]
            print(f"{f}: {info.get('title', '(no title)')}, {len(pts)} points, {sum(map(step, pts, pts[1:])):.1f} r, "
                  f"{sum(i[0] == 'light' for i in items)} light lines, " + ("ok" if not p else f"{len(p)} problem(s)"))
            for m in p: print("  " + m)
        sys.exit(bool(bad))
    elif len(sys.argv) == 4 and sys.argv[1] == "preview":
        import os; import preview
        preview.write(sys.argv[2], sys.argv[3])
    else: sys.exit(__doc__)
