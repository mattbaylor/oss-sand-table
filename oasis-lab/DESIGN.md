# How it is built, and why

Firmware for the Oasis Mini that draws `.thr` files with light tied to the drawing, and is controlled from its own page, without a cloud.
What has been checked on a real table, and what hasn't, is in [BENCH.md](BENCH.md).

## Hardware

ESP32-S3 with 16 MB of flash and 2 MB of extra memory.

| GPIO | What |
|---|---|
| 7, 8, 9, 10 | shoulder motor: coil A+, A-, B+, B- (DRV8833) |
| 1, 2, 3, 4 | elbow motor, the same |
| 14, 34 | both drivers awake while high |
| 13 | home sensor: high with the shoulder on its mark and the elbow not folded too far |
| 37 | button, low while pressed |
| 38 | ring of 43 WS2812 LEDs, green first |

The pin map is [WillyGarage's](../CREDITS.md) and was confirmed at the bench. The arm has two equal links, a shoulder and an elbow. The elbow's belt runs over the
shoulder, so the elbow motor has to follow a fifth of every shoulder move. The motors are driven with sine and cosine duties on their coils, not with step pulses.

## The parts

- **Motion** (`motion.c`, `kin.c`): homing, the first setup (its decisions are in `setup.c`) and the drawing, on a processor core of its own. Its first duty is that nothing a file, a page or a
  fault can do drives the elbow into its catch. Read the top of `motion.c` before changing anything there.
- **Drawing** (`player.c`, `thrl.c`, `playlist.c`): reads a file, feeds the arm point by point, and tells the light how far the drawing is.
- **Light** (`led.c`): one color and level for each LED. Level is steep near dark, so dim values are blended between two steps, about 200 times a second.
- **Page, sign-in and commands** (`web.c`, `auth.c`, `api.c`, `live.c`, `hooks.c`, `mcp.c`): HTTPS only, with the table's own certificate. The page's source is in `page/`.
- **Matter** (`matter.cpp`): the ring as a color light in a smart home, only in builds made with it. [MATTER.md](MATTER.md) says what it does and what has been tried.

## The file format

THRL 1, **locked 2026-12-29**: [format/THRL-1.md](format/THRL-1.md). One text file, a normal `.thr` plus light rows, each tied to a point of the drawing.
`format/thrl1.py` is the reference. `format/compare1.py` holds the firmware's reader to it and to the shared files in `format/tests/`.
`format/examples/` has three drawings with light. `format/v1/` is the retired draft, with its own reader, tests and examples: the editor still opens such files. The table only plays files; making them is the editor's work (`thrl-converter/`).

## Flash and updates

Two program slots of 4 MB (0x20000 and 0x420000) and 7.9 MB of LittleFS storage at 0x820000. SPIFFS stalled for over 15 seconds when large files were replaced.
The program runs from the extra memory, so a flash write doesn't freeze it. A build with Matter still freezes, with about 0.9 MB free.
An update goes in over the network, by the owner only, and counts as good after 30 seconds up. Otherwise the next start goes back to the old one.
[BACKOUT.md](BACKOUT.md) is the way back to the original firmware.
