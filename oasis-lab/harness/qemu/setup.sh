#!/bin/bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# Get Espressif's QEMU, put our board models in, and build it (Linux; about ten minutes and 2 GB).
#   Debian or Ubuntu first: sudo apt install git build-essential ninja-build pkg-config python3-venv libglib2.0-dev libpixman-1-dev libslirp-dev libgcrypt20-dev
# It goes to QEMU_DIR (else ~/esp-qemu-src), where fw.sh looks for it. After a change to our models, run this again.
set -euo pipefail
Q="${QEMU_DIR:-$HOME/esp-qemu-src}"; TAG=esp-develop-9.2.2-20261109; HERE="$(cd "$(dirname "$0")" && pwd)"
[ -d "$Q" ] || git clone --depth 1 --branch "$TAG" https://github.com/espressif/qemu.git "$Q"
python3 "$HERE/apply.py" "$Q"; cd "$Q"
[ -f build/build.ninja ] || ./configure --target-list=xtensa-softmmu --enable-slirp --disable-docs --disable-werror
ninja -C build qemu-system-xtensa
