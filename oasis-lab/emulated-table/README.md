# The emulated table

A sand table without the table: the real firmware runs on an emulated chip, and a page shows what you would see standing beside it.
Use it to try the project before you own a table, or to try a change to the firmware before it goes near a real one.

## In your browser, with one click

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/mattbaylor/oss-sand-table?devcontainer_path=.devcontainer%2Femulated-table%2Fdevcontainer.json&quickstart=1)

This makes a [codespace](https://docs.github.com/en/codespaces/about-codespaces/what-are-codespaces): a computer at GitHub that belongs to your account. You need a GitHub account and nothing else. Keep the smallest machine it offers, press "Create codespace" and wait
a minute or two. An editor opens, and the text at the bottom of it shows how far it is. Then the table's window opens by itself, or the text gives its address if your browser holds back new windows.

- **What it costs:** GitHub gives every personal account [free hours each month](https://docs.github.com/en/billing/concepts/product-billing/github-codespaces): 120, and the smallest machine uses two of them per hour. Without a payment method on your account it simply stops there.
  With one, GitHub may charge you beyond that, unless you set a budget of zero.
- **Who can see it:** only you, signed in to GitHub. Leave both ports private, because the window has no sign-in of its own.
- **Stopping it:** it stops by itself after half an hour in which nothing happens, and the button brings the same table back. While the ball is moving and the window is open it stays awake. To be rid of it, delete it on
  [github.com/codespaces](https://github.com/codespaces); GitHub does that too after 30 days without use, unless you changed that.

It fetches [the image](https://github.com/mattbaylor/oss-sand-table/pkgs/container/oss-sand-table%2Femulated-table) that our checks built from this source and tried. On a branch of your own there is none, so it builds one there, which takes about ten minutes.
After a change in the codespace, `docker compose -f oasis-lab/emulated-table/compose.yaml up -d --build` in its terminal puts your version in.

## On your own computer

You need [Docker](https://docs.docker.com/get-started/get-docker/), 8 GB of free memory for the first build and about 20 GB of disk while it runs. From the top folder of the repository:

```bash
docker compose -f oasis-lab/emulated-table/compose.yaml up --build
```

The first build takes a while, mostly to fetch the compiler and build the emulator. Later ones only build what changed.

Then open **http://localhost:8480**. That is the window: the ball, the sand and the light falling across it, as seen from above, and what you could do with your hands. It has a link to the table's own page,
https://localhost:8443, where you sign in, set up the arm and send drawings. The browser warns about its certificate, because the table makes that itself.

## No two tables are alike

A new table gets its measures by lot, inside the range the firmware should accept: where the arm stands, where the sensor is and when it lets go, the play in the elbow,
the length of the arm, and which way the ring is turned. So the first setup has something to find out, and you answer its questions by looking at the ball, as with a real table.
It takes about half an hour, also as with a real table.

"Take a new table" draws another one and forgets the password, setup and drawings. Its seed is under "This table's measures". To get the same table again, on another computer too:
`TABLE_SEED=4711` in front of the command above, before the first start.

The table is kept between runs, in a Docker volume. `docker compose -f oasis-lab/emulated-table/compose.yaml down --volumes` throws it away.

## Trying a change to the firmware

Run the command above again. The new firmware goes into the table you have, and its password, setup and drawings stay. "Take a new table" tries it from the very beginning.

Then **break something**: the list in the window makes a motor stick or turn backwards, swaps the motors, or gives the sensor a fault. The firmware should notice and stop.
The window says so in red if the elbow ever folds as far as the catch, which on a real table can damage the arm. `OASIS_FAULT` in
[`esp32s3_oasis.c`](../harness/qemu/esp32s3_oasis.c) lists what can be broken.

What the firmware logs over USB is in the container's log. The full tests are in [the harness](../harness/README.md).

## What it can't tell you

- There is no weight, friction or missed step. **A change that works here can still be wrong on a table.** [BENCH.md](../BENCH.md) is what comes between.
- The ranges are our own, around the one table we measured, with WillyGarage's figures for the sensor's width and the catch. Nobody has measured many tables.
- There is no radio. The WiFi form works, but only pretends: any name, and the password `harness-pass`.
- The table can be called but can't call anyone. So it doesn't know the time, and its messages to other programs go nowhere.

## On a server

The window has no sign-in, because whoever can see a table may read the code off its ring. So both ports answer only on the computer that runs the container. Leave it that way,
and reach a server through SSH, from your own computer:

```bash
ssh -L 8480:localhost:8480 -L 8443:localhost:8443 you@your-server
```

Ports taken? Put `WINDOW_PORT=` and `TABLE_PORT=` in front of the command, and use the same numbers on both sides of the tunnel.

## Testing it

With the container running, `python3 oasis-lab/emulated-table/test.py` goes through it as a person would, with nothing to go by but the window: the code on the ring, the first setup,
a drawing, a power cut. It takes the table you have for it, and leaves a new one. `test.py quick` leaves out the setup and takes a few minutes.

`python3 oasis-lab/emulated-table/codespace_test.py` starts a second container that believes it is in a codespace, and tries who is let in there.

## Licenses

The container holds separate programs, each under its own license: our firmware, window and launcher (GPLv3), and Espressif's QEMU with our board model in it (GPLv2). QEMU only runs the
firmware; neither is part of the other. It also has the start-up code of the chip, which comes with Espressif's QEMU.
The source of QEMU with our changes is inside the image, in `/usr/src/qemu`, and ours in `/usr/src/oss-sand-table`. If you pass the image on, leave them in.
