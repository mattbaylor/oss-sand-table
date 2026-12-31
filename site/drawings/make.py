# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Writes the website's drawings into public/drawings. Each is a formula with a light of its own, so nobody else's art is in them.

    python3 drawings/make.py        from the site folder
"""
import colorsys
import json
import math
from pathlib import Path
OUT = Path(__file__).parent.parent / "public" / "drawings"
EXT = json.loads((Path(__file__).parent.parent / "site.json").read_text())["extension"]
P, LEDS = math.pi, 43
sin, cos = math.sin, math.cos


def ring(center, width, bright, dim):
    """A level for every LED: bright around one direction in degrees, dim everywhere else."""
    out = []
    for k in range(LEDS):
        d = abs((k * 360 / LEDS - center + 180) % 360 - 180)
        out.append(round((dim + (bright - dim) * math.exp(-(d / width) ** 2)) / 5) * 5)
    return out


def names(leds):
    """[0, 1, 2, 7] as the format writes it: 0-2 7"""
    if len(leds) == LEDS: return "all"
    runs = []
    for k in leds:
        if runs and runs[-1][1] == k - 1: runs[-1][1] = k
        else: runs.append([k, k])
    return " ".join(f"{a}-{b}" if a != b else f"{a}" for a, b in runs)


def rows(point, fade, levels, colors, was=None):
    """The rows that take the ring from `was` to these levels and colors, one for each group of LEDs that change alike."""
    groups = {}
    for k in range(LEDS):
        now = (colors[k], levels[k])
        if was is None or was[k] != now: groups.setdefault(now, []).append(k)
    return [f'{point},{names(v)},"{c}",{l},{fade}' for (c, l), v in groups.items()], [(colors[k], levels[k]) for k in range(LEDS)]


def write(name, title, about, tags, track, light, ball=()):
    n = len(track)
    head = ["#@ thrl: 1", f"#@ title: {title}", "#@ by: thrl.ing", f'#@ about: "{about}"', f"#@ tags: {tags}", "#@ license: CC-BY-4.0", f"#@ leds: {LEDS}", f"#@ points: {n}",
            f"#@ light[{len(light)}]{{point,leds,color,level,fade}}:", *[f"#@   {r}" for r in light]]
    if ball: head += [f"#@ ball[{len(ball)}]{{point,speed,over,rest}}:", *[f"#@   {r}" for r in ball]]
    (OUT / f"{name}.{EXT}").write_text("\n".join(head + [f"{t:.4f} {r:.4f}" for t, r in track]) + "\n")
    print(name, n, "points,", len(light), "light rows")


def travel(n, steps, center, width, bright, dim, warm, cool, near=60):
    """A lamp that goes round while the drawing grows. `center` gives its direction for each step; LEDs near it are warm, the rest cool."""
    light, was = [], None
    for s in range(steps + 1):
        c = center(s / steps)
        color = [warm if abs((k * 360 / LEDS - c + 180) % 360 - 180) < near else cool for k in range(LEDS)]
        start = 0 if s == 0 else round((s - 1) * (n - 1) / steps)
        r, was = rows(start, 0 if s == 0 else round((n - 1) / steps) - 1, ring(c, width, bright, dim), color, was)
        light += r
    return light


# Comet wipe: a tight spiral that levels the sand. The LED beside the ball lights up just before the ball arrives, in a color that
# slowly turns, and fades behind it. From the project's first days on a real table.
pitch, reach, per = 4.5, 95.4, 72
n = int(reach / pitch * per); wipe = [(2 * P * i / per, min(1, i / n)) for i in range(n + 1)]
wipe += [(wipe[-1][0] + 2 * P * i / per, 1) for i in range(1, per + 1)]                       # once around the rim
step = per / LEDS; lead, tail = 2.5 * step, round(per * .55, 1); glow = []
for k in range(int((len(wipe) - 1) / step) + 1):
    at = k * step; up = max(0, at - lead); c = "#%02x%02x%02x" % tuple(round(255 * v) for v in colorsys.hsv_to_rgb(at / per / 7 % 1, 1, 1))
    glow += [(round(up, 2), f'{k % LEDS},"{c}",100,{round(at - up, 2)}'), (round(at, 2), f"{k % LEDS},null,0,{min(tail, round(len(wipe) - 1 - round(at, 2), 2))}")]
write("comet-wipe", "Comet wipe", "A tight spiral that levels the sand, with a comet of light beside the ball", "wipe, spiral, comet", wipe,
      ['0,all,"#000000",0,0'] + [f"{a},{r}" for a, r in sorted(glow, key=lambda g: g[0])])

# Tide: a spiral whose turns lean on each other like ripples on a beach.
turns, n = 44, 5200
tide = []
for i in range(n):
    u = i / (n - 1); t = u * turns * 2 * P; r = .035 + .945 * u
    tide.append((t, min(1, r + .032 * sin(3 * t + 9 * r) * sin(P * min(1, r * 1.05)) + .016 * sin(5 * t - 14 * r) * r * (1 - r) * 4)))
write("tide", "Tide", "A spiral with ripples in it, lit by a sun that keeps going around", "spiral, calm, wipe", tide,
      travel(n, 72, lambda u: 60 + 6 * 360 * u, 50, 100, 25, "#ff8a1c", "#2f3dff"))

# Lace: rings of petals, each turned a little from the one inside it.
layers, per = 15, 340
flower = []
for j in range(layers):
    for i in range(per):
        u = (j + i / per) / layers; t = (j + i / per) * 2 * P; size = .06 + .90 * u
        petal = abs(cos(6 * (t + .42 * 2 * P / 12 * (j + i / per)))) ** .7
        flower.append((t, min(1, size * (.70 + .34 * petal))))
write("lace", "Lace", "Rings of petals, each turned a little from the one inside it", "flower, spiral, warm", flower,
      travel(len(flower), 60, lambda u: 300 - 5 * 360 * u, 55, 100, 35, "#ffc21a", "#ff1f6e", 70))

# Orbits: one circle, drawn again and again while its center goes around the table.
loops, per, big, off = 60, 110, .53, .43
orbit = []
last = 0
for i in range(loops * per + 1):
    a = i / per * 2 * P; c = a / loops
    x, y = off * cos(c) + big * cos(a), off * sin(c) + big * sin(a)
    t = math.atan2(y, x); t = last + math.remainder(t - last, 2 * P); last = t
    orbit.append((t, min(1, math.hypot(x, y))))
write("orbits", "Orbits", "One circle, drawn sixty times while its center travels around the table", "circles, geometric", orbit,
      travel(len(orbit), 72, lambda u: 180 + 6 * 360 * u, 46, 100, 30, "#38e8ff", "#7a1fff"))

# Dunes: lines from side to side, pushed up where the hills are.
hill = lambda x, y: .15 * math.exp(-((x + .28) ** 2 / .05 + (y - .1) ** 2 / .16)) + .19 * math.exp(-((x - .3) ** 2 / .07 + (y + .22) ** 2 / .12)) + .012 * sin(9 * x + 5 * y)
lines, steps, xy = 46, 90, []
for j in range(lines):
    y0 = -.93 + 1.80 * j / (lines - 1); w = math.sqrt(max(0, .965 ** 2 - y0 * y0))
    for i in range(steps + 1):
        x = (-w + 2 * w * i / steps) * (1 if j % 2 == 0 else -1); y = y0 + hill(x, y0) * min(1, 6 * (1 - abs(x) / w)) if w else y0
        m = math.hypot(x, y); xy.append((x, y) if m <= .985 else (x * .985 / m, y * .985 / m))
dunes, last = [], None
for x, y in xy:                              # theta 0 is the top of the picture, so up is theta 0 and left is theta 90
    t = math.atan2(-x, y); t = t if last is None else last + math.remainder(t - last, 2 * P); last = t
    dunes.append((t, math.hypot(x, y)))
write("dunes", "Dunes", "Lines from side to side that climb over two hills, while a low sun swings from side to side", "landscape, lines", dunes,
      travel(len(dunes), 48, lambda u: 95 * cos(4 * P * u), 48, 100, 25, "#ff6a1a", "#3f2cff", 55))

# Dawn: short, with few light rows, to be read beside the picture.
n = 900
dawn = [(i / (n - 1) * 15 * 2 * P, .05 + .92 * i / (n - 1) + .03 * sin(8 * i / (n - 1) * 15 * 2 * P) * (i / (n - 1))) for i in range(n)]
write("dawn", "Dawn", "Night turns into morning from one side", "spiral, short", [(t, min(1, r)) for t, r in dawn],
      ['0,all,"#2438a8",55,0', '150,38-5,"#ff6a2a",95,150', '330,6-11 32-37,"#ff4f7a",80,150', '520,38-5,"#ffc060",100,160', '680,all,"#ffd9a0",80,200'],
      ['520,45,40,0', '680,100,60,0'])
