# Security

## Reporting a problem

Use **Report a vulnerability** on this repository's [Security page](https://github.com/mattbaylor/oss-sand-table/security/advisories/new). Only you and the maintainer can see the report.
Please don't open an issue for it. One person looks after this in spare time, so there is no promised response time.

Say which version you used, what an attacker needs (the same WiFi, a web page you visit, a file you open), and how to repeat it.
Leave out your own passwords, keys and flash backups.

Fixes go into `main` and the next [release](https://github.com/mattbaylor/oss-sand-table/releases/latest). Older releases get none, so please try the newest one first.

## What the table does and doesn't protect

The table is meant for a home network. Don't make it reachable from the internet.

- Its page is HTTPS only, with a certificate the table makes itself. Your browser can't check it and warns you the first time, so someone already on your network could pose as the table then.
- Whoever can hold the button on the table and see its ring can sign in and choose a new password. That is on purpose.
- A flash backup holds the table's private key and may hold your WiFi password. Keep it private.

Worth reporting: getting in without the password or a key, a key doing more than it should, a web page or a `.thrl` file that takes over the table or the editor,
a file that pushes the arm past its limits, and anything that could change a release or run code in this repository's builds.
