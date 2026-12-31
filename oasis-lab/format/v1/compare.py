# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Check the firmware's reader (C) against vectors.json and against the reference (Python).
  python3 compare.py        random files, both ways: what each line means, and the light it gives"""
import json, os, random, subprocess, tempfile, thrl
D = os.path.dirname(os.path.abspath(__file__)); T = tempfile.mkdtemp(); X = T + "/t"
subprocess.run(["cc", "-O1", "-g", "-fsanitize=address,undefined", "-Wall", "-Werror", "-o", X, D + "/test_c.c", D + "/../firmware/main/thrl.c", "-lm"], check=True)
R = random.Random(7); KEYS = ["bright", "dir", "width", "soft", "color", "fade"]
def run(data, clock=None):
    open(T + "/f", "wb").write(data); a = [X, T + "/f"]
    if clock is not None: open(T + "/c", "w").write(clock); a.append(T + "/c")
    p = subprocess.run(a, capture_output=True, text=True); assert p.returncode == 0, (data, p.stderr[:900]); return p.stdout.split("\n")[:-1]
def row(it):
    if it[0] == "point": return [1, it[1], it[2]] + [0] * 12
    if it[0] in ("speed", "wait"): return [3 if it[0] == "speed" else 4, it[1]] + [0] * 13
    g = it[2]; m = 0; v = [0] * 7
    for i, k in enumerate(KEYS[:4]):
        if k in g: m |= 1 << i; v[i] = g[k][1] if k == "dir" else g[k]
    if "color" in g: m |= 7 << 4; v[4:] = g["color"]
    f = g.get("fade", (0, "s")); return [2, 0, 0, thrl.LIGHTS.index(it[1]), m, int(g.get("dir", (0,))[0]), int(f[1] == "r"), f[0]] + v
def same(a, b): return all(abs(x - y) <= 2e-4 * max(1, abs(x)) for x, y in zip(a, b))
def meaning(data):
    c = [list(map(float, l.split())) for l in run(data)]; c = [x for x in c if x[0] in (1, 2, 3, 4)]
    p = [row(i) for i in thrl.parse(data)[0]]
    assert len(c) == len(p) and all(map(same, p, c)), (data, [(a, b) for a, b in zip(p, c) if not same(a, b)][:2], len(p), len(c))
def n(lo, hi): return R.choice(["%g", "%.3f", "%+.2f", "%.2e"]) % R.uniform(lo, hi)
def light():
    d = R.choice(thrl.LIGHTS); s = []
    for k in R.sample(KEYS, R.randint(1, 5)):
        if d == "ring" and k in ("dir", "width", "soft") and R.random() < .9: continue
        s.append(k + "=" + {"bright": lambda: R.choice(["0", "1", n(0, 1)]), "soft": lambda: R.choice(["0", "1", n(0, 1)]), "width": lambda: R.choice(["360", n(1, 360)]),
            "dir": lambda: R.choice([n(-800, 800), "ball", "ball%+d" % R.randint(-170, 170)]), "color": lambda: "#%06x" % R.randrange(1 << 24), "fade": lambda: n(0, 9).lstrip("+") + R.choice("sr")}[k]())
    return " ".join(["#@", d] + s)
def valid(k):
    L = ["#@ thrl 1"]; t = 0
    for _ in range(k):
        x = R.random()
        if x < .5: t += R.uniform(-2, 4); L.append("%.5f %.5f" % (t, R.random()))
        else: L.append(light() if x < .9 else R.choice(["#@ speed 0.5", "#@ wait 1.5s", "#@ title a b", "# note", ""]))
    return L
def mutate(L):
    b = bytearray("\n".join(L).encode())
    for _ in range(R.randint(1, 8)):
        i = R.randrange(12 if R.random() < .1 else 0, len(b)) if len(b) > 12 else 0; x = R.random()
        if x < .4: b[i:i + 1] = bytes([R.choice(b" \t\r\n#@=.-+e019sr\0\xff" + b"xinfa")])
        elif x < .6: del b[i:i + R.randint(1, 6)]
        elif x < .8: j = R.randrange(len(b)); b[i:i] = b[j:j + R.randint(1, 30)]
        else: b[i:i] = R.choice([b"inf", b"nan", b"0x1p3", b"1e999", b" " * 190, b" ball", b" bright=2", b" glow=1", b"\r\n", b" 1e-400"])
    return bytes(b)
def light_run(data, probes=6):
    """Same clock for both; returns [now, s, ball, led angle, r, g, b] and compares."""
    its = thrl.parse(data)[0]; sc = thrl.Scene(); now = s = ball = 0.; clock = []; want = []
    for it in its:
        if it[0] == "point": ball = it[1] * 57.29578; now += R.uniform(0, 3); s += R.uniform(0, 2); continue
        if it[0] != "light": continue
        sc.apply(it[1], it[2], now, s, ball); q = []
        for _ in range(probes):
            x = R.uniform(-180, 180); q.append(f"{now:.6f} {s:.6f} {ball:.6f} {x:.6f}"); want.append(([now, s, ball, x], sc.at(x, now, s, ball)))
            now += R.uniform(0, 2); s += R.uniform(0, 1.5); ball += R.uniform(-60, 60)
        clock.append("%s %d\n" % (q[0].rsplit(" ", 1)[0], probes) + "\n".join(q))
    got = [list(map(float, l.split())) for l in run(data, "\n".join(clock) + "\n")]
    assert len(got) == len(want); return [(w[0], w[1], g) for w, g in zip(want, got)]
fixed = [b"", b"#@ thrl 1", b"#@ thrl 2\n#@ ring\n0 0\n1 1", b"0 0\n1 1\n#@ ring bright=1", b"\xef\xbb\xbf#@ thrl 1\n0 0", b"#@ thrl 1\n#@ thrl 1\n0 0 0\n1 2\n1e39 0\n0 1e39\n-0 -.5\n1. .5\r\n",
         b"#@ thrl 1\n0 " + b"0" * 198 + b"\n0 " + b"0" * 199 + b"\r\n1 1\n0 " + b"0" * 198 + b"\r\n", b"#@ thrl 1\n#@ arc1\n#@ arc1 fade=2s\n#@ arc1 dir=ball5\n#@ arc1 dir=ball+\n#@ arc1 dir=1 dir=1\n#@ arc1 glow=1 dir=5\n#@ arc1 bright=1.1\n#@ speed .1\n#@ wait 61s\n#@ wait s\n#@arc1 dir=1"]
for d in fixed: meaning(d)
for _ in range(350): L = valid(R.randint(1, 25)); meaning("\n".join(L).encode()); meaning(mutate(L))
worst = 0; count = 0
for _ in range(150):
    for q, w, g in light_run("\n".join(valid(30)).encode()): count += 1; worst = max(worst, max(abs(a - b) for a, b in zip(w, g)))
print(f"meaning: {len(fixed) + 700} files agree\nlight: {count} readings, worst difference {worst:.5f}")
assert worst < .005
for f in sorted(os.listdir(D + "/examples")):
    if f.endswith(".thrl"): meaning(open(D + "/examples/" + f, "rb").read())
for case in json.load(open(D + "/vectors.json")):
    clock = "".join("%r %r %r %d\n" % (*l["apply"], len(l["read"])) + "".join("%r %r %r %r\n" % tuple(r[:4]) for r in l["read"]) for l in case["lights"])
    got = [list(map(float, l.split())) for l in run(case["file"].encode(), clock)]; want = [r[4:] for l in case["lights"] for r in l["read"]]
    assert len(got) == len(want) and all(abs(a - b) < .005 for g, w in zip(got, want) for a, b in zip(g, w)), case["name"]
print("vectors.json: all cases pass")
