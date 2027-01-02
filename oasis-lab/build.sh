#!/bin/bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# Build everything here, on Linux or a Mac.   oasis-lab/build.sh <what>
#   pages             the table's page and the editor, into the firmware (needs Node 20 or newer)
#   table             the firmware for a real table
#   matter            the same, with Matter
#   emulator          the firmware for the emulated table (harness/)
#   matter-emulator   the same, with Matter
# Firmware needs ESP-IDF 5.5.7: https://docs.espressif.com/projects/esp-idf/en/v5.5.7/esp32s3/get-started/
# IDF_PATH says where it is (else ~/esp-idf). Or without installing it, from the top folder of the repository:
#   docker run --rm -v "$PWD":/w -w /w espressif/idf:v5.5.7 oasis-lab/build.sh table
# Results go to OUT (else oasis-lab/out): NAME.bin is the whole 16 MB flash, for the first time over USB; NAME-update.bin is what the
# table takes under Settings. The Matter component is fetched once, into OASIS_MATTER (else firmware/build-matter-source).
set -euo pipefail
WHAT="${1:-}"; HERE="$(cd "$(dirname "$0")" && pwd)"; FW="$HERE/firmware"; OUT="${OUT:-$HERE/out}"; IDF_WANTED=5.5.7
case "$WHAT" in
  pages)
    cd "$HERE/../thrl-converter"; [ node_modules/.package-lock.json -nt package-lock.json ] || npm ci      # also when a package was added since
    [ -e "$HERE/page/node_modules" ] || ln -s ../../thrl-converter/node_modules "$HERE/page/node_modules"
    cd "$HERE/page"; npm run build; npm run editor; exit ;;
  emulator)        DIR=build;                 NAME=fw;           DEFAULTS="sdkconfig.defaults" ;;
  table)           DIR=build-table;           NAME=table;        DEFAULTS="sdkconfig.defaults;sdkconfig.table" ;;
  matter-emulator) DIR=build-matter-emulator; NAME=matter;       DEFAULTS="sdkconfig.defaults;sdkconfig.matter" ;;
  matter)          DIR=build-matter;          NAME=table-matter; DEFAULTS="sdkconfig.defaults;sdkconfig.table;sdkconfig.matter" ;;
  *) sed -n '4,16s/^# \{0,1\}//p' "$0"; exit 2 ;;
esac
export IDF_PATH="${IDF_PATH:-$HOME/esp-idf}"
[ -f "$IDF_PATH/export.sh" ] || { echo "ESP-IDF isn't in $IDF_PATH. Install version $IDF_WANTED, or set IDF_PATH." >&2; exit 1; }
set +u; . "$IDF_PATH/export.sh" > /dev/null; set -u
V="$(idf.py --version 2>/dev/null | grep -oE '[0-9]+\.[0-9]+(\.[0-9]+)?' | head -1)"
[ "$V" = "$IDF_WANTED" ] || echo "Warning: this is ESP-IDF $V. Everything here was built and tested with $IDF_WANTED." >&2
case "$WHAT" in
  matter*)
    export OASIS_MATTER="${OASIS_MATTER:-$FW/build-matter-source}"
    [ -d "$OASIS_MATTER/espressif__esp_matter" ] || python3 "$HERE/tools/get_matter.py" "$OASIS_MATTER" ;;
  *) unset OASIS_MATTER ;;
esac
cd "$FW"; mkdir -p "$OUT"
# What the table says it runs: the release's tag, or how far past it this is. OASIS_VERSION says it where there is no git.
VERSION="${OASIS_VERSION:-$(git -c safe.directory='*' describe --tags --match 'v*' --always --dirty 2>/dev/null || echo unversioned)}"; VERSION="${VERSION#v}"; echo "Version $VERSION"
# Settings are made from the defaults only when there are none yet. So when a default changed, start again.
for d in ${DEFAULTS//;/ }; do [ "$DIR/sdkconfig" -nt "$d" ] || rm -f "$DIR/sdkconfig"; done
idf.py -B "$DIR" -DSDKCONFIG="$DIR/sdkconfig" -DSDKCONFIG_DEFAULTS="$DEFAULTS" -DPROJECT_VER="$VERSION" build
(cd "$DIR" && python -m esptool --chip esp32s3 merge_bin --fill-flash-size 16MB -o "$OUT/$NAME.bin" @flash_args)
cp "$DIR/oasis.bin" "$OUT/$NAME-update.bin"
echo "Done:"; ls -l "$OUT/$NAME.bin" "$OUT/$NAME-update.bin"
