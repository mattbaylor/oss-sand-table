# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Writes the example files."""
import math
P = math.pi
def w(name, lines): open(__file__.rsplit("/", 1)[0] + "/" + name if "/" in __file__ else name, "w").write("\n".join(lines) + "\n")
def pts(f, n, a=0): return [f"{t:.5f} {r:.5f}" for t, r in (f(i / n) for i in range(a, n + 1))]
w("dawn-spiral.thrl", ["#@ thrl 1", "#@ title Dawn spiral", "#@ about A spiral lit warm from one side; the sun crosses while it is drawn",
  "#@ ring color=#102040 bright=0.25", "#@ arc1 dir=0 width=80 color=#ff5010 bright=0 ", "#@ arc1 bright=0.8 fade=3s", "0 0", "#@ arc1 dir=180 color=#ffd090 fade=40r"]
  + pts(lambda u: (u * 40 * P, u), 800, 1) + ["#@ wait 2s", "#@ arc1 color=#ff3008 bright=0.5 fade=4s"])
petal = lambda u: (2 * P + u * 2 * P, .55 + .4 * math.sin(6 * u * 2 * P))
w("two-suns.thrl", ["#@ thrl 1", "#@ title Two suns", "#@ about Warm and cool light from opposite sides, then they trade places",
  "#@ arc1 dir=45 width=120 color=#ff7000 bright=0.7 fade=2s", "#@ arc2 dir=225 width=120 color=#0050ff bright=0.7 fade=2s"]
  + pts(lambda u: (u * 2 * P, u * .55), 60) + pts(petal, 360, 1)
  + ["#@ arc1 dir=225 fade=6r", "#@ arc2 dir=405 fade=6r"] + pts(lambda u: (4 * P + u * 10 * P, .55 + .4 * u), 200, 1))
w("comet.thrl", ["#@ thrl 1", "#@ title Comet", "#@ about A narrow light trails the ball; it slows for the last turn",
  "#@ ring color=#080018", "#@ arc1 dir=ball width=40 color=#c0e0ff bright=0.8", "#@ arc2 dir=ball-30 width=90 color=#4020ff bright=0.4"]
  + pts(lambda u: (u * 16 * P, .1 + .85 * abs(math.sin(u * 5 * P))), 700) + ["#@ speed 0.4", "#@ arc1 dir=ball+180 fade=3r"]
  + pts(lambda u: ((16 + 2 * u) * P, .1 + .85 * u), 60, 1))
