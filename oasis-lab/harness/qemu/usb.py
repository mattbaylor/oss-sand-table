# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""The table's USB port, for rehearsing the bench tools (run on the harness VM as root; nothing here touches the real table).
usb.py IMAGE load [BYTES_PER_SECOND]   the chip waits in its own loader; every new connection resets it, as the USB cable's reset line does
usb.py IMAGE run [SECONDS]             the firmware in the image starts normally; its messages go to IMAGE.log, its coils and ring to IMAGE.jsonl"""
import os, socket, subprocess, sys, threading, time
img, mode, n = sys.argv[1], sys.argv[2], float((sys.argv + ["0"])[3]); H = os.environ.get("HARNESS_HOME", os.path.expanduser("~" + os.environ.get("SUDO_USER", ""))) + "/"; os.umask(0o077)
cmd = [H + "esp-qemu-src/build/qemu-system-xtensa", "-L", H + "esp-qemu-src/pc-bios", "-machine", "esp32s3", "-display", "none", "-drive", f"file={img},if=mtd,format=raw"]
if mode == "run":
    q = subprocess.Popen(cmd + ["-m", "2M", "-nic", "user,model=open_eth,restrict=on,hostfwd=tcp:127.0.0.1:5643-:443", "-serial", f"file:{img}.log", "-monitor", "none"], env={**os.environ, "OASIS_TRACE": img + ".jsonl"})
    try: q.wait(n or None)
    except subprocess.TimeoutExpired: q.terminate(); q.wait()
    sys.exit()
q = subprocess.Popen(cmd + ["-global", "driver=esp32s3.gpio,property=strap_mode,value=0x07", "-nic", "none", "-serial", "tcp:127.0.0.1:5601,server,nowait", "-monitor", "tcp:127.0.0.1:5602,server,nowait"])
time.sleep(2); mon = socket.create_connection(("127.0.0.1", 5602)); threading.Thread(target=lambda: [None for _ in iter(lambda: mon.recv(999), b"")], daemon=True).start()
srv = socket.create_server(("127.0.0.1", 5600)); print("waiting", flush=True)
def pump(a, b):
    free = time.time()
    try:
        while d := a.recv(1024 if n else 65536):
            if n: free = max(free, time.time()) + len(d) / n; time.sleep(max(0, free - time.time()))
            b.sendall(d)
    except OSError: pass
    for s in (a, b):
        try: s.shutdown(socket.SHUT_RDWR)
        except OSError: pass
while True:
    c, _ = srv.accept(); mon.sendall(b"system_reset\n"); time.sleep(.4); s = socket.create_connection(("127.0.0.1", 5601)); c.setsockopt(6, 1, 1); s.setsockopt(6, 1, 1); print(time.strftime("%T"), "connected, chip reset", flush=True)
    t = [threading.Thread(target=pump, args=x, daemon=True) for x in ((c, s), (s, c))]; [x.start() for x in t]; [x.join() for x in t]; c.close(); s.close()
