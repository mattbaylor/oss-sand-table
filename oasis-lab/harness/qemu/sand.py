# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Turn a harness trace into the ball's path, as SVG.   sand.py <trace.jsonl> <out.svg>
A joint turn is 10240 full steps; WillyGarage measured 10237. 5:1 to each joint, two equal links of 49.2, and the elbow belt running over the
shoulder, so the elbow motor must turn 1/5 as far to hold its angle. The pose at
the end of homing is taken as arm folded, ball at the centre (checked by the path
staying inside the table). Rotation of the whole picture is arbitrary."""
import math, re, sys
REV, COUPLE, LINK = 10240.0, 0.2, 49.2
rx = re.compile(r'"t":(\d+),"dev":"ledc".*"p0":(-?[\d.]+),"p1":(-?[\d.]+)')
def path(fn, home=None, gap=4.0):
    """[(t, x, y, r)], one point per gap full steps, from the end of homing on."""
    pts, last = [], None
    for line in open(fn):
        m = rx.search(line)
        if not m: continue
        t, a, b = int(m[1]) / 1e9, float(m[2]), float(m[3])
        if last and abs(a - last[1]) < gap and abs(b - last[2]) < gap: continue
        last = (t, a, b); pts.append(last)
    if home is None:                    # the last homing move raises motor 0 by one full turn
        i = max(range(len(pts)), key=lambda k: pts[k][1] if pts[k][0] < pts[0][0] + 60 else -1e9)
        home = (pts[i][1], pts[i][2])
        pts = pts[i:]
    out = []
    for t, a, b in pts:
        da, db = a - home[0], b - home[1]
        s = da / REV * 2 * math.pi; e = math.pi + (db - COUPLE * da) / REV * 2 * math.pi
        x = LINK * (math.cos(s) + math.cos(s + e)); y = LINK * (math.sin(s) + math.sin(s + e))
        out.append((t, x, y, math.hypot(x, y)))
    return home, out
def svg(pts, fn):
    R = 2 * LINK; d = "M" + "L".join(f"{x:.2f} {-y:.2f}" for _, x, y, _ in pts)
    open(fn, "w").write(f'<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900" viewBox="{-R-4} {-R-4} {2*R+8} {2*R+8}">'
        f'<rect x="{-R-4}" y="{-R-4}" width="{2*R+8}" height="{2*R+8}" fill="#2b2622"/><circle r="{R+2}" fill="#d9c7a3"/>'
        f'<path d="{d}" fill="none" stroke="#7a5f3a" stroke-width=".7" stroke-linejoin="round"/>'
        f'<circle cx="{pts[-1][1]:.2f}" cy="{-pts[-1][2]:.2f}" r="2" fill="#c0c4c8" stroke="#555" stroke-width=".3"/></svg>')
if __name__ == "__main__":
    home, p = path(sys.argv[1]); svg(p, sys.argv[2])
    print(f"home pose {home}, {len(p)} points, {p[0][0]:.0f}-{p[-1][0]:.0f} s, radius {min(q[3] for q in p):.1f}-{max(q[3] for q in p):.1f} of {2*LINK}")
    for q in p[::max(1, len(p)//16)]: print("  t=%.1f r=%.1f angle=%.0f" % (q[0], q[3], math.degrees(math.atan2(q[2], q[1]))))
