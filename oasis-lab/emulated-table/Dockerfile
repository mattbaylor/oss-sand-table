# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
# The emulated table that anyone can run. Build it with compose.yaml beside this file, or from the top folder of the repository:
#   docker build -f oasis-lab/emulated-table/Dockerfile -t sand-table-emulator .
# Base images are fixed by their digest, because a tag can be moved.

FROM node:24-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6 AS window
WORKDIR /w
COPY thrl-converter thrl-converter
COPY oasis-lab/page oasis-lab/page
COPY site/public/icon.svg site/public/
RUN cd thrl-converter && npm ci --ignore-scripts && ln -s ../../thrl-converter/node_modules ../oasis-lab/page/node_modules && cd ../oasis-lab/page && npm run window

FROM espressif/idf:v5.5.7@sha256:aa17bee083eb2dddc80b9e42303da1b37c2339cec539fcb38ebf32c5c3e5cafe AS firmware
WORKDIR /w
COPY oasis-lab/build.sh oasis-lab/
COPY oasis-lab/format/*.md oasis-lab/format/
COPY oasis-lab/firmware oasis-lab/firmware
# Git's history isn't in here, so the version comes from outside: --build-arg OASIS_VERSION=...
ARG OASIS_VERSION=
RUN OASIS_VERSION="$OASIS_VERSION" OUT=/out bash oasis-lab/build.sh emulator

FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979 AS qemu
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git build-essential ninja-build pkg-config python3-venv libglib2.0-dev libpixman-1-dev libslirp-dev libgcrypt20-dev xz-utils
COPY oasis-lab/harness/qemu/setup.sh oasis-lab/harness/qemu/apply.py oasis-lab/harness/qemu/esp32s3_oasis.c oasis-lab/harness/qemu/esp32s3_oasis.h /w/
RUN QEMU_DIR=/qemu bash /w/setup.sh && mkdir -p /out/pc-bios && strip -o /out/qemu-system-xtensa /qemu/build/qemu-system-xtensa && cp /qemu/pc-bios/esp32s3_rev0_rom.bin /out/pc-bios/
# QEMU is under the GPL, version 2, so its source goes along with it: with our changes in, and what the build fetched
RUN mkdir /src && tar -C / --exclude=qemu/build --exclude=.git -cJf /src/qemu-with-our-changes.tar.xz qemu && cp /qemu/COPYING /qemu/COPYING.LIB /qemu/LICENSE /src/

FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
RUN apt-get update && apt-get install -y --no-install-recommends python3 libglib2.0-0t64 libpixman-1-0 libslirp0 libgcrypt20 zlib1g && rm -rf /var/lib/apt/lists/* && useradd -u 1000 -m table && mkdir /data && chown table /data
COPY --from=qemu /out /opt/qemu
COPY --from=qemu /src /usr/src/qemu
COPY --from=firmware /out/fw.bin /opt/table/
COPY --from=window /w/oasis-lab/page/dist-window/window.html /opt/table/
COPY oasis-lab/emulated-table/run.py oasis-lab/harness/qemu/measures.py /opt/table/
# Our own source, all that this image was made from
COPY . /usr/src/oss-sand-table
LABEL org.opencontainers.image.title="Emulated sand table" org.opencontainers.image.source="https://github.com/mattbaylor/oss-sand-table" org.opencontainers.image.licenses="GPL-3.0-only AND GPL-2.0-only AND Apache-2.0"
USER table
VOLUME /data
EXPOSE 8480 8443
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD ["python3", "-c", "import urllib.request as u; u.urlopen('http://localhost:8480/', timeout=4)"]
CMD ["python3", "-u", "/opt/table/run.py"]
