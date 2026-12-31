#!/bin/bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# When the harness runs on another computer: copy firmware, format and tests there, into HARNESS_DIR (else sand-table) in the home folder.
# vm.sh says which computer. There, everything is as here:   tools/vm.sh 'sand-table/harness/qemu/fw.sh build'
cd "$(dirname "$0")/.."; export COPYFILE_DISABLE=1; D="${HARNESS_DIR:-sand-table}"
tar $(tar --version | grep -q bsdtar && echo --no-xattrs) -czf - --exclude 'build' --exclude 'build-*' --exclude managed_components --exclude __pycache__ --exclude firmware/sdkconfig --exclude firmware/sdkconfig.old \
  build.sh tools/get_matter.py firmware format harness companion | bash tools/vm.sh "mkdir -p '$D' && tar xzf - -C '$D'" 2>&1 | grep -v LIBARCHIVE
exit "${PIPESTATUS[1]}"
