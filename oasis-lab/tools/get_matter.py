# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""Fetch Espressif's Matter component (Apache 2.0) and fit it to the table.   get_matter.py <new folder>
Then build with OASIS_MATTER=<that folder>. Four changes, each checked: if a new version differs, this stops."""
import hashlib, io, os, sys, urllib.request, zipfile
URL = "https://components-file.espressif.com/components/espressif/esp_matter/1.6.1~1/espressif__esp_matter-v1.6.1_1.zip"; SHA = "14df17461ed36b80199eccd5dd23783b5b7ab74d18355e1bcf9c302b2cf54aa8"
top = os.path.join(sys.argv[1], "espressif__esp_matter"); assert not os.path.exists(top), top + " is there already"
data = open(sys.argv[2], "rb").read() if len(sys.argv) > 2 else urllib.request.urlopen(URL).read()
assert hashlib.sha256(data).hexdigest() == SHA, "not the file this was written for"
z = zipfile.ZipFile(io.BytesIO(data)); assert all(not n.startswith("/") and ".." not in n.split("/") for n in z.namelist()); z.extractall(top)
def change(path, old, new, to=None):
    p = os.path.join(top, path); t = open(p).read(); assert t.count(old) == 1, (path, old, t.count(old)); a = t.index(old); b = t.index(to, a) if to else a + len(old); open(p, "w").write(t[:a] + new + t[b:])
E = "connectedhomeip/connectedhomeip/src/platform/ESP32/"
# The table joins its network by itself (net.c).
change(E + "NetworkCommissioningDriver_Ethernet.cpp", "CHIP_ERROR ESPEthernetDriver::Init(", "CHIP_ERROR ESPEthernetDriver::Init(NetworkStatusChangeCallback *) { return CHIP_NO_ERROR; }\n\n", "} // namespace NetworkCommissioning")
# Name lookup was left out of builds without Matter's own WiFi.
change("CMakeLists.txt", "if((CONFIG_USE_MINIMAL_MDNS) OR ((NOT CONFIG_ENABLE_WIFI_STATION) AND (NOT CONFIG_ENABLE_WIFI_AP)))", "if(CONFIG_USE_MINIMAL_MDNS)")
# Matter would rename the table, and https://sandtable.local would stop working.
change(E + "ESP32DnssdImpl.cpp", "    if (strcmp(service->mHostName, \"\") != 0)\n    {\n        VerifyOrExit(mdns_hostname_set(service->mHostName) == ESP_OK, error = CHIP_ERROR_INTERNAL);\n    }\n", "    /* the table keeps its own name */\n")
change(E + "ESP32DnssdImpl.cpp", "GetProtocolString(service->mProtocol), service->mHostName,\n", "GetProtocolString(service->mProtocol), nullptr,\n")
print("ready:", top)
