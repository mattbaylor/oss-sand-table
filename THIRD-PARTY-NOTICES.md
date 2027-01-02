# Third-party notices

## In the web pages
The table's page, the editor and the converter contain [Lit](https://lit.dev) (`lit`, `lit-html`, `lit-element`, `@lit/reactive-element`), copyright 2017 Google LLC.
The built pages carry this notice as well.

```text
BSD 3-Clause License

Copyright (c) 2017 Google LLC. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

The table's page also contains [compare-versions](https://github.com/omichelsen/compare-versions), which tells the newer of two version numbers:

```text
The MIT License (MIT)

Copyright (c) 2015-2021 Ole Michelsen

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## In the firmware
The build fetches these; their source is not in this repository. Whoever hands out a built firmware image must pass these notices on with it.

| Part | License |
|---|---|
| [ESP-IDF](https://github.com/espressif/esp-idf) 5.5, Espressif Systems | Apache-2.0, `licenses/Apache-2.0.txt`. It contains other projects, such as FreeRTOS, lwIP, mbed TLS and cJSON, each with its own notice: see [its list](https://docs.espressif.com/projects/esp-idf/en/v5.5/esp32s3/COPYRIGHT.html) |
| Espressif's WiFi and radio libraries, which come with ESP-IDF in compiled form | See `LICENSE-EXCEPTION.md` |
| [espressif/mdns](https://components.espressif.com/components/espressif/mdns) | Apache-2.0 |
| [joltwallet/littlefs](https://github.com/joltwallet/esp_littlefs) | MIT, below |
| [littlefs](https://github.com/littlefs-project/littlefs) | BSD-3-Clause, below |
| [esp_matter](https://github.com/espressif/esp-matter) 1.6.1, only in a build with Matter; `oasis-lab/tools/get_matter.py` fetches and changes it | Apache-2.0 |

### joltwallet/littlefs
```text
Copyright 2020 Brian Pugh

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

### littlefs
```text
Copyright (c) 2022, The littlefs authors.  
Copyright (c) 2017, Arm Limited. All rights reserved.

Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

-  Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.
-  Redistributions in binary form must reproduce the above copyright notice, this
   list of conditions and the following disclaimer in the documentation and/or
   other materials provided with the distribution.
-  Neither the name of ARM nor the names of its contributors may be used to
   endorse or promote products derived from this software without specific prior
   written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON
ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## On the website
The site (`site/`) also serves the fonts [Atkinson Hyperlegible Next](https://github.com/googlefonts/atkinson-hyperlegible-next) and [Mono](https://github.com/googlefonts/atkinson-hyperlegible-next-mono),
copyright 2020-2024 their project authors, under the SIL Open Font License 1.1 (`site/public/fonts-license.txt`).

## For testing only
`oasis-lab/harness/qemu/apply.py`, `esp32s3_oasis.c` and `esp32s3_oasis.h` extend [Espressif's QEMU](https://github.com/espressif/qemu) and quote a few lines of it. They are under GPL-2.0-or-later,
unlike the rest of this repository. QEMU as a whole is under version 2 of the GPL (`licenses/GPL-2.0.txt`). None of it goes into the firmware.

## In the container of the emulated table
`oasis-lab/emulated-table/Dockerfile` builds an image. Nothing of it is in this repository, but whoever passes the image on must pass these on with it. The image holds its own sources in `/usr/src`.

| Part | License |
|---|---|
| [Espressif's QEMU](https://github.com/espressif/qemu), with our board model | GPL-2.0, `licenses/GPL-2.0.txt`; some files under others, listed in its `LICENSE` |
| The ESP32-S3's start-up code (`esp32s3_rev0_rom.bin`), as it comes with that QEMU | Espressif publishes its [ROM files](https://github.com/espressif/esp-rom-elfs) under Apache-2.0, `licenses/Apache-2.0.txt` |
| Our firmware and page | As above: what is in the firmware and in the web pages |
| [Debian](https://www.debian.org/legal/licenses/), with Python, GLib, pixman, libslirp and libgcrypt | Each package's own, in the image under `/usr/share/doc` |
