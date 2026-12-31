#!/bin/sh
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# Put the check and the regular fetch on the website's server: npm run check:drawings, then deploy/drawings/install.sh user@host.
# Also after a change to the check. The user must be allowed to sudo.
set -eu
to=${1:?"usage: deploy/drawings/install.sh user@host"}; cd "$(dirname "$0")"; test -f ../../dist-check/check.mjs || { echo "Run npm run check:drawings first." >&2; exit 1; }
there=$(ssh "$to" mktemp -d); scp -q ../../dist-check/check.mjs fetch.sh thrl-drawings.service thrl-drawings.timer "$to:$there/"
ssh "$to" "set -e; cd $there
command -v git node >/dev/null || sudo apt-get install -y --no-install-recommends git nodejs
id thrl-drawings >/dev/null 2>&1 || sudo useradd --system --home-dir /var/lib/thrl-drawings --shell /usr/sbin/nologin thrl-drawings
sudo install -D -m 644 check.mjs /opt/thrl-drawings/check.mjs; sudo install -m 755 fetch.sh /opt/thrl-drawings/fetch.sh
sudo install -m 644 thrl-drawings.service thrl-drawings.timer /etc/systemd/system/; cd /; rm -r $there
sudo systemctl daemon-reload; sudo systemctl enable -q --now thrl-drawings.timer; sudo systemctl start thrl-drawings.service
ls /var/lib/thrl-drawings/current/"
