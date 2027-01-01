# Open sand table

A sand table draws pictures by rolling a ball through sand. This project has three parts:

- **Firmware** for the Oasis Mini sand table (ESP32-S3, 43 LEDs), which replaces what the maker put on it.
  The author has completed more than 100 drawings with it on their own table, without a drawing problem.
- **THRL**, a file format that ties the light to the drawing. It is meant for any sand table, not only this one.
  It has nothing to do with the `.thrl` files of Throughline, a screenwriting app.
- **An editor** that opens a drawing, shows it in sand and adds the light.

Everything runs on the table and in the browser. Nothing talks to the maker's servers.

> **The firmware is new, and it can damage the arm.** So far it runs on one real table. The short setup, for a table whose sensor is already known, has worked there.
> The steps of the full first setup, which every other table needs, have run there too, but not yet from start to finish in one go.
> What happens when a motor sticks has only run on an emulated table, because it can't be tried on a fully working one. Stay with your table during it, with a hand near the plug, and read
> [BENCH.md](oasis-lab/BENCH.md) and [BACKOUT.md](oasis-lab/BACKOUT.md) first. The editor and the file format need no table.

This is not made or endorsed by Grounded, the maker of the Oasis Mini. Much of what we know about the table comes from
[WillyGarage's work](https://github.com/WillyGarage/oasis-sand-table): see [CREDITS.md](CREDITS.md).

## Try the editor

With Node 20 or newer:

```bash
cd thrl-converter
npm ci
npm run dev      # then open http://127.0.0.1:5199
```

There is a drawing with light to open in `thrl-converter/examples/`.

## Try the table, without a table

The real firmware runs on an emulated table, with a page that shows the ball, the sand and the light. One click starts your own, with nothing to install:

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/mattbaylor/oss-sand-table?devcontainer_path=.devcontainer%2Femulated-table%2Fdevcontainer.json&quickstart=1)

It runs in your GitHub account, on the free hours that come with it, and only you can open it. The first start takes a minute or two.
[What it uses, and how to stop it](oasis-lab/emulated-table/README.md#in-your-browser-with-one-click). Or on your own computer, with Docker:

```bash
docker compose -f oasis-lab/emulated-table/compose.yaml up --build      # then open http://localhost:8480
```

**Working on the firmware? We suggest you try it here first**, and break something while you're at it: the page can make a motor stick or a sensor fail.
It has already paid off. The emulated table showed that when a motor sticks during the first setup, the arm can fold past its catch, before that could happen to a real one.
[More about it](oasis-lab/emulated-table/README.md)

## The light in your smart home

A separate build of the firmware speaks Matter, the standard that smart homes share. The table's ring then is a color light in your home's app: on and off, brightness and color,
in scenes and automations beside your other lamps. Drawings are still started on the table's page. It has been paired only on an emulated table, with a controller that
Home Assistant used, so far with no real table and no other home. The device isn't certified, so most homes ask for an extra step.
[What it can do, how to pair it, and what has been tried](oasis-lab/MATTER.md)

## What is here

| Folder | What |
|---|---|
| `oasis-lab/firmware/` | The firmware: arm, light, playlists, web page, live feed, MCP, optional [Matter](oasis-lab/MATTER.md). C, ESP-IDF 5.5 |
| `oasis-lab/format/` | **THRL**: a normal `.thr` track plus light, ball speed and rests. `THRL-1.md` is the locked format, `THRL-1.1.md` adds speed, rests and timed fades. With reference reader and test files |
| `rfc/` | Why THRL exists, what it is for and the choices behind it: [RFC 0001](rfc/0001-thrl.md), open for comments |
| `oasis-lab/page/` | The page the table serves. Lit 3 and TypeScript |
| `thrl-converter/` | The editor: opens SVG, `.thr` and `.thrl`, shows the drawing in sand, adds light, writes `.thrl` |
| `oasis-lab/emulated-table/` | The emulated table in a container, for anyone to run |
| `oasis-lab/harness/` | The table in QEMU, and the tests that run the real firmware on it |
| `oasis-lab/emulator/` | A stand-in for the original table's local commands |
| `oasis-lab/companion/` | An MCP server for a computer beside the table |
| `oasis-lab/tools/` | Backup, flashing, going back |

## Before you flash a table

The firmware is on the [releases page](https://github.com/mattbaylor/oss-sand-table/releases), and [which file is for what](oasis-lab/FILES.md) tells you which one to take. Don't load 1.0.0 or 1.0.1: their setup can end with the arm locked.
This is for people who know what they risk: it can damage the arm. Read the release's notes, [BACKOUT.md](oasis-lab/BACKOUT.md) and [BENCH.md](oasis-lab/BENCH.md) first.

- Make the backup first, twice. It is the only way back, and it holds your table's private key: keep it private and out of git.
- Get the ball and the sand ready. Let the original firmware do a full wipe, and pull the power plug when the ball is halfway out from the middle or a little further, never closer in. The first setup needs the ball that far out because the firmware can't tell yet which way is out, and smooth sand lets you see how the ball moves. We don't remember the original firmware moving the ball when the power comes back, but check before you install, and repeat this if the ball is closer in.
- The arm starts locked. The first setup measures your table with you watching, because no two are alike, and unlocks it only when everything fits.
- The ball goes to the middle, never through it. Past it the elbow meets a one-way catch.
- There is no warranty: if it breaks your table, that is your loss. Sections 15 and 16 of the [license](LICENSE) say so in full.

## Building

One script builds everything, on Linux or a Mac. `oasis-lab/build.sh` without a word lists what it can do.

| What | Command | Needs |
|---|---|---|
| Firmware for a real table | `oasis-lab/build.sh table` | [ESP-IDF 5.5.7](https://docs.espressif.com/projects/esp-idf/en/v5.5.7/esp32s3/get-started/), in `~/esp-idf` or where `IDF_PATH` says |
| The same with [Matter](oasis-lab/MATTER.md) | `oasis-lab/build.sh matter` | the same, and a few GB of disk |
| The web pages, into the firmware | `oasis-lab/build.sh pages` | Node 20 or newer |

With Docker, nothing needs installing: `docker run --rm -v "$PWD":/w -w /w espressif/idf:v5.5.7 oasis-lab/build.sh table`

The results are in `oasis-lab/out/`: `table-update.bin` is for a table that already runs this, under Settings. `table.bin` is for the first time, over USB, and wipes the whole table.
**[Which file is for what](oasis-lab/FILES.md)** explains every file that a build makes and a release carries.

Versions are fixed: ESP-IDF above, its components in `oasis-lab/firmware/dependencies.lock` and `dependencies.matter.lock`, the web packages in `thrl-converter/package-lock.json`.

**Tests** that need no table and no emulator: `npm test` in `thrl-converter`, and `python3 oasis-lab/format/compare1.py`.
The rest run the real firmware on an emulated table, on Linux: `oasis-lab/harness/README.md`.

`app.html.gz` and `editor.html.gz` in `oasis-lab/firmware/main/` are built from the sources here.

## License

Copyright (C) 2026 Matt Baylor. GNU General Public License, version 3 only: [LICENSE](LICENSE), with [a permission](LICENSE-EXCEPTION.md) to link Espressif's compiled radio libraries.
The three QEMU files in `oasis-lab/harness/qemu/` (`apply.py`, `esp32s3_oasis.c`, `esp32s3_oasis.h`) are under GPL-2.0-or-later. Files without a header, such as documents and examples, are under the same license as the rest, with two exceptions:

- The text of the THRL format (`THRL-1.md` and `THRL-1.1.md` in `oasis-lab/format/`, and the copy in `thrl-converter/test/fixtures/thrl1/`) and everything in `rfc/` are under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- The THRL test files (`oasis-lab/format/tests/` and `tests-1.1/`, and the copies in `thrl-converter/test/fixtures/thrl1/`) are under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Python programs stay under GPLv3.

Anyone may implement THRL. The author will not assert any patent claim against anyone for implementing it.

To send a change, read [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, read [SECURITY.md](SECURITY.md).
See also [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) and [CREDITS.md](CREDITS.md).
