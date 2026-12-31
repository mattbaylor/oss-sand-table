# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""THRL 1 on the table: python3 light_test.py
What a file with bad light, no light, 1,024 LEDs or tens of thousands of rows does. The arm is homed and drawing all along."""
import math, os, re, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../format")); import thrl1
from table import Table, OUT
PORT = int(os.environ.get("PORT", 8086)); t = Table(PORT, "light", 300, IMG="ready.bin")
P = "".join(f"{i / 4:.4f} {.3 + .3 * (i % 40) / 40:.4f}\n" for i in range(400))
def head(leds, rows, points=400, cols="point,leds,color,level,fade"): return f"#@ thrl: 1\n#@ leds: {leds}\n#@ points: {points}\n#@ light[{len(rows)}]{{{cols}}}:\n" + "".join(f"#@   {r}\n" for r in rows)
def ring(): return [b for _, b in t.frames()][-1]
def grb(c): return [round(x) for x in c]
def look(text, place):
    d = thrl1.parse(text.encode()); c = thrl1.map_to_table(d.light_at(place), 43, 308, True); k = min(1, 500 / max(1, 20 * sum(map(sum, c)))) * 255
    return [v * k for r, g, b in c for v in (g, r, b)]
def off(want): return max(abs(a - b) for a, b in zip(want, ring()))
def play(name, text, secs=60):
    a = time.time(); n = t.call("PUT", "/files/" + name, text.encode())[0]; up = time.time() - a; assert n == 200, n
    a = time.time(); assert t.call("POST", "/play?file=" + name)[0] == 200; s = t.wait("/status", lambda s: s["state"] == "moving" or not s["playing"], secs); return s, up, time.time() - a
def stop(): t.call("POST", "/stop"); t.wait("/status", lambda s: not s["playing"], 8); time.sleep(.4)
with t:
    t.up(); t.login(); t.call("DELETE", "/files/old.thr")
    red = head(43, ['0,all,"#ff0000",60,0', '0,5,"#0000ff",60,0']) + P
    s, *_ = play("a.thrl", red); time.sleep(.5); t.check("a good file lights the ring, no complaint", off(look(red, 0)) <= 1 and s["note"] == "" and s["led"]["mode"] == "pattern", s); stop(); kept = ring()
    dim = head(43, ['0,all,"#102040",20,0']) + P; s, *_ = play("dim.thrl", dim); a = t.now(); time.sleep(3); f = [b for x, b in t.frames() if x > a + .5]; mean = [sum(c) / len(f) for c in zip(*f)]; w = look(dim, 0)
    t.check("a dim blue below one step still shows, evenly", w[2] < .5 and max(abs(x - y) for x, y in zip(mean, w)) < .04, f"wanted {w[2]:.2f} of 255, got {min(mean[2::3]):.2f} to {max(mean[2::3]):.2f} over {len(f)} frames"); stop()
    s, *_ = play("a.thrl", red); time.sleep(.5); stop(); t.call("DELETE", "/files/dim.thrl")
    s, *_ = play("b.thr", P); time.sleep(1); t.check("a file with no light leaves the ring alone", ring() == kept and s["note"] == "" and s["state"] == "moving"); stop()
    s, *_ = play("c.thrl", head(43, ['0,all,"#00ff00",60,0'], 399) + P); time.sleep(.5); t.check("a changed track: drawn, light ignored, and it says so", ring() == kept and s["state"] == "moving" and "399" in s["note"] and "400" in s["note"], s["note"]); stop()
    s, *_ = play("d.thrl", "#@ thrl 1\n#@ ring color=#00ff00 bright=0.5\n" + P); t.check("an old draft: drawn, light ignored", ring() == kept and s["state"] == "moving" and "first line" in s["note"], s["note"]); stop()
    t.call("POST", "/led?mode=solid&color=202020&bright=0.5"); time.sleep(2.5); hand = ring()
    s, *_ = play("b.thr", P); time.sleep(.5); t.check("nor does it touch light set by hand", off(hand) <= 1); stop()
    s, *_ = play("a.thrl", red); t.call("POST", "/led?mode=solid&color=202020&bright=0.5"); time.sleep(2.5); a = ring(); t.call("POST", "/led?mode=pattern"); time.sleep(.5); t.check("by hand wins during a drawing, and can be handed back", max(abs(x - y) for x, y in zip(a, hand)) <= 1 and off(look(red, 0)) <= 1); stop()
    many = head(1024, ['0,all,"#ff8000",40,0', '0,0-511,"#0080ff",40,0', '0,100-900,null,10,0'] + [f'{i / 4:g},{(i * 7) % 1024}-{(i * 7 + 90) % 1024},"#{(i * 991) % 16777216:06x}",{i % 101},{i % 9}' for i in range(4, 1200)]) + P
    s, *_ = play("e.thrl", many); t.wait("/status", lambda s: s["point"] > 25, 60); t.call("POST", "/pause"); s = t.wait("/status", lambda s: s["state"] == "paused", 8); time.sleep(.5); g = off(look(many, s["point"]))
    t.check("1,024 LEDs fading, mapped onto 43", s["note"] == "" and s["point"] > 1 and g <= 2, f"at {s['point']}, worst {g:.1f} of 255; least free memory {s['heap_low']}"); stop()
    n = 12201; k = 48072; track = "".join(f"{i / 60:.4f} {.35 + .3 * math.sin(i / 700):.4f}\n" for i in range(n)); q = [(i * (n - 1)) // k for i in range(k)]
    dense = head(43, [f'{p},{i % 43},"#{(p * 40503 + i * 977) % 16777216:06x}",{20 + i % 81},{i % 7}' for i, p in enumerate(q)], n) + track
    for f in "abcde": t.call("DELETE", f"/files/{f}." + ("thr" if f == "b" else "thrl"))
    s, up, begin = play("f.thrl", dense, 90); t.wait("/status", lambda s: s["point"] > 60, 60); t.call("POST", "/pause"); s = t.wait("/status", lambda s: s["state"] == "paused", 8); time.sleep(.5); g = off(look(dense, s["point"]))
    t.check(f"{k:,} rows on {n:,} points", s["note"] == "" and s["point"] > 20 and g <= 2, f"{len(dense) / 1e6:.2f} MB: {up:.1f} s to send, {begin:.1f} s to begin, at {s['point']}, worst {g:.1f} of 255"); stop()
    log = open(OUT + "lightserial.log", errors="replace").read(); t.check("no crash, arm never late", not re.search(r"Guru|abort\(\)|panic|late by", log), re.findall(r"late by.*", log)[:3])
t.result(); sys.exit(t.bad)
