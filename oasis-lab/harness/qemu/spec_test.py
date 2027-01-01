# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Every THRL 1 and 1.1 test file through the table's own player: python3 spec_test.py PORT PART PARTS [NAMES...]
Each file is uploaded and drawn; the ring is compared with the reference reader. good-null-fade-and-spaces is also watched frame by frame."""
import json, os, re, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../format")); import thrl1_1 as thrl1
from table import Table, OUT
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../format/tests"); PORT, PART, PARTS = map(int, sys.argv[1:4]); ONLY = sys.argv[4:]; NAME = f"spec{PART}"; t = Table(PORT, NAME, 1500, IMG="ready.bin")
def look(d, place):
    c = thrl1.map_to_table(d.light_at(place, [(0, 0), (place * 1000, place)] + ([(1e9, place)] if place == len(d.points) - 1 else [])), 43, 308, True); k = min(1, 500 / max(1, 20 * sum(map(sum, c)))) * 255
    return [v * k for r, g, b in c for v in (g, r, b)]
def gap(a, b): return max(abs(x - y) for x, y in zip(a, b))
def torn(px, looks):
    # as late() in fw_test.py: the emulator sometimes refills the light's buffer late, and what went out 24 bytes earlier comes out again
    def near(v, i): return any(abs(v - l[i]) <= 1.01 for l in looks)
    def cut(i): return any(near(px[i] & (0xFF00 >> s & 0xFF) | (int(l[i]) & 0xFF >> s), i) and px[i] & 0xFF >> s == px[i - 24] & 0xFF >> s for s in range(8) for l in looks)
    return all(near(p, i) or i >= 24 and (abs(p - px[i - 24]) <= 1 or near(p, i - 24) or cut(i)) for i, p in enumerate(px))
def idle(): return t.wait("/status", lambda s: not s["playing"], 150)
with t:
    t.up(); t.login()
    for D, v in [(d, v) for d in (D + "/", D + "-1.1/") for v in json.load(open(d + "vectors.json"))["tests"]][PART::PARTS]:
        f = v["file"]
        if ONLY and f not in ONLY: continue
        n = "x." + f.split(".")[1]; data = open(D + f, "rb").read(); d = thrl1.parse(data); t.call("POST", "/led?mode=solid&color=202020&bright=0.5"); time.sleep(.3); t.call("POST", "/led?mode=pattern"); a = t.now()
        up = t.call("PUT", "/files/" + n, data)[0]; go = t.call("POST", "/play?file=" + n)[0] if up == 200 else 0
        if f in ("bad-cut-off.thrl", "bad-points-mismatch.thrl", "bad-ball-points-mismatch.thrl") and (d.declared_points or 0) > len(d.points): t.check(f, up == 400, f"fewer points than promised: refused at the door, {up}"); continue
        if go != 200: t.check(f, False, (up, go)); continue
        s = t.wait("/status", lambda s: s["state"] == "moving" or not s["playing"], 150); note = s["note"]; moved = s["state"] == "moving"; d.light_used or t.call("POST", "/stop"); idle(); time.sleep(.6 + max([r.ms or 0 for r in d.rows], default=0) / 1000); fr = [b for x, b in t.frames() if x > a]
        if not d.light_used: t.check(f, moved and (note != "" or open(D + f, "rb").readline().strip() != b"#@ thrl: 1" or not d.problems or "ball" in f), f"light ignored; note: {note}"); t.call("DELETE", "/files/" + n); continue
        end = look(d, len(d.points) - 1); g = gap(end, fr[-1]); t.check(f, g <= 1.01, f"worst {g:.2f} of 255 at the end; note: {note}; reader: {d.problems[:1]}")
        if f == "good-null-fade-and-spaces.thrl":
            w, r = look(d, 0), look(d, 2); one = [b for b in fr if gap(b, w) <= 1.01]; two = [b for b in fr if gap(b, r) <= 1.01]
            i = next((k for k, b in enumerate(fr) if gap(b, w) <= 1.01), None); after = fr[i:] if i is not None else []; other = [b for b in after if gap(b, w) > 1.01 and gap(b, r) > 1.01]; late = [b for b in other if torn(b, [w]) or torn(b, [r])]; back = any(gap(b, w) <= 1.01 for b in after[next((k for k, b in enumerate(after) if gap(b, r) <= 1.01), 0):])
            t.check("  white first, then 5, 7 and 9 red in one jump", bool(one) and bool(two) and len(other) == len(late) and len(late) < .03 * len(after) and not back and note == "", f"{len(one)} white frames, {len(two)} with red, {len(late)} torn by the emulator, {len(other) - len(late)} anything else")
        t.call("DELETE", "/files/" + n)
    log = open(OUT + NAME + "serial.log", errors="replace").read(); t.check("no crash", not re.search(r"Guru|abort\(\)|panic", log))
t.result(); sys.exit(t.bad)
