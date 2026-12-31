#!/bin/bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# table.sh METHOD PATH [file]: one request to the real table. OASIS_KEY_FILE is a mode 600 file holding a program key,
# so that the key never shows on a command line. TABLE is its address, sandtable.local when not given. A path with a space fails.
curl -sk -m 15 -X "$1" -H @<(printf 'Authorization: Bearer %s' "$(cat "${OASIS_KEY_FILE:?}")") ${3:+--data-binary @"$3"} "https://${TABLE:-sandtable.local}$2"; echo
