#!/bin/bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# Every harness test on the current build, at most three emulators at a time. Results in latest/ in FW_RUN (else ~/fw-run). About an hour and a half.
cd "$(dirname "$0")"; R="${FW_RUN:-$HOME/fw-run}"; T="$R/t-$(date +%m%d-%H%M%S)"; mkdir -p "$T"; ln -sfn "$T" "$R/latest"
run() { local n=$1; shift; "$@" > $T/$n.txt 2>&1; }
[ "$1" = arm ] || { run 1-auth python3 auth_test.py; run 2-good python3 setup_test.py 8090 good; }        # arm = only what needs no fresh start
i=8100; next() { i=$((i+1)); }
{ run 3-fw python3 fw_test.py; run 3-reach python3 reach_test.py; run 3-check python3 check_test.py; run 3-log python3 log_test.py; run 3-pace python3 pace_test.py 8266; for c in jam0:100 jam1:300 jam1:900 jam1:1900 sensor0 stop taps; do run 4-$c python3 setup_test.py 8101 $c; done; run 6-blind python3 setup_test.py 8101 blind; run 5-spec0 python3 spec_test.py 8191 0 3; } &
{ run 3-light python3 light_test.py; run 3-net python3 net_test.py; run 3-hook python3 hook_test.py; run 3-install python3 install_test.py; run 3-mcp python3 mcp_test.py; run 3-slow python3 slow_test.py; run 3-outline python3 outline_test.py; for c in swap rev0 sensor1 ring; do run 4-$c python3 setup_test.py 8102 $c; done; run 6-sound python3 setup_test.py 8102 sound; run 5-spec1 python3 spec_test.py 8192 1 3; } &
{ run 3-fuzz python3 fuzz_test.py 8187 $RANDOM 240; run 3-live python3 live_test.py 8176; run 3-list python3 list_test.py 8189; run 3-resend python3 resend_test.py 8188; run 3-scan python3 scan_test.py 8184; run 3-home python3 home_test.py 8206; run 3-power python3 power_test.py 8198; run 3-recover python3 setup_test.py 8103 recover; run 3-stop python3 stop_test.py 8186 400; for c in rev1 jam0:5000; do run 4-$c python3 setup_test.py 8103 $c; done; for c in jam0:4000 jam1:5000; do PORT=8103 run 4-draw-$c python3 fault_test.py $c; done; run 6-early python3 setup_test.py 8103 early; run 5-spec2 python3 spec_test.py 8193 2 3; } &
wait; grep -h -E "FAIL|RESULT|Error" $T/*.txt > $T/summary; echo done >> $T/summary
