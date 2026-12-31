#!/bin/bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# Says what the build workflow has to build, as two lines for GITHUB_OUTPUT: pages=yes|no and firmware=[...].
# EVENT and PRIVATE come from the workflow. When in doubt it says everything.
set -euo pipefail
ALL='["table","matter","emulator"]'
say() { echo "pages=$1"; echo "firmware=$2"; echo "Pages: $1. Firmware: $2. $3" >&2; exit; }
[ "$PRIVATE" = true ] || say yes "$ALL" "The repository is public, so all of it"
case "$EVENT" in
  pull_request) BASE=HEAD^1 ;;
  push)
    [[ "$GITHUB_REF" = refs/tags/* ]] && say yes "$ALL" "A release"
    # Not simply the commit before: its run may have been cancelled by this one
    BASE="$(gh run list -R "$GITHUB_REPOSITORY" --workflow build.yml --branch main --event push --status success -L 1 --json headSha -q '.[0].headSha')" || BASE=
    [ -n "$BASE" ] && git fetch -q --depth 1 origin "$BASE" || say yes "$ALL" "No earlier good run to compare with" ;;
  *) say yes "$ALL" "Asked for by hand" ;;
esac
CHANGED="$(git diff --name-only "$BASE" HEAD)"; echo "$CHANGED" >&2
has() { grep -qE "$1" <<< "$CHANGED"; }
PAGES=no; MATTER=
has '^(thrl-converter|oasis-lab/page)/|\.html\.gz$|^oasis-lab/build\.sh|^\.github/(workflows/|what-to-build)' && PAGES=yes
# The pages are packed into the firmware as they are, so a new page alone needs no compiler
FIRMWARE="$(grep -E '^oasis-lab/(firmware/|build\.sh)|^\.github/(workflows/|what-to-build)' <<< "$CHANGED" | grep -vE '\.(html\.gz|md)$' || true)"
[ -n "$FIRMWARE" ] || say "$PAGES" '[]' "No firmware source changed"
[ "$EVENT" = push ] && say "$PAGES" "$ALL" "The firmware changed since the last good run on main"
has '^oasis-lab/firmware/.*matter|^oasis-lab/tools/get_matter' && MATTER=',"matter"'
say "$PAGES" "[\"table\"$MATTER]" "The rest is built after the merge, or with Run workflow"
