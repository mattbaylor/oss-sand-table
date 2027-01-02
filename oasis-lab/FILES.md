# Which file is for what

Everything a build makes, or a release carries. Most people need one of the first two.

| You want to | Take | How |
|---|---|---|
| **Update a table that already runs this firmware** | `table-update.bin` | On the table's page: Settings, **Version**. Nothing to open, no cable |
| **Put this firmware on a table for the first time** | `table.bin` | Over USB, after the backup. Read [BACKOUT.md](BACKOUT.md) and [BENCH.md](BENCH.md) first |
| Have the light in your smart home too | `table-matter-update.bin` or `table-matter.bin` | The same two ways. [What Matter does](MATTER.md) |

All of them are in the [newest release](https://github.com/mattbaylor/oss-sand-table/releases/latest). From version 1.1 on, the table's page says when there is a newer one. "Install" there gets the file for your table by itself. Read its notes and the top of the [main README](../README.md) before you load one. You can also [build the files yourself](../README.md#building), and they have the same names.

## The two kinds of firmware file

**A file with `-update` in its name is only the program,** under 2 MB. The table takes it over the network, by its owner, and keeps your drawings, playlists, password, WiFi and arm setup.
If the new version doesn't stay up for half a minute, the table goes back to the one before. Don't write this file to the table over USB.

**A file without `-update` is the whole 16 MB memory of the table.** It goes in over USB with `tools/flash_ours.sh`. It wipes everything that was there, also on a table that already
runs this firmware: drawings, playlists, password, WiFi and the arm's setup. So use it once. After that, take the update file. The table's page refuses this one, because it's too big.

To change between the normal build and the one with Matter, load the other one's `-update` file. We haven't tried that on a real table.

## What is in a release

| File | What it is | Who needs it |
|---|---|---|
| `table-update.bin` | The program | Anyone whose table already runs this firmware |
| `table.bin` | The whole memory, with that same program in it | Anyone starting from the maker's firmware |
| `table-matter-update.bin` | The program, with Matter | The same as the first, for a smart home |
| `table-matter.bin` | The whole memory, with Matter | The same as the second, for a smart home |
| `SHA256SUMS-table.txt`, `SHA256SUMS-matter.txt` | Checksums of the files above, one list for each build | Anyone who wants to check that a download arrived whole |
| `licenses.zip` | The license of this firmware, the notices for what is built into it, and the exact versions of those parts | Anyone who passes the firmware on, or wants to know what is in it. The table doesn't need it |
| Source code (zip, tar.gz) | The repository at that version. GitHub adds these two by itself | Anyone who wants to read or build it |

To check a download, put the list beside it and run this on a Mac:

```bash
shasum -a 256 --ignore-missing -c SHA256SUMS-table.txt
```

On Linux it is `sha256sum --ignore-missing -c SHA256SUMS-table.txt`. It should say "OK" after the file's name. This finds a damaged download. It can't prove who made the file, because the list comes from the same place.

## What `build.sh` makes

`oasis-lab/build.sh <what>` puts its files in `oasis-lab/out/`. Git ignores that folder.

| Command | Makes | For |
|---|---|---|
| `build.sh table` | `table.bin`, `table-update.bin` | a real table |
| `build.sh matter` | `table-matter.bin`, `table-matter-update.bin` | a real table, with Matter |
| `build.sh emulator` | `fw.bin`, `fw-update.bin` | the [emulated table](emulated-table/README.md) and the tests. **Never for a real table** |
| `build.sh matter-emulator` | `matter.bin`, `matter-update.bin` | the [Matter test](harness/README.md). **Never for a real table** |
| `build.sh pages` | `app.html.gz` and `editor.html.gz`, in `firmware/main/` | the table's page and the editor it serves. They are in git and go into every firmware, so you need this only after changing a page |

The folders `firmware/build*` hold what the compiler leaves behind. They save time on the next build, and you can delete them.

## What GitHub keeps of each run

Every build on GitHub keeps its files for 90 days, at the bottom of the run's page under "Artifacts". You have to be signed in to GitHub to get them. They are for trying a change before it is in a release:

| Artifact | Holds |
|---|---|
| `firmware-table`, `firmware-matter` | the two files of that build, its checksums, and a `licenses` folder |
| `firmware-emulator` | the same for the emulated table |

A tag such as `v1.0` makes a draft release out of the first two. A person reads it and publishes it.

## Not from a build

`oasis-mini-STOCK-16MB….bin` is the backup you make of your own table before the first flash. It is the only way back to the maker's firmware, and it holds your table's private key: never share it.
