# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Pair the table with the controller that Home Assistant uses, on a network that has only the two of them, and work the light from both sides.
Run by matter.sh:   unshare -rn "$MATTER_CTL/bin/python" matter_test.py [secs]"""
import asyncio, http.client, json, os, shutil, socket, ssl, struct, subprocess, sys, tempfile, threading, time
import table
from table import *
NET = "10.0.2."; IP = NET + "15"
def sh(c): subprocess.run(c, shell=True, check=True)
sh("ip link set lo up; ip tuntap add dev tap0 mode tap; echo 0 > /proc/sys/net/ipv6/conf/tap0/accept_dad; ip addr add 10.0.2.2/24 dev tap0; ip link set tap0 up; ip route add 224.0.0.0/4 dev tap0")
def dhcp():
    """Gives the one guest its one address."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1); s.setsockopt(socket.SOL_SOCKET, socket.SO_BINDTODEVICE, b"tap0"); s.bind(("", 67))
    while True:
        d = s.recv(2000); o = d[240:]; kind = 1
        while o and o[0] != 255:
            if o[0] == 53: kind = o[2]
            o = o[2 + o[1]:] if o[0] else o[1:]
        ip = socket.inet_aton
        s.sendto(struct.pack(">BBBB4sHH", 2, 1, 6, 0, d[4:8], 0, 0x8000) + bytes(4) + ip(IP) + ip(NET + "2") + bytes(4) + d[28:44] + bytes(192) + b"\x63\x82\x53\x63" + bytes([53, 1, 2 if kind == 1 else 5, 54, 4]) + ip(NET + "2") + b"\x33\x04\x00\x01\x51\x80\x01\x04" + ip("255.255.255.0") + b"\xff", ("255.255.255.255", 68))
threading.Thread(target=dhcp, daemon=True).start()
def mdns(name):
    """Ask as a phone or computer on the network would."""
    g = socket.inet_aton("224.0.0.251"); me = socket.inet_aton(NET + "2"); s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
    s.bind(("", 5353)); s.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, g + me); s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, me); s.settimeout(.5); end = time.time() + 6; n = 0
    while time.time() < end:
        if n % 4 == 0: s.sendto(struct.pack(">6H", 0, 0, 1, 0, 0, 0) + b"".join(bytes([len(p)]) + p.encode() for p in name.split(".")) + b"\0\0\x01\0\x01", ("224.0.0.251", 5353))
        n += 1
        try: d, who = s.recvfrom(2000)
        except TimeoutError: continue
        if who[0] == IP and d[2] & 0x80 and name.split(".")[0].encode() in d and socket.inet_aton(IP) in d: return True
    return False
class T(Table):
    def __init__(s, secs, img):
        Table.__init__(s, 443, "matter", 1); s.q.wait(); s.start(secs, img)
    def start(s, secs, img):
        s.c = None; Q = os.path.expanduser(os.environ.get("QEMU_DIR", "~/esp-qemu-src")); tr = OUT + "mattertrace.jsonl"
        if os.path.exists(tr): os.remove(tr)
        s.q = subprocess.Popen(["timeout", str(secs), Q + "/build/qemu-system-xtensa", "-L", Q + "/pc-bios", "-machine", "esp32s3", "-m", "2M", "-display", "none", "-drive", f"file={OUT}{img},if=mtd,format=raw",
            "-nic", "tap,ifname=tap0,script=no,downscript=no,model=open_eth", "-serial", "file:" + OUT + "matterserial.log", "-monitor", "none"], env={**os.environ, "OASIS_TRACE": tr})
    def raw(s, m, p, body=None, **h):
        if not s.c: s.c = http.client.HTTPSConnection(IP, 443, timeout=20, context=s.ctx)
        return Table.raw(s, m, p, body, **h)
    def ring(s):
        time.sleep(1.2); b = list(s.frames())[-1][1]; return [max(b[i] for i in range(c, 129, 3)) for c in (1, 0, 2)]        # r, g, b
def log(): return open(OUT + "matterserial.log", errors="replace").read()
shutil.copy(OUT + "ready-matter.bin", OUT + "matter-run.bin"); SECS = int((sys.argv + [900])[1]); t = T(SECS, "matter-run.bin"); ck = t.check
import chip.native; chip.native.Init(999)
import chip.logging, chip.clusters as C
from chip.ChipStack import ChipStack
from chip.CertificateAuthority import CertificateAuthorityManager
from chip.ChipDeviceCtrl import DiscoveryType
async def main():
    t.up(); ck("signs in", t.login() == 200); s0 = t.call("GET", "/status")[1]; print("memory", s0["heap"], s0["heap_low"])
    ck("answers to its own name", mdns("sandtable.local")); ck("not paired, and closed", t.call("GET", "/matter")[1] == {"homes": 0, "open_seconds": 0, "code": ""})
    ck("a stranger can't open pairing", T.raw(t, "POST", "/matter/open", Cookie="s=x")[0] == 401); key = t.call("POST", "/keys/add", {"name": "m"})[1]["key"]
    ck("nor can a program's key", t.raw("POST", "/matter/open", Cookie="s=x", Authorization="Bearer " + key)[0] == 403)
    d = tempfile.mkdtemp(); st = ChipStack(persistentStoragePath=d + "/c.json", enableServerInteractions=False); m = CertificateAuthorityManager(chipStack=st); ca = m.NewCertificateAuthority(); ad = ca.NewFabricAdmin(vendorId=0xFFF1, fabricId=1)
    c = ad.NewController(nodeId=112233, paaTrustStorePath=os.path.expanduser(os.environ.get("MATTER_CTL", "~/matter-ctl") + "/paa"))
    a = time.time(); r = t.call("POST", "/matter/open")[1]; took = time.time() - a; code = r["code"]; ck("opens pairing with a code", len(code) == 13 and 880 < r["open_seconds"] <= 900, f"{took:.2f} s")
    r2 = t.call("POST", "/matter/open")[1]; ck("a new code each time", r2["code"] != code)
    try: await asyncio.wait_for(c.CommissionWithCode(code.replace("-", ""), 5, DiscoveryType.DISCOVERY_NETWORK_ONLY), 60); ck("the old code no longer works", False)
    except Exception as e: ck("the old code no longer works", True, type(e).__name__)
    t.call("POST", "/matter/close"); ck("closes", t.call("GET", "/matter")[1]["code"] == ""); code = t.call("POST", "/matter/open")[1]["code"].replace("-", ""); a = time.time()
    try: await c.CommissionWithCode(code, 7, DiscoveryType.DISCOVERY_NETWORK_ONLY); good = True
    except Exception as e: good = repr(e)
    if not ck("pairs", good is True, good if good is not True else f"{time.time() - a:.1f} s"): return
    i = t.call("GET", "/matter")[1]; ck("paired with one home, and closed again", i == {"homes": 1, "open_seconds": 0, "code": ""}, i); ck("still answers to its own name", mdns("sandtable.local"))
    cmd = lambda x: c.SendCommand(7, 1, x)
    async def get(x): return (await c.ReadAttribute(7, [(1, x)]))[1][x.__mro__[1] if False else getattr(C, x.__qualname__.split(".")[0])][x]
    L, O, K = C.LevelControl, C.OnOff, C.ColorControl; opt = dict(optionsMask=0, optionsOverride=0)
    b = (await c.ReadAttribute(7, [(0, C.BasicInformation)]))[0][C.BasicInformation]; ck("its name", "Sand table" in (b[C.BasicInformation.Attributes.ProductName], b[C.BasicInformation.Attributes.NodeLabel]), (b[C.BasicInformation.Attributes.VendorName], b[C.BasicInformation.Attributes.ProductName]))
    t.call("POST", "/led?mode=solid&color=ff8000&bright=1"); t.call("POST", "/dim?level=0.5"); time.sleep(1.5)
    ck("the table's change reaches Matter", abs(await get(L.Attributes.CurrentLevel) - 127) <= 1 and abs(await get(K.Attributes.CurrentHue) - 21) <= 1 and await get(K.Attributes.CurrentSaturation) == 254 and await get(O.Attributes.OnOff) is True)
    await cmd(O.Commands.Off()); ck("off", t.ring() == [0, 0, 0] and t.call("GET", "/status")[1]["led"]["on"] is False, t.ring())
    await cmd(O.Commands.On()); r = t.ring(); ck("on again, as before", r[0] > r[1] > 0 == r[2], r)
    for what, x, f in (("red by hue", K.Commands.MoveToHueAndSaturation(hue=0, saturation=254, transitionTime=0, **opt), "#ff0000"), ("blue by hue", K.Commands.MoveToHueAndSaturation(hue=169, saturation=254, transitionTime=0, **opt), "#0000ff"),
                       ("green by x and y", K.Commands.MoveToColor(colorX=int(.3 * 65536), colorY=int(.6 * 65536), transitionTime=0, **opt), "#00ff00"), ("warm white by temperature", K.Commands.MoveToColorTemperature(colorTemperatureMireds=370, transitionTime=0, **opt), "#ffac5b")):
        await cmd(x); time.sleep(1); g = t.call("GET", "/status")[1]["led"]["color"]; ck(what, max(abs(int(g[i:i+2], 16) - int(f[i:i+2], 16)) for i in (1, 3, 5)) <= 8, g)
    await cmd(L.Commands.MoveToLevel(level=25, transitionTime=0, **opt)); time.sleep(1); g = t.call("GET", "/status")[1]["led"]; ck("brightness", abs(g["dim"] * g["bright"] - .1) < .011, g)
    await cmd(L.Commands.MoveToLevel(level=254, transitionTime=20, **opt)); time.sleep(.9); mid = t.call("GET", "/status")[1]["led"]["dim"]; time.sleep(2.5); g = t.call("GET", "/status")[1]["led"]; ck("a two second fade", .15 < mid < .95 and g["dim"] == 1, (mid, g["dim"]))
    t.raw("PUT", "/files/m.thr", b"0 0\n1 1\n"); u = t.call("GET", "/status")[1]; print("memory", u["heap"], u["heap_low"]); ck("memory left", u["heap_low"] > 40000, (u["heap"], u["heap_low"]))
    for i in range(30): await cmd(L.Commands.MoveToLevel(level=20 + 7 * i, transitionTime=0, **opt))
    v = t.call("GET", "/status")[1]; ck("30 changes in a row cost no memory", v["heap"] > u["heap"] - 6000, v["heap"]); time.sleep(5); ck("no restart so far", log().count("rst:") == 1)
    t.q.terminate(); t.q.wait(); t.start(SECS, "matter-run.bin"); t.up(); t.login(); time.sleep(4); ck("remembers its home after a power cut", t.call("GET", "/matter")[1]["homes"] == 1)
    g = t.call("GET", "/status")[1]["led"]; ck("and its brightness", abs(g["dim"] - 223 / 254) < .02, g["dim"])
    for i in range(6):
        try: await cmd(O.Commands.Off()); break
        except Exception as e: print("again", type(e).__name__)
    ck("the home reaches it again", t.ring() == [0, 0, 0]); await cmd(O.Commands.On())
    ck("leaves every home when told", t.call("POST", "/matter/forget")[1]["homes"] == 0); time.sleep(2); ck("still up", t.call("GET", "/status")[0] == 200 and log().count("rst:") == 1)
try: asyncio.run(asyncio.wait_for(main(), SECS - 30))
except BaseException as e: ck("ran to the end", False, repr(e))
finally: t.q.terminate()
import re; print(re.findall(r".*(?:Guru|assert|abort|Backtrace|rst:0x[^1]).*", log())[:6]); t.result(); sys.stdout.flush(); os._exit(0)
