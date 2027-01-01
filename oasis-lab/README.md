# Oasis lab

The firmware and everything around it. The [main README](../README.md) says what each folder is.

- [BACKOUT.md](BACKOUT.md): the backup, and the way back to the original firmware. First of all.
- [BENCH.md](BENCH.md): the first start on a real table, step by step, and what we rely on.
- [DESIGN.md](DESIGN.md): the parts, how they fit together, and why.
- [FILES.md](FILES.md): every file a build or a release has, and which one you need.
- [MATTER.md](MATTER.md): the light in a smart home: what it can do, how to pair it, and what has been tried.
- [format/THRL-1.md](format/THRL-1.md) and [format/THRL-1.1.md](format/THRL-1.1.md): the file format. [format/LIVE-FEED.md](format/LIVE-FEED.md): the live feed.
- [emulated-table/README.md](emulated-table/README.md): our firmware on an emulated table, in a container. The place to try a change first.
- [harness/README.md](harness/README.md): the emulator underneath, and the tests.

## A stand-in for the original table

`emulator/oasis_table.py` answers the original table's local commands, so that a Home Assistant integration or a script can be tried without a table.

```bash
python3 emulator/oasis_table.py      # http://localhost:8714/ui        or: docker compose up --build
```

The top of that file lists the commands and settings. `?LEDSTATE=`, `?DUMPSTATE=` and `/ui` are ours, not the table's.
