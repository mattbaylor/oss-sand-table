# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Check the firmware's THRL 1.1 reader (C) against the test files and the reference reader (Python), also on damaged files."""
import json, os, random, subprocess, sys, tempfile, thrl1_1 as T
D = os.path.dirname(os.path.abspath(__file__)); W = tempfile.mkdtemp(); X = W + "/t"; R = random.Random(int(sys.argv[1]) if len(sys.argv) > 1 else 7)
subprocess.run(["cc", "-O1", "-g", "-fsanitize=address,undefined", "-Wall", "-Wextra", "-Wno-sign-compare", "-Werror", "-o", X, D + "/test_c1.c", D + "/../firmware/main/thrl.c", "-lm"], check=True)
def run(data, args=(), stdin=""):
    open(W + "/f", "wb").write(data); p = subprocess.run([X, W + "/f", *map(str, args)], capture_output=True, text=True, input=stdin)
    assert p.returncode == 0, (p.returncode, data[:3000], p.stderr[:1500]); return p.stdout.split("\n")[:-1]
def near(a, b): return len(a) == len(b) and all(abs(x - y) <= 1e-5 * max(1, abs(x)) for x, y in zip(a, b))
def meaning(data):
    d = T.parse(data); got = run(data); h = list(map(int, got[0].split()))
    assert h[:3] == [d.light_used, len(d.points), d.leds if d.light_used else 0], (data, h, d.light_used, len(d.points), d.problems[:5])
    want = [[r.point, -r.ms if r.ms is not None else r.fade, r.level is not None, r.level or 0, r.color is not None, *(r.color or (0, 0, 0)), *sorted(set(r.leds))] for r in d.rows]
    rows = [list(map(float, l.split()[1:])) for l in got if l[0] == "r"]; pts = [list(map(float, l.split()[1:])) for l in got if l[0] == "p"]
    assert len(rows) == len(want) and all(map(near, want, rows)), (data, [x for x in zip(want, rows) if not near(*x)][:2], len(want), len(rows))
    assert len(pts) == len(d.points) and all(map(near, d.points, pts)), data
    b = next(l for l in got if l[0] == "b").split(); balls = [list(map(float, l.split()[1:])) for l in got if l[0] == "s"]
    assert len(balls) == len(d.ball) and all(map(near, [[r.point, r.speed or 0, r.over, r.rest] for r in d.ball], balls)), (data, [(r.point, r.speed, r.over, r.rest) for r in d.ball], balls)
    if d.ball:
        at = sorted([r.point for r in d.ball] + [min(r.point + r.over, len(d.points) - 1) for r in d.ball] + [R.uniform(0, len(d.points) - 1) for _ in range(6)]); sp = run(data, ("pace",), "\n".join(map(repr, at)) + "\n")
        for p, v in zip(at, map(float, sp)): assert abs(v - d.speed_at(p)) < .005, (data, p, v, d.speed_at(p))
    return d
def ring(data, places, count, zero, cw): return [(lambda v: list(zip(v[::3], v[1::3], v[2::3])))(list(map(float, l.split()))) for l in run(data, (count, zero, int(cw)), "\n".join(f"{p!r} {ms!r}" for p, ms in (p if isinstance(p, tuple) else (p, p * 1000) for p in places)) + "\n")]
def gap(a, b): return max(abs(x - y) for p, q in zip(a, b) for x, y in zip(p, q))
def story(d, j):                  # the journey with a stop at every row's own place, as the table would meet them
    j = [(float(t), float(p)) for t, p in j]; out = [(p, t) for t, p in j]
    for r in d.rows:
        for (t0, p0), (t1, p1) in zip(j, j[1:]):
            if p0 < r.point < p1: out.append((r.point, t0 + (r.point - p0) / (p1 - p0) * (t1 - t0)))
    return sorted(out)
tests = [(s, t) for s in ("tests", "tests-1.1") for t in json.load(open(f"{D}/{s}/vectors.json"))["tests"]]
for where, t in tests:
    data = open(f"{D}/{where}/{t['file']}", "rb").read(); d = meaning(data); assert (d.light_used, len(d.points)) == (t["light_used"], t["points"]), t["file"]
    for w in t.get("light", []):
        tb = w.get("table", {"count": d.leds}); got = ring(data, story(d, w["journey"]) if "journey" in w else [w["at"]], tb["count"], tb.get("zero", 0), tb.get("clockwise", False))[-1]
        for k, c in w["leds"].items(): assert max(abs(a - b) for a, b in zip(got[int(k)], c)) <= .005, (t["file"], w, k, got[int(k)], c)
    for w in t.get("speed", []): v = float(run(data, ("pace",), f"{w['at']}\n")[0]); assert abs(v - w["is"]) <= .005, (t["file"], w, v)
    if "rests" in t: assert [[r.point, r.rest] for r in d.ball if r.rest] == t["rests"], t["file"]
print(f"{len(tests)} test files pass")
def num(lo, hi, d=3): return ("%.*f" % (R.randint(0, d), R.uniform(lo, hi)))
def valid(leds, k, pts):
    cols = R.choice([["point", "leds", "color", "level", "fade"]] * 3 + [["point", "leds", "color", "level", "fade", "ms"]] * 3 + [["point", "leds", "color"], ["point", "leds", "level"], ["fade", "glow", "leds", "level", "point", "color"]]); rows = []
    for p in sorted(R.choice([0, R.uniform(0, pts - 1), R.randrange(pts)]) for _ in range(k)):
        a, b = R.randrange(leds), R.randrange(leds); q = R.choice(['"%s"', "%s"])
        g = {"point": "%g" % round(p, 3) if p < 1e5 else str(int(p)), "leds": R.choice(["all", f"{a}-{b}", str(a), f"{a} {b}-{a} {b}"]), "color": R.choice(["null", q % ("#%06x" % R.randrange(1 << 24)), q % "#ff8000"]),
             "level": R.choice(["null", "0", "100", num(0, 100)]), "fade": R.choice(["0", num(0, pts / 3), num(0, 4)]), "glow": '"a, b"', "ms": R.choice(["null", "0", num(0, 5000), "600000"])}
        rows.append("#@   " + ",".join(g[c] for c in cols))
    L = ["#@ thrl: 1", "#@ title: a: b", f"#@ leds: {leds}", f"#@ points: {pts}", f"#@ light[{k}]{{{','.join(cols)}}}:"] + rows; t = 0
    if R.random() < .6:
        ps = sorted(round(R.choice([0, 1, R.uniform(0, pts - 1)]), 3) for _ in range(k)); g = [f"{round(R.uniform(0, pts - 1), 3) if R.random() < .1 else p:g},{R.choice(['null', '1', '100', num(1, 100)])},{R.choice(['null', '0', num(0, pts / 2)])},{R.choice(['0', 'null', num(0, 9000)])}" for p in ps]
        B = [f"#@ ball[{k}]{{point,speed,over,rest}}:"] + ["#@   " + x for x in g]; L = L[:4] + B + L[4:] if R.random() < .5 else L + B
    for _ in range(pts): t += R.uniform(-3, 5); L.append(f"{t:.5f} {R.choice([0, R.random(), R.random()]):.5f}")
    return L
def mutate(L):
    b = bytearray("\n".join(L).encode())
    for _ in range(R.randint(1, 8)):
        i = R.randrange(10 if R.random() < .9 else 0, len(b)); x = R.random()
        if x < .4: b[i:i + 1] = bytes([R.choice(b" \t\r\n#@=.-+e019,:{}[]\"\\\0\xff\xc3\xa9")])
        elif x < .6: del b[i:i + R.randint(1, 6)]
        elif x < .8: j = R.randrange(len(b)); b[i:i] = b[j:j + R.randint(1, 60)]
        else: b[i:i] = R.choice([b"inf", b"nan", b"0x1", b"1e999", b" " * 230, b"null", b",", b"all", b"99999", b"\r\n", b"\n#@ light[1]{point,leds,color}:\n#@   0,all,#ffffff\n", b"\"0-3\"", b"  ", b"\n#@ ball[1]{point,rest}:\n#@   1,5\n#@   1,6\n", b"\n#@ x:\n", b"\n#@\n", b"\n# hi\n", b"\n#@ shape: \"ring\"\n", b"\n#@ leds: 5\n", "\u00e9\ud7ff".encode(), b"\xed\xa0\x80", b"\\\""])
    if R.random() < .3: b = bytearray(b"\n".join(l for l in b.split(b"\n") if not l.startswith(b"#@ points")))
    return bytes(b)
P = b"0 0\n1 1\n"
for x in [b"", b"\n", b"#@ thrl: 1", b"0 0", b"#@ thrl: 1 \n" + P, b"0 " + b"0" * 253 + b"\n0 " + b"0" * 254 + b"\r\n1 1", b"1e300 5\n-1e300 -1e300\n1e-999 .5\n5. +.5\n. 1\n+ 1\n1e 1\n1 2 3\n"]: meaning(x)
used = 0; N = 1500
for _ in range(N):
    L = valid(R.choice([1, 7, 43, 200, 1024]), R.randint(0, 14), R.randint(2, 20)); d = meaning("\n".join(L).encode()); assert d.light_used
    used += meaning(mutate(L)).light_used
print(f"meaning: {2 * N} files agree; {used} of the {N} damaged ones still have light")
worst = total = 0
for _ in range(600):
    leds = R.choice([1, 5, 42, 43, 43, 44, 86, 200, 600, 1024]); pts = R.choice([5, 30, 30, 400]); data = "\n".join(valid(leds, R.randint(1, 25), pts)).encode(); d = T.parse(data)
    places = sorted([0, pts - 1] + [R.uniform(0, pts - 1) for _ in range(6)] + [r.point for r in d.rows]); n, z, cw = 43 if R.random() < .7 else R.choice([1, 12, 144, leds]), R.choice([0, 102, -33.3, 359]), R.random() < .5
    for p, got in zip(places, ring(data, places, n, z, cw)):
        w = gap(got, T.map_to_table(d.light_at(p), n, z, cw)); total += n; worst = max(worst, w); assert w < .005, (data.decode(), p, n, z, cw, w)
print(f"light: {total} LED readings agree, worst difference {worst:.5f}")
