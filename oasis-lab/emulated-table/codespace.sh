#!/bin/bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# What the terminal of a GitHub codespace runs, each time someone opens it: fetch the table if there is none yet, or build it if this branch has none to fetch, start it, say where it is, and then show what it says.
# What the table says also keeps the codespace awake: see awake() in run.py.
set -euo pipefail
cd "$(dirname "$0")"
say() { printf '\n   %s\n' "$@"; }
LOG="${TMPDIR:-/tmp}/sand-table-build.log"; AT="https://$CODESPACE_NAME-8480.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
for _ in {1..30}; do docker info > /dev/null 2>&1 && break; sleep 1; done      # Docker starts a moment after the codespace does
READY="ghcr.io/mattbaylor/oss-sand-table/emulated-table:$(git branch --show-current 2> /dev/null | tr / -)"      # .github/workflows/build.yml puts it there
if ! docker image inspect sand-table-emulator > /dev/null 2>&1 && git diff --quiet HEAD 2> /dev/null; then
  say "Fetching your sand table: the emulated chip, the firmware and the pages." ""
  docker pull "$READY" && docker tag "$READY" sand-table-emulator || say "There is none ready-made for this branch."
fi
if ! docker image inspect sand-table-emulator > /dev/null 2>&1; then
  say "Building your sand table: the emulated chip, the firmware and the pages." "This happens only the first time and takes about ten minutes. You can leave this open and come back." ""
  docker compose build > "$LOG" 2>&1 & B=$!; T=$SECONDS
  while kill -0 $B 2> /dev/null; do printf '\r   Still building: %d:%02d ' $(((SECONDS - T) / 60)) $(((SECONDS - T) % 60)); sleep 1; done
  wait $B || { tail -n 30 "$LOG"; say "The build failed. Its last lines are above, and all of it is in $LOG." "To try again: bash oasis-lab/emulated-table/codespace.sh"; exit 1; }
fi
docker compose up -d --no-build 2> /dev/null && for _ in {1..60}; do curl -sf -o /dev/null "http://localhost:${WINDOW_PORT:-8480}" && break; sleep 1; done
curl -sf -o /dev/null "http://localhost:${WINDOW_PORT:-8480}" || { docker compose logs --tail 30; say "The table didn't start. What it said is above."; exit 1; }
printf '\n\n   \033[1mYour sand table is ready. Open it here:\033[0m\n\n   \033[1;33m%s\033[0m\n' "$AT"
say "Only you can open it. Done? Stop or delete the codespace on https://github.com/codespaces" "What the table says, from here on:" ""
exec docker compose logs -f --no-log-prefix --tail 5
