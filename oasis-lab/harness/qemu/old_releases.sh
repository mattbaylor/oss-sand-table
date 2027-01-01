#!/bin/bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# Build older releases for the emulated table, for upgrade_test.py.   old_releases.sh <folder> v1.0.0 v1.0.1 ...      Needs git and the tags.
# Each one's whole flash goes to <folder>/<tag>.bin. What is there already isn't built again.
set -euo pipefail
TO="$1"; shift; mkdir -p "$TO"; TO="$(cd "$TO" && pwd)"; TOP="$(cd "$(dirname "$0")" && git rev-parse --show-toplevel)"
for tag; do
  [ -s "$TO/$tag.bin" ] && continue
  rm -rf "$TO/src"; mkdir "$TO/src"; git -C "$TOP" archive "$tag" | tar -x -C "$TO/src"
  OUT="$TO/src/out" OASIS_VERSION="$tag" bash "$TO/src/oasis-lab/build.sh" emulator > "$TO/$tag.log" 2>&1 || { tail -20 "$TO/$tag.log"; exit 1; }
  mv "$TO/src/out/fw.bin" "$TO/$tag.bin"; rm -rf "$TO/src"; echo "$tag built"
done
