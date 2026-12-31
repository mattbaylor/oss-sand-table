# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# What the tools here share, so that they work on Linux and on a Mac. They source this file.
export PATH="$HOME/.local/bin:$PATH"
command -v esptool > /dev/null || { echo "!! esptool is missing. Install version 5 or newer: pipx install esptool"; exit 1; }
md5of() { if command -v md5sum > /dev/null; then md5sum < "$1" | cut -d' ' -f1; else md5 -q "$1"; fi; }
sizeof() { wc -c < "$1" 2>/dev/null | tr -d ' '; }
first_port() { ls /dev/cu.usbserial-* /dev/cu.wchusbserial* /dev/cu.usbmodem* /dev/ttyUSB* /dev/ttyACM* 2>/dev/null | head -1; }
