# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Writes vectors.json from the reference reader. Each file's light lines are applied in order at `apply` = [seconds,
distance, ball degrees]; each `read` row is [seconds, distance, ball degrees, LED angle, red, green, blue], linear 0 to 1."""
import json, os, thrl
H = "#@ thrl 1\n"; P = "0 0\n1 1\n"
C = {"plain file has no light": P + "#@ ring bright=1\n", "newer version has no light": "#@ thrl 2\n#@ ring bright=1\n" + P,
 "ring, defaults": H + "#@ ring color=#ff8000\n" + P, "arc edge, soft": H + "#@ arc1 dir=90 width=120\n" + P,
 "arc edge, half soft": H + "#@ arc1 dir=-170 width=60 soft=0.5\n" + P, "arc edge, hard": H + "#@ arc1 dir=30 width=40 soft=0\n" + P,
 "whole ring as an arc": H + "#@ arc1 width=360 soft=0\n" + P, "fade in seconds": H + "#@ ring color=#ff0000 fade=2s\n" + P + "#@ ring color=#0000ff fade=2s\n",
 "fade by distance": H + "#@ ring bright=0.2\n" + P + "#@ ring bright=1 fade=4r\n", "full turn": H + "#@ arc1 dir=0 width=90\n" + P + "#@ arc1 dir=360 fade=4s\n",
 "long way back": H + "#@ arc1 dir=350\n" + P + "#@ arc1 dir=10 fade=4s\n", "follows the ball": H + "#@ arc1 dir=ball-30\n" + P, "ball to fixed": H + "#@ arc1 dir=ball\n" + P + "#@ arc1 dir=20 fade=2s\n",
 "one fade joins another": H + "#@ ring color=#ff0000\n" + P + "#@ ring color=#00ff00 fade=6s\n#@ ring bright=0.1 fade=2s\n",
 "dark light moves at once": H + "#@ arc1 dir=0 bright=0\n" + P + "#@ arc1 dir=180 bright=1 fade=2s\n", "five lights, limited": H + "#@ ring\n#@ arc1 color=#ff0000\n#@ arc2 dir=20\n#@ arc3 dir=90 color=#00ff00 bright=.3\n#@ arc4 dir=ball+180\n" + P,
 "mistakes": H + "#@ ring bright=2\n#@ ring glow=1 bright=0.5\n#@ ring dir=5\n#@ ring bright=0.1 bright=0.2\n#@ sparkle\n" + P}
out = []
for name, f in C.items():
    items, _, _ = thrl.parse(f.encode()); sc = thrl.Scene(); L = [i for i in items if i[0] == "light"]; a = []; now = s = 0.; ball = 350.
    for n, it in enumerate(L):
        sc.apply(it[1], it[2], now, s, ball); r = []
        if n + 1 == len(L) or L[n + 1][1] == it[1] and "joins" not in name:
            a0 = [now, s, ball]
            for _ in range(4):
                for x in (0, 20, 65, 90, 180, -120): r.append([now, s, ball, x] + [round(c, 5) for c in sc.at(x, now, s, ball)])
                now += .75; s += 1.25; ball += 25
        else: a0 = [now, s, ball]
        a.append(dict(apply=a0, read=r))
    out.append(dict(name=name, file=f, lights=a))
json.dump(out, open(os.path.dirname(os.path.abspath(__file__)) + "/vectors.json", "w"), indent=0); print(len(out), "cases")
