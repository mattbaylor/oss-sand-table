#!/bin/bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# Used by .devcontainer/emulated-table in a GitHub codespace, where the container runs GitHub's own program and not ours.
# start: the table, in the background. show: where it is, and then what it says.
LOG=/tmp/sand-table.log; RUN=/opt/table/run.py
case "$1" in
  start) setsid flock -n /tmp/sand-table.lock bash -c "exec python3 -u $RUN > $LOG 2>&1" < /dev/null > /dev/null 2>&1 & sleep 1 ;;      # the lock: one table, however often this is asked
  show)
    D="${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
    printf '\n\n   Your sand table is ready. Open it here:\n\n   \033[1;33mhttps://%s-8480.%s\033[0m\n\n   Only you can open it. Done? Stop or delete the codespace on https://github.com/codespaces\n   What the table says, from here on:\n\n' "$CODESPACE_NAME" "$D"
    exec tail -n 5 -F "$LOG" ;;
esac
