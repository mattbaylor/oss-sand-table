# Test harness

Runs our firmware in QEMU, on Linux. Nothing here touches a table.

## From nothing to a tested build

In `oasis-lab/harness/qemu`, on Debian or Ubuntu, with ESP-IDF 5.5.7 installed (the main README):

```bash
bash setup.sh          # Espressif's QEMU with our board models; its top lists the packages it needs
bash fw.sh build       # our firmware, for the emulated table
bash all.sh            # every test, about an hour and a half. Results in ~/fw-run/latest/summary, which ends in "done"
```

`FW_RUN` moves the images and results elsewhere. The traces take up to 0.7 MB a second, about 15 GB for all tests.

On a Mac, or when the harness runs on another computer: put its address in `tools/local.env` (`HARNESS_VM=user@address`), copy everything there with `tools/push.sh`, and run it with
`tools/vm.sh 'sand-table/harness/qemu/fw.sh build'`.

## The tests one by one

| What | Command, in `harness/qemu` |
|---|---|
| Ours: first start, sign-in, certificate, keys. Makes `locked.bin` | `python3 auth_test.py` |
| Ours: the first setup, done by an emulated person who sees only the ball and the ring. Makes `ready.bin`, which the rest need | `python3 setup_test.py 8090 good` |
| Ours: the same on a table with random measures, or one that must be refused; prints its seed | `python3 setup_test.py <port> sound\|blind\|early\|swap\|rev0\|... [seed]` |
| Ours: the first setup's decisions, on 440,000 made-up tables and people; on any computer | the two commands at the top of `firmware/test_setup.c` |
| Ours: a motor jams while drawing | `python3 fault_test.py jam0:4000 jam1:5000` |
| Ours: drawing and light (2 min) | `python3 fw_test.py` |
| Ours: WiFi setup, safeguards, light by hand, button, lost password (can run beside it) | `python3 net_test.py` |
| Rehearse going back to stock | `sudo bash restore.sh` (20 min) |
| Ours: THRL 1 light (bad, old and missing light, 48,072 rows, 1,024 LEDs, dim values) | `python3 light_test.py` |
| Ours: webhooks, updates, falling back | `python3 hook_test.py` |
| Ours: the table gets a release by itself, and what goes wrong on the way | `python3 install_test.py` |
| Ours: the live feed, against the pins | `python3 live_test.py <port> [image] [sample.jsonl]` |
| Ours: Stop always stops | `python3 stop_test.py <port> <secs> [image]`; the first frozen build lost 3 of 2,906 |
| Ours: every THRL 1 test file, drawn | `python3 spec_test.py <port> <part> <parts> [names]`; compares the ring with the reference reader |
| Ours: malformed and oversized messages | `python3 fuzz_test.py <port> <seed> <secs>`; `READY=` picks another image |
| Ours with Matter, paired on a closed network with the Python controller that Home Assistant used before its Matter Server 9 | `OUT=~/fw-run ../../build.sh matter-emulator`, then `bash matter.sh`; its top says what it needs |
| Ours: homing with a sensor the elbow doesn't switch, and after power cuts | `python3 home_test.py` |
| Ours: MCP on the table itself | `python3 mcp_test.py`; the official client: `companion/test_direct.py` |
| Ours: slow and silent connections | `python3 slow_test.py` |
| Ours: the small outlines behind the page's pictures, also while it draws | `python3 outline_test.py [folder with drawings]` |
| Ours: start again and again, the motors must move | `python3 stall_test.py 8181 420` |
| Picture of the sand from a trace | `python3 -I sand.py <trace.jsonl> <out.svg>` |

MCP companion test: start `IMG=ready.bin bash fw.sh run 110`, take `key` and `fingerprint` from `~/fw-run/key.json`, then in `oasis-lab`
`OASIS_URL=https://127.0.0.1:8080 OASIS_KEY=... OASIS_FINGERPRINT=... uv run companion/test_mcp.py`.

The emulated table serves HTTPS on 8080 and plain HTTP (a redirect only) on 9080. The gates before flashing are in `../BENCH.md`.

After a rebuild, `bash splice.sh` puts the new program into `ready.bin` without a fresh sign-in and first setup. After a change of flash layout, run
`auth_test.py` and `setup_test.py 8090 good` instead.

## What is simulated, and what a pass does not prove
- **LED wire (RMT):** data is decoded from the real register traffic. When emulated code refills the buffer late the model
  waits (`late` in the trace), where a real chip would send garbage. So LED *content* is tested, LED *timing* is not.
- **Motors (LEDC):** position comes from coil duties. There is no inertia, friction, missed step or hard stop,
  and the scale and directions are our own assumptions (`../BENCH.md` lists each with its source).
  Folding the elbow as far as WillyGarage's catch (the nearer figure, 494 steps) is reported as `catch` in the trace, not stopped.
  `OASIS_FAULT` breaks it on purpose. Both motors running backwards passes every test: only an eye can catch that.
- **Home sensor (GPIO13):** high only while the shoulder is in its window (178 steps wide, WillyGarage's figure) and the elbow is
  not folded over 460 steps past the centre, as measured on a real table. Where the arm starts is invented (`OASIS_HOME`).
  `OASIS_TABLE` sets another place for the elbow, another catch, and play in the elbow.
- **WiFi and Bluetooth:** none. The firmware uses QEMU's network card and a stand-in
  radio in the harness. The table build starts its WiFi code in QEMU, but joining a network has never been tried.

## Own device and rehearsal
- `qemu/usb.py`: an emulated chip as a USB port, so `tools/dump_flash_chunked.sh`, `flash_ours.sh` and `restore_stock.sh` can be rehearsed unchanged. Set HOME to another folder first, so a rehearsal backup never lands in `~/oasis-firmware`.
- `qemu/resend_test.py`: stop, send and play at once.
