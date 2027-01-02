# A tested build of work that isn't released yet

`daily.py` makes an update file to try on a real table before the release: one each morning while a release is being made, or one with a single urgent fix.
It never talks to a table, and it never pushes, tags or publishes. A person loads the file.

| Command | What goes in |
|---|---|
| `python3 oasis-lab/daily/daily.py` | `main`, and the branches named in `next.md`. Does nothing if that hasn't changed since the last run |
| `python3 oasis-lab/daily/daily.py urgent <branch or commits>` | the last published release and that fix, nothing else. The branch has to start from the release's tag |
| the same with `--plan` | says what would go in, and stops there |
| the same with `--again` | builds and tests even if nothing changed |

## What it does

1. Puts the source together in a folder of its own (`~/sand-table-daily/daily` or `urgent`). A branch that doesn't fit with the ones before it is left out, and the note says so.
   Where two branches clash, the run writes a `.clash` file in `~/sand-table-daily/clashes`. What belongs there goes in a `.settled` file of the same name, and from then on both fit.
2. Builds the pages, the firmware for the emulated table and the firmware for a real one. The version reads `1.1-daily.20270102` or `1.0.3-try.01021430`, and the table shows it under Settings, Version.
3. Runs the tests, on [emulated tables](../harness/README.md): the first setup, homing, a dead, stuck or unfelt sensor, a stuck motor, power cuts, and the page in a real browser.
   `swap_test.py` goes from the last release to this build, back and forth again. Settings, drawings, keys and the arm's place must stay each time, also after a power cut.
4. Puts the file in `~/Downloads`, with a note beside it: what is new, what to try, what is known not to work, and how to go back. The last release's file lies there too.

**If a test of the arm or of the way back fails, there is no file.** The note then says which one. A failure of the page test or the log test alone doesn't hold the file back, but the note names it.
Four tests run at a time. The workers take them from one list, the long ones first. Where the source has the tests for it, the build also goes straight onto tables that run each of the last releases.
A failed test on an emulated table gets a second try, alone at the end, and the note says when one needed it.

These tests don't replace the whole suite (`harness/qemu/all.sh`), which a release still needs. And no emulated table proves what a real arm does: the file is for somebody who stands beside the table.

## next.md

It lies in `~/sand-table-daily`, outside git. `Version: 1.1` is the release that is being made. Then one entry for each branch, in the order in which they go in:

```
## branch-name
New: what it does.
Try: what to do on the table to see it.
Known: what doesn't work yet.
```

## What it needs

git, `gh` (signed in), Docker, Node, a C compiler, [uv](https://docs.astral.sh/uv/) and Chrome, on a Mac. The first run also builds the emulator, and takes longer.
`DAILY_DIR` and `HAND_OVER` name other folders than `~/sand-table-daily` and `~/Downloads`.

To start it each morning on a Mac, use launchd (`StartCalendarInterval`): a run that was due while the Mac slept starts when it wakes. Give it two hours and a half.
macOS doesn't let a background job write in `~/Downloads`, so point `HAND_OVER` at another folder, and put a link to that folder in Downloads.
