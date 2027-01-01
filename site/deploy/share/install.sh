#!/bin/sh
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# Put the sharing service on the website's server: npm run share, then deploy/share/install.sh user@host [APP_ID CLIENT_ID KEY-FILE].
# The three are needed the first time only. Also after a change to the service or the check. The user must be allowed to sudo.
set -eu
to=${1:?"usage: deploy/share/install.sh user@host [APP_ID CLIENT_ID KEY-FILE]"}; app=${2:-}; client=${3:-}; key=${4:-}
case "$app$client" in *[!A-Za-z0-9._]*) echo "APP_ID and CLIENT_ID are letters, digits and dots." >&2; exit 2 ;; esac
[ -z "$key" ] || grep -q 'PRIVATE KEY' "$key" || { echo "$key isn't a key file from GitHub." >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd); test -f "$here/../../dist-share/share.mjs" || { echo "Run npm run share first." >&2; exit 1; }
there=$(ssh "$to" mktemp -d); scp -q "$here/../../dist-share/share.mjs" "$here/thrl-share.service" "$to:$there/"
ssh "$to" "set -e; sudo install -d -m 755 /etc/thrl-share /opt/thrl-share
sudo install -m 644 $there/share.mjs /opt/thrl-share/; sudo install -m 644 $there/thrl-share.service /etc/systemd/system/; rm -r $there
sudo test -s /etc/thrl-share/pass-secret || openssl rand -hex 32 | sudo sh -c 'umask 077; cat > /etc/thrl-share/pass-secret'"
# the key goes straight from here to its place, and never lies in a folder on the way
[ -z "$key" ] || ssh "$to" "sudo sh -c 'umask 077; cat > /etc/thrl-share/app-key.pem'" < "$key"
[ -z "$app" ] || printf 'APP_ID=%s\nCLIENT_ID=%s\n' "$app" "$client" | ssh "$to" "sudo sh -c 'cat > /etc/thrl-share/settings'"
ssh "$to" "sudo systemctl daemon-reload; sudo systemctl enable -q thrl-share; sudo systemctl restart thrl-share; sleep 2; curl -fsS http://127.0.0.1:8090/share/; echo"
