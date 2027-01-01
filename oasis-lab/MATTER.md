# The light in your smart home, with Matter

[Matter](https://csa-iot.org/all-solutions/matter/) is a standard that smart homes share. With it, the ring of LEDs becomes an ordinary color light in your home's app,
beside the lamps you already have. It works over your own network, and the table needs no account or cloud for it.

Matter is in a build of its own. A table with the normal build doesn't have it, and its settings don't mention it.

> **How far this is tried:** only on an emulated table, with one controller: the Python one that Home Assistant used until version 9 of its Matter Server.
> No table has been paired over real WiFi, and nobody has tried Google Home, Alexa, Apple Home or today's Home Assistant. [The details](#what-has-been-tried) are below.
> If you try one, please tell us in an issue how it went.

## What it can do

| In your home's app | On the table |
|---|---|
| On and off | The ring goes dark, or comes back as it was. A drawing goes on in the dark |
| Brightness | The table's own dimmer. It dims a drawing's light too, and keeps its colors. Fades work |
| Color, or a white from warm to cool | One color for the ring. It replaces the light of the drawing until the next drawing with light starts, or until you choose "Use the drawing's light again" on the table's page |

It goes both ways: what you change on the table's page shows in the home's app within about half a second.
While a drawing plays its own light, the app shows the dimmer correctly but not the colors, because a Matter light has only one.

A few things people use a light like this for:

- **With the sun:** on at sunset, off at bedtime.
- **In a scene:** dim the table together with the lamps when a film starts.
- **As a signal:** turn the ring red when the washing machine is done.
- **By voice,** if your home has an assistant that can control Matter lights.

In Home Assistant, the first one looks like this. Use the name your Home Assistant gave the light:

```yaml
automation:
  - alias: Sand table light at sunset
    triggers:
      - trigger: sun
        event: sunset
    actions:
      - action: light.turn_on
        target:
          entity_id: light.sand_table
        data:
          brightness_pct: 40
```

## What it can't do

- **Move the ball.** Matter sees a light, not a sand table: it can't start, pause or stop a drawing. Use the table's page for that. A program can do it too, through MCP
  at `https://sandtable.local/mcp` with a key from Settings. The other way round, webhooks (Settings, Messages to other programs) can tell Home Assistant when a drawing starts or ends.
- **Light single LEDs,** or light from one side. That is what the table's page and THRL files are for.
- **Update the table.** New firmware goes in under Settings, as always.

## Get the build

From the top folder of the repository, with [what the README lists](../README.md#building) and a few GB of free disk:

```bash
oasis-lab/build.sh matter
```

That makes two files in `oasis-lab/out/`: `table-matter.bin` for the first time over USB, and `table-matter-update.bin` for a table that already runs this firmware (Settings, Version).
The [newest release](https://github.com/mattbaylor/oss-sand-table/releases/latest) has both files too, beside the normal ones: [which file is for what](FILES.md). Everything in [Before you flash a table](../README.md#before-you-flash-a-table) applies here too.

## Pair it

The table must be on your WiFi already. There is no Bluetooth in this: the table joins the network by its own setup, and Matter finds it there.

1. On the table's page, sign in and open Settings, **Smart home**.
2. Press **Pair with a home**. The page shows a code of 11 digits, which works for 15 minutes.
3. In your home's app, add a Matter device and type that code. There is no QR code.
4. The page then says "paired".

The code is made new each time and works for one home. To add a second one, press the button again. Up to five can be paired at once.
Only the owner, signed in on the page, can open pairing: a program's key can't. At any other time nothing can pair.

**Leave every home** makes the table forget all of them. Then remove the light in each app as well: the app may go on showing it.

### The certificate

Companies pay to have a Matter device certified. This one isn't: it identifies itself with Matter's public test certificate, as hobby projects do (maker `0xFFF1`, product `0x8000`).
Pairing and control are encrypted as usual, but the certificate proves nothing about who made the device. So most homes warn about it or need a setting first.
This is what their own documentation says, as of December 2026. **We haven't tried any of it:**

| Home | What to expect |
|---|---|
| Home Assistant | In the options of the Matter Server app, turn on `enable_test_net_dcl`. It lets Home Assistant accept any device with a test certificate, not only this one, so decide if you want that. Then: Settings, Connectivity, Matter, **Add device**, "Yes. It's already in use", **Other controllers**, and type the code. That way is for devices that are on the network already, as the table is. [Home Assistant's page](https://www.home-assistant.io/integrations/matter/), [the options](https://github.com/home-assistant/addons/blob/master/matter_server/DOCS.md) |
| Google Home | Needs a Matter hub from Google, and a project in the [Google Home Developer Console](https://developers.home.google.com/matter/integration/pair) with the two numbers above, under the same account. [About test devices](https://developers.home.google.com/matter/test) |
| Alexa | Needs an Echo or eero that supports Matter. Amazon describes setup over Bluetooth, which the table doesn't have, and we found nothing about test certificates. So it may not work. [Amazon's page](https://developer.amazon.com/en-US/docs/alexa/smarthome/matter-support.html) |
| Apple Home | We found no promise either way. On an iPhone, a test device brings up "Uncertified Accessory", with **Add Anyway** |

### If it doesn't pair

- **Same network:** the table and the home's hub must be on the same network, not a guest network or another VLAN.
- **IPv6:** Matter needs it inside your home, also when your internet connection has none. Don't let the router block it.
- **Multicast:** hubs find the table with mDNS. A router setting that "optimizes" or filters multicast can hide it.
- **Time:** after 15 minutes the code is gone. Press the button again for a new one.

## Good to know

- After a power cut the table remembers its homes and the dimmer, but not whether the light was off or which color it had. It starts lit, in its usual warm white and dimmer than full.
  If it should stay dark, let your home switch it off again.
- This build is less at ease with saving files: the light and the motors can freeze for a moment while the table writes to its flash. The normal build runs from the extra memory and doesn't.
  [DESIGN.md](DESIGN.md) says more.

## What has been tried

`harness/qemu/matter.sh` runs the real firmware in the emulator and pairs it, on a closed network with only the two of them.

| Checked | Result wanted |
|---|---|
| Opening pairing as a stranger, or with a program's key | refused |
| An old code, after a new one was made | no longer works |
| Pairing with the new code | one home, and closed again |
| On, off, brightness, a two second fade | seen on the ring or in the table's status |
| Color by hue, by x and y, and by temperature | the right color, within a small margin |
| A change on the table's side | reaches the controller |
| A restart | the home reaches the table again, and the dimmer is kept |
| Leaving every home | none left, and the table stays up |
| `https://sandtable.local` | still works beside Matter |

Not tried: a real table, real WiFi, any home's own app, two homes at once, and weeks of use.

## For developers

- `firmware/main/matter.cpp`: the light, the pairing, and how the two sides stay equal. The table's own state is the truth, and Matter follows it.
- The device is an Extended Color Light, with hue and saturation, x and y, and color temperature (153 to 500 mireds).
- `tools/get_matter.py` fetches Espressif's [esp-matter](https://github.com/espressif/esp-matter) 1.6.1, checks it, and makes four small changes. Without them Matter would rename the table, among other things.
- `firmware/sdkconfig.matter`: the settings on top of the normal build.
- The page's buttons use `GET /matter`, and `POST /matter/open`, `/matter/close` and `/matter/forget`. They need the owner's sign-in.
