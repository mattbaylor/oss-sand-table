# Backout plan — getting the real table back to stock

**No custom firmware goes on the real table until this is done and verified.**
This is the one step software can't do for you: it needs a USB cable to the table.


## The idea

Before changing anything, take a **full dump of the table's 16 MB flash**. That
dump is the only complete way back to stock — it holds the factory firmware
*and* the table's own identity (device certificate + private key), which can't
be re-downloaded. Keep it safe and private; never commit it or share it.

## What you need

- The table open enough to reach its USB/UART port on the ESP32-S3 board.
  ([WillyGarage's](https://github.com/WillyGarage/oasis-sand-table) teardown photos show where it is.)
- A USB cable and `esptool` (`pip install esptool`).
- The right serial port (`ls /dev/tty.usbserial*` or `/dev/tty.usbmodem*` on the
  Mac after plugging in).

> Use esptool version 5 or newer. It writes its commands with hyphens (`read-flash`,
> `flash-id`, `image-info`, `write-flash`). The one-command, read-only path is **`tools/dump_flash.sh`** — it does the
> two reads + compare + security check + image-info below, writing to
> `~/oasis-firmware/` (outside git). The raw commands are kept here for reference.

## 1. Full backup (do this first, twice)

```bash
esptool --port <PORT> --chip esp32s3 read-flash 0 0x1000000 oasis-mini-STOCK-16MB.bin
```

Then do it again to a second file and compare — a good dump is reproducible:

```bash
esptool --port <PORT> --chip esp32s3 read-flash 0 0x1000000 oasis-mini-STOCK-16MB-verify.bin
cmp oasis-mini-STOCK-16MB.bin oasis-mini-STOCK-16MB-verify.bin && echo "identical — good backup"
```

Record the chip + flash details for the restore command:

```bash
esptool.py -p <PORT> flash_id
```

**Store `oasis-mini-STOCK-16MB.bin` somewhere safe and private** (it contains the
device private key). Do **not** put it in this repo or any shared location.

## 2. Note the partition layout

From WillyGarage's notes the storage (LittleFS) partition on their unit was at
`0x510000`; confirm yours before trusting any offset:

```bash
esptool.py -p <PORT> read_flash 0x8000 0xc00 ptable.bin
python3 -m esptool --chip esp32s3 image_info --version 2 ptable.bin  # or: gen_esp32part.py ptable.bin
```

Keep `ptable.bin` next to the backup.

## 3. Restore (only if something goes wrong)

Write the full image back:

```bash
esptool --port <PORT> --chip esp32s3 write-flash 0x0 oasis-mini-STOCK-16MB.bin
```

If a later write touched only the storage partition, restoring just that region
from the backup is enough and faster, but the full write above always works.

## Verify the backup is usable *before* relying on it

A backup you haven't checked isn't a backout plan. Confirm the dump looks like a
real ESP32-S3 image before doing anything else to the table:

```bash
python3 -m esptool --chip esp32s3 image_info oasis-mini-STOCK-16MB.bin | head
```

It should report valid image segments and the ESP32-S3 chip. If it errors, the
dump is bad — re-read it (check the cable and that the chip is in download mode)
and don't go further.

## Ground rules

1. **Back up before anything.** No write to the table before step 1 passes.
2. **Secure-boot / flash-encryption:** if `flash_id` / `image_info` show either
   is enabled, stop — a plain re-flash may not restore cleanly, and that changes
   the whole plan. (WillyGarage's unit had both off; yours may differ.)
3. **Don't take a firmware update from the maker** in between: a new version could
   turn on secure boot, and then this plan no longer holds.
4. The dump is a **secret** — device private key inside. Private storage only.
