#!/bin/sh
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# Brings the approved drawings to the website: fetch what was merged, check it again with this server's own copy of the check, and switch
# to it in one step. Run by thrl-drawings.timer as a user that can write nowhere else.
set -eu
from=${1:?"usage: fetch.sh REPOSITORY"}; check=/opt/thrl-drawings/check.mjs; cd "$STATE_DIRECTORY"
# no hooks, no links and nothing asked for: the repository's content is only ever read
export GIT_TERMINAL_PROMPT=0 GIT_CONFIG_NOSYSTEM=1 HOME="$STATE_DIRECTORY"
g() { git -c core.hooksPath=/dev/null -c core.symlinks=false -C repository "$@"; }
test -d repository/.git || git init -q -b main repository
g fetch -q --depth 1 --no-tags "$from" main
now="$(g rev-parse FETCH_HEAD) $(sha256sum < $check)"
test "$now" != "$(cat published 2>/dev/null)" || exit 0
g checkout -q -f --detach FETCH_HEAD; g clean -qfdx
name=$(date -u +%Y%m%d-%H%M%S); mkdir -p releases; rm -rf releases/new
node $check publish repository/drawings releases/new
chmod -R u=rwX,go=rX releases/new; mv releases/new "releases/$name"
ln -sfn "releases/$name" next; mv -T next current; echo "$now" > published
ls -1d releases/* | sort -r | tail -n +4 | xargs -r rm -r --
