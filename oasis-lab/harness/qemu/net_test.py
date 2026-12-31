# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Setup, safeguards and light control, on a second instance so it can run beside fw_test.py. The radio is a stand-in."""
import os, re, socket, time
from table import *
B = "https://127.0.0.1:8081"; M = OUT + "net.mon"; BTN = OUT + "net.button"
if os.path.exists(BTN): os.remove(BTN)
t = Table(8081, "net", 220, IMG="ready.bin", MON=f"unix:{M},server,nowait", OASIS_BUTTON=BTN); call, check, wait = t.call, t.check, t.wait
def up(): t.up(); t.login(); return call("GET", "/wifi")[1]
def join(**k): return call("POST", "/wifi", json.dumps(k).encode())
log = lambda: open(OUT + "netserial.log", errors="replace").read()
try:
    w = up(); check("first start opens setup", w["setup"] and not w["joined"], w)
    ap = re.search(r"password (\S+), then", log()); check("setup password is random, 10 long", bool(ap) and len(ap[1]) == 10)
    check("the page loads", t.raw("GET", "/")[1]["Content-Encoding"] == "gzip")
    check("odd network names survive", call("GET", "/wifi/scan")[1] == ['Harness "net" <b>'])
    check("bad entries refused", [join(ssid="", pass_="")[0], join(ssid="a" * 33, **{"pass": "x" * 8})[0], join(ssid="a", **{"pass": "short"})[0], join(ssid="a", **{"pass": "x" * 64})[0], call("POST", "/wifi", b"{")[0], call("POST", "/wifi", b"[1]")[0], call("POST", "/wifi", b"x" * 900)[0]] == [400] * 6 + [413])
    check("other sites refused", [call("POST", "/stop", b"", Origin="http://evil.example")[0], call("POST", "/stop", b"", Origin="null")[0], call("GET", "/status", Host="evil.example")[0], call("GET", "/status", Host="1.2.3.4.evil.example")[0]] == [403] * 4)
    check("own page allowed", call("POST", "/stop", b"", Origin=B)[0] == 200 and call("GET", "/status", Host="sandtable.local")[0] == 200)
    check("joins", join(ssid="Home", **{"pass": "harness-pass"})[0] == 200); w = wait("/wifi", lambda w: not w["trying"], 5); check("joined", bool(w) and w["joined"] and w["ssid"] == "Home", w)
    # a wrong password later must not lose the WiFi that works
    check("tries another", join(ssid="Typo", **{"pass": "wrong-pass"})[0] == 200 and call("GET", "/wifi")[1]["trying"] and join(ssid="x", **{"pass": "harness-pass"})[0] == 400)
    # meanwhile: light by hand, dimmer, pattern light
    F = b"#@ thrl: 1\n#@ leds: 43\n#@ light[1]{point,leds,color,level}:\n#@   0,all,#00ff00,73\n" + b"".join(b"%.3f %.4f\n" % (i / 5, i / 1200) for i in range(1200)); call("PUT", "/files/a.thrl", F)
    call("PUT", "/files/plain.thr", F.split(b"\n", 4)[4])
    check("no pattern light to hand back yet", call("POST", "/led?mode=pattern")[0] == 409); call("POST", "/led?mode=solid&color=0000ff&bright=0.5")
    check("bad dimmer refused", [call("POST", "/dim?level=" + x)[0] for x in ("2", "-1", "nan", "x")] == [400] * 4 and call("POST", "/dim?level=0.5")[0] == 200)
    call("POST", "/dim?level=1"); a = t.now(); call("POST", "/led?mode=solid&color=ffffff&bright=1"); time.sleep(2); ma = max(sum(b) * 20 / 255 for x, b in t.frames() if x > a); check("full white stays inside the LED current cap", 450 < ma <= 505, f"{ma:.0f} mA by the datasheet's 20 per colour")
    call("POST", "/dim?level=0.5"); call("POST", "/led?mode=solid&color=0000ff&bright=0.5")
    call("POST", "/play?file=a.thrl"); mode = lambda m: lambda s: s["led"]["mode"] == m
    s = wait("/status", mode("pattern"), 60); check("pattern takes the light", s is not None and s["led"]["dim"] == .5, s)
    call("POST", "/led?mode=solid&color=0000ff"); time.sleep(2); check("light by hand wins during the drawing", mode("solid")(call("GET", "/status")[1]))
    check("and can be handed back", call("POST", "/led?mode=pattern")[0] == 200 and mode("pattern")(call("GET", "/status")[1])); time.sleep(2.5); 
    call("POST", "/stop"); wait("/status", lambda s: not s["playing"], 5); call("POST", "/led?mode=solid&color=0000ff"); call("POST", "/play?file=plain.thr")
    s = wait("/status", lambda s: s["state"] == "moving", 60); time.sleep(1); check("a .thr leaves the light alone", bool(s) and mode("solid")(call("GET", "/status")[1]), (s, call("GET", "/status")[1])); call("POST", "/stop")
    w = wait("/wifi", lambda w: not w["trying"], 20); check("wrong password reported", bool(w) and w["failed"] and w["ssid"] == "Home", w)
    w = wait("/wifi", lambda w: w["joined"], 20); check("goes back to the WiFi that works", bool(w) and w["ssid"] == "Home", w)
    n = len(log()); s = socket.socket(socket.AF_UNIX); s.connect(M); s.sendall(b"system_reset\n"); time.sleep(3); w = up()
    w = wait("/wifi", lambda w: w["joined"], 10); check("remembers after a restart, setup closed", bool(w) and not w["setup"] and w["ssid"] == "Home", w)
    check("setup needs the button", join(ssid="x", **{"pass": "harness-pass"})[0] == 403 and call("GET", "/wifi/scan")[0] == 403)
    check("remembers the dimmer and files", abs(call("GET", "/status")[1]["led"]["dim"] - .5) < .01 and len(call("GET", "/files")[1]) == 2)
    time.sleep(6); check("setup stays closed", not call("GET", "/wifi")[1]["setup"])
    open(BTN, "w").close(); time.sleep(6.5); os.remove(BTN); w = wait("/wifi", lambda w: w["setup"], 3); check("holding the button 5 s opens it again", bool(w) and not call("GET", "/session")[1]["code"])
    a = t.now(); open(BTN, "w").close(); time.sleep(11.5); os.remove(BTN); s = wait("/session", lambda s: s["code"], 3); check("holding it 10 s shows a code instead", bool(s))
    hold = [b[:3] for x, b in t.frames() if x > a + 1]; blue, white = [n for n, b in enumerate(hold) if b == bytes([0, 0, 51])], [n for n, b in enumerate(hold) if b[0] == b[1] == b[2] > 0]; check("ring turns blue at 5 s, then white at 10", len(blue) > 60 and len(white) > 5 and blue[0] < white[0], (len(blue), len(white)))
    check("the owner's password still works meanwhile", t.login() == 200); own = t.cookie; code = t.ring_code(a, 45); check("lost password: the code signs in", t.login(code) == 200 and call("GET", "/session")[1]["access"] == "must_set", code)
    check("and sets a new password without the old one", call("POST", "/password", {"password": "brand-new-one"})[0] == 200 and t.login() == 403 and t.login("brand-new-one") == 200); check("other browsers were signed out, patterns kept", call("GET", "/session", Cookie="s=" + own)[1]["access"] == "none" and len(call("GET", "/files")[1]) == 2)
    check("no internet: the clock stays unset and nothing complains", call("GET", "/status")[1]["time"] == 0 and not re.search(r"(?i)sntp|ntp", log()))
    check("no crash", not re.search(r"Guru|abort\(\)|panic", log()))
finally:
    t.__exit__()
seen = {b[:3] for _, b in t.frames()}; check("dimmed green reached the ring (64 of 255)", bytes([64, 0, 0]) in seen, sorted(seen, reverse=True)[:2])
t.result()
