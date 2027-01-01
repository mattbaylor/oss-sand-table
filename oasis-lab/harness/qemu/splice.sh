#!/bin/bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# Put the newest build into ready.bin (signed in, arm unlocked) without repeating the first-start tests. Only while the flash layout is the same.
cd "${FW_RUN:-$HOME/fw-run}"; cp ready.bin spliced.tmp
dd if=fw.bin of=spliced.tmp bs=4096 count=9 conv=notrunc status=none
dd if=fw.bin of=spliced.tmp bs=65536 skip=2 seek=2 count=${APP:-64} conv=notrunc status=none
mv spliced.tmp ready.bin; cd - > /dev/null; python3 -c "import table; table.place(\"ready.bin\", 2000)"
