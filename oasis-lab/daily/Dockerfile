# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# What daily.py runs the tests in: the emulator and the small tools the harness calls. The first part comes from emulated-table/Dockerfile, --target qemu.
ARG QEMU=sand-table-daily-qemu
FROM ${QEMU} AS qemu
FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
RUN apt-get update && apt-get install -y --no-install-recommends python3 libglib2.0-0t64 libpixman-1-0 libslirp0 libgcrypt20 zlib1g iproute2 netcat-openbsd procps openssl psmisc && rm -rf /var/lib/apt/lists/*
COPY --from=qemu /out/qemu-system-xtensa /q/build/qemu-system-xtensa
COPY --from=qemu /out/pc-bios /q/pc-bios
