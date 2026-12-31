#!/bin/bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# vm.sh 'command': run it on the computer with the harness. HARNESS_VM is user@address, HARNESS_KEY an SSH key file if one is needed.
# Both can stand in tools/local.env, which git ignores.
E="$(dirname "$0")/local.env"; [ -f "$E" ] && . "$E"
exec ssh -o ConnectTimeout=8 ${HARNESS_KEY:+-i "$HARNESS_KEY"} "${HARNESS_VM:?set it to user@address}" "$@"
