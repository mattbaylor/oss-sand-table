#!/bin/bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# Put the Matter build into a signed-in image and pair it with a controller on a closed network. Needs no rights and changes nothing on this computer.
# First: `build.sh matter-emulator` with OUT set to FW_RUN, ready.bin from fault_test.py good, and a controller in MATTER_CTL (else ~/matter-ctl):
#   python3 -m venv ~/matter-ctl; ~/matter-ctl/bin/pip install home-assistant-chip-core==2025.7.0 home-assistant-chip-clusters==2025.7.0
#   mkdir ~/matter-ctl/paa, and into it the two Chip-Test-PAA-*-Cert.der files from credentials/development/paa-root-certs of
#   https://github.com/project-chip/connectedhomeip
export MATTER_CTL="${MATTER_CTL:-$HOME/matter-ctl}"; HERE="$(cd "$(dirname "$0")" && pwd)"
cd "${FW_RUN:-$HOME/fw-run}"; cp ready.bin ready-matter.tmp
dd if=matter.bin of=ready-matter.tmp bs=4096 count=9 conv=notrunc status=none; dd if=matter.bin of=ready-matter.tmp bs=65536 skip=2 seek=2 count=64 conv=notrunc status=none; mv ready-matter.tmp ready-matter.bin
cd "$HERE"; PYTHONPATH=. unshare -rn "$MATTER_CTL/bin/python" matter_test.py "$@"
