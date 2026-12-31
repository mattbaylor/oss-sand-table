#!/bin/sh
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# Put the built site on a server: npm run build, then deploy/deploy.sh user@host. To go back, point "current" at an older release.
set -eu
to=${1:?"usage: deploy/deploy.sh user@host"}
cd "$(dirname "$0")/.."
test -f dist/index.html && test -f dist/editor/index.html || { echo "Run npm run build first." >&2; exit 1; }
name=$(date -u +%Y%m%d-%H%M%S); root=/srv/thrl.ing
chmod -R u=rwX,go=rX dist
rsync -rlt dist/ "$to:$root/releases/$name/"
# switch in one step, then keep the five newest
ssh "$to" "cd $root && ln -s releases/$name next && mv -T next current && ls -1d releases/* | sort -r | tail -n +6 | xargs -r rm -r --"
echo "Now serving $name"
