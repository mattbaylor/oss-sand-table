#!/bin/bash
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# The tests of a daily build, inside the container that daily.py starts: /src is the source, /daily this folder, /fr images and results. Four emulators at a time.
# Each test leaves a line in /fr/results: name|group|ok or FAIL|seconds|tries. A failed one gets a second try, alone at the end, and the note says so.
export QEMU_DIR=/q FW_RUN=/fr; mkdir -p /w /fr/log /fr/fresh; tar -C /src -cf - harness format | tar -C /w -xf -; cp /daily/swap_test.py /w/harness/qemu/; cd /w/harness/qemu; : > /fr/results
once() {     # once <try> <group> <name> <command...>
  local try=$1 g=$2 n=$3 s=$(date +%s) p; shift 3; touch /fr/log/$n-$try.start
  setsid timeout 5400 "$@" > /fr/log/$n-$try.txt 2>&1 & p=$!; wait $p
  pkill -9 -s $p     # a test that broke off leaves its table running, and the next one on that port would talk to it
  if grep -q '^RESULT.*PASS' /fr/log/$n-$try.txt && ! grep -q '^FAIL' /fr/log/$n-$try.txt; then echo "$n|$g|ok|$(( $(date +%s) - s ))|$try" >> /fr/results; return 0; fi
  mkdir -p /fr/log/$n-$try; find /fr -maxdepth 1 -name '*serial.log' -newer /fr/log/$n-$try.start -exec cp {} /fr/log/$n-$try/ \;     # the next try writes over them; other lanes' are among them
  [ $try = 2 ] && echo "$n|$g|FAIL|$(( $(date +%s) - s ))|2" >> /fr/results; return 1
}
: > /fr/again
run() { once 1 "$@" || { echo "$*" >> /fr/again; return 1; }; }        # the second try comes at the end, when the computer is quiet
now() { once 1 "$@" || once 2 "$@"; }        # for what the others wait for
S="python3 setup_test.py"
# Tests that only newer source has. What is in this list has to have a result at the end, or it counts as failed.
new=(); grep -q 'slip:N' setup_test.py && new+=(slip:3 slip:8); grep -q '"no-further"' setup_test.py && new+=(no-further); late=(); grep -q '"lost-blind"' setup_test.py && late+=(lost-no lost-blind); grep -q '"lost-untapped"' setup_test.py && late+=(lost-untapped lost-far)
olds=(); grep -q old_releases upgrade_test.py && olds=(/older/*.bin)
for c in "${new[@]}" "${late[@]}"; do echo "setup-${c//:/-}"; done > /fr/also; for o in "${olds[@]}"; do [ -f "$o" ] && echo "upgrade-$(basename $o .bin)"; done >> /fr/also; [ -f log_test.py ] && echo log >> /fr/also
now arm first-start python3 auth_test.py || exit 1
cp /fr/locked.bin /fr/fw.bin /fr/fw-update.bin /fr/fresh/
# Four workers take the tests from one list, the long ones first, so that none of them is left with a long row at the end. @ is the worker's own number in the port.
all_of_it() {
  for c in "${new[@]}"; do echo "arm setup-${c//:/-} $S 81@4 $c"; done
  [ "$1" = good ] && echo "arm setup-good $S 80@0 good"
  for c in "${late[@]}" blind; do echo "arm setup-${c//:/-} $S 81@4 $c"; done
  for p in cut far lost; do echo "arm home-$p python3 home_test.py 82@1 $p"; done
  for c in late:45:430 recover again:cut:last; do echo "arm setup-${c//:/-} $S 81@4 $c"; done
  echo "arm swap python3 swap_test.py 83@0 /release/fw.bin /release/fw-update.bin"
  for o in "${olds[@]}"; do [ -f "$o" ] && echo "arm upgrade-$(basename $o .bin) python3 upgrade_test.py 84@0 $o"; done
  for p in save rest; do echo "arm home-$p python3 home_test.py 82@1 $p"; done
  echo "arm power-cut python3 power_test.py 85@0"; [ -f log_test.py ] && echo "arm log python3 log_test.py 86@0"
  for c in stop pushed sensor0 sensor1 jam1:300 jam0:100; do echo "arm setup-${c//:/-} $S 81@4 $c"; done
}
take() { flock 8; IFS= read -r t < /fr/list; sed -i 1d /fr/list; flock -u 8; [ -n "$t" ]; } 8> /fr/list.lock
worker() { local t; while take; do t=${t//@/$1}; [[ $t == *setup-good* ]] && export FW_RUN=/fr/fresh || export FW_RUN=/fr; run $t; done; }
# ready.bin is a table that has been set up. With one from an earlier run the others needn't wait half an hour for it: they get this build's program in it.
if [ -f /fr/ready.bin ]; then bash splice.sh; all_of_it good > /fr/list; else FW_RUN=/fr/fresh now arm setup-good $S 8090 good || exit 1; cp /fr/fresh/ready.bin /fr/ready.bin; all_of_it > /fr/list; fi
for w in 1 2 3 4; do worker $w & done
wait
while read -r t <&9; do [[ $t == *setup-good* ]] && export FW_RUN=/fr/fresh || export FW_RUN=/fr; once 2 $t; done 9< /fr/again; export FW_RUN=/fr
# Last, when the computer is quiet: one table for the page test, which runs in a real browser outside. The little relay below brings its port out.
python3 page_hold.py locked.bin 900 8270 > /fr/log/hold.txt 2>&1 &
until grep -q READY /fr/log/hold.txt; do sleep 1; kill -0 $! 2>/dev/null || break; done
python3 -u - <<'P' &
import socket, threading
def pipe(a, b):
    try:
        while d := a.recv(65536): b.sendall(d)
    except OSError: pass
    for s in (a, b):
        try: s.shutdown(socket.SHUT_RDWR)
        except OSError: pass
l = socket.create_server(("0.0.0.0", 18270), backlog=50)
while True:
    a, _ = l.accept()
    try: b = socket.create_connection(("127.0.0.1", 8270), 5)
    except OSError: a.close(); continue
    b.settimeout(None)      # the 5 seconds were for connecting: an update takes longer to send, and the table says nothing until it has all of it
    for x in ((a, b), (b, a)): threading.Thread(target=pipe, args=x, daemon=True).start()
P
touch /fr/page-ready; for _ in $(seq 890); do [ -f /fr/page-done ] && break; sleep 1; done; exit 0
