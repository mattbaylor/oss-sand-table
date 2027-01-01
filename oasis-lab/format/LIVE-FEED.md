# Live feed, version 1

What the table is doing right now, straight from its firmware: where the ball is, how far along the track, what each LED
shows, and the play state. The emulated table and the real one offer the same feed.

Status: built. Checked in Chrome from another computer, and against what the emulator saw on the motor and ring pins: the ball
within 0.2 mm, the light within 0.1 of 255. The names and units below won't change without a note here. `live-sample.jsonl` beside this file is a recording: one
`{"event":...,"data":...}` a line, with light, a pause, and a quarter turn at the center.

## Address

    GET https://TABLE/live?hz=20

- Emulated table: `https://ADDRESS:8443`, the address of the computer that runs it.
- Real table: `https://sandtable.local`.
- `hz` is the most frames a second you want, 1 to 30. Without it, 20.
- At most three programs can watch at once. The next one gets status 503.

**Sign-in.** The table's own login stays in force. A page the table serves is signed in with its cookie, and needs nothing more. Other programs send a key:
`Authorization: Bearer KEY`. The owner makes one on the table's page under Keys.

**Where the editor's page lives.** On the table itself, at `https://TABLE/editor`: it is built into the firmware. The owner can put another HTML file there, and the table serves that one instead, the
emulated table and the real one alike. So page and feed share an address, one certificate and one sign-in, and use addresses such as
`fetch("/live")`. Calls from pages at other addresses are refused (403), with a key too.

- The page is readable without signing in, so never put a key or password in it.
- To replace it: sign in with the owner's password, then `PUT /editor` with the file as body. A program key can't do that.
- It must be one file. Inline scripts and styles work, as do `data:` and `blob:` pictures. Nothing can be loaded from elsewhere, and
  `eval` is refused.
- If the person isn't signed in, `/live` answers 401. Send them to `/` to sign in, or `POST /login` with `{"password":"..."}`.

**The certificate** is self-signed, so the browser warns once.

## Format

The answer is a stream of server-sent events (`text/event-stream`). `EventSource` can't send a key, so read it with `fetch` when you use one.
There are four kinds. Ignore kinds and fields that you don't know.

**`hello`**, once, first:

    {"live":1,"table":"oasis-mini","firmware":"1","leds":43,"first_deg":308,"clockwise":true,"hz":20}

LED `i` sits at `first_deg - i * 360 / leds` degrees, counted the way theta counts in the track (add instead of subtract when
`clockwise` is false). Unlike the LED numbers in a `.thrl` file, these are the table's own LEDs, after the file was
mapped onto its ring. `first_deg` is set by the first setup and can be changed with `POST /lights_at?deg=`.

**`drawing`**, once at the start, then when a drawing starts or ends:

    {"run":3,"playing":true,"file":"two-suns.thrl","points":4210,"light":true,"note":""}

- `run` goes up by one for each drawing, also when the same file plays again. It is 0 when nothing was drawn since power-up.
- `file`, `points`, `light` and `note` still describe the last drawing after it ended.
- `light` says whether the file's light is used. When it had to be ignored, `note` says why.
- Get the file itself with `GET /files/NAME` and the same key. For a small picture, `GET /files/NAME?outline` is about a tenth of the size:
  the file's own words and a thinned line (`thrl_outline` in `firmware/main/thrl.h` describes it, `outline` in `thrl-converter/src/core/drawing.ts` reads it).

**`settings`**, once at the start, then when one of them changes:

    {"speed":6.0,"dim":1.00,"on":true,"light":"pattern","limit_ma":500}

- `speed` is the wanted speed of the ball in mm/s, `dim` the owner's dimmer from 0 to 1, and `on` whether the ring is lit at all.
- `light` is `pattern` when the drawing's own light shows. `off`, `solid`, `arc` and `follow` were set by hand.
- `limit_ma` is the limit for the whole ring. The firmware counts 20 mA for each color at full. That is an estimate, not a measurement.

**`frame`**, when something changed, and at least once a second:

    {"t":81234,"state":"moving","point":12.345,"theta":1.2345,"rho":0.4321,"leds":[255,0,0,0,0,3.42, ...]}

| Field | Meaning |
|---|---|
| `t` | Milliseconds since the table started. It goes back to near 0 after a restart |
| `state` | `unhomed`, `homing`, `idle`, `moving`, `paused` or `fault` |
| `point` | Place in the track as THRL counts it: 0 is the first point, 12.345 is on the way from point 12 to 13. Stays 0 while the ball is on its way to the first point |
| `theta`, `rho` | Where the ball is, in the track's own terms: radians, counted on over whole turns, and 0 to 1. Both are `null` while the arm doesn't know its place (`unhomed`, `homing`, `fault`) |
| `leds` | Red, green and blue of LED 0, then LED 1, and so on: 129 numbers for 43 LEDs, 0 to 255, with fractions below 8. Left out when nothing changed since the last frame. `null` while the ring blinks a sign-in code |

Frames are never saved up: a slow program gets fewer, each one current.

## Where the numbers come from

- `theta` and `rho` are worked out from the positions the firmware is driving the two motors to, not from the file. The table has no sensor for
  the ball, so a jam shows only when the firmware notices it (`fault`), up to a turn of the arm later.
- `leds` is what goes out on the wire to the ring, after the owner's dimmer and the power limit. Dim LEDs are switched
  between two steps 200 times a second; the feed gives the average.
- To predict them from a file: map the light onto the ring, multiply each value (0 to 1) by `dim`, add them all up, and when the sum times 20 mA is over
  `limit_ma`, scale the whole ring down to fit. Then multiply by 255. There is no white channel.
- They are **linear** drive levels, as in THRL's mapping. For a screen, convert each: `v = x/255; v <= 0.0031308 ? 12.92*v :
  1.055*v**(1/2.4) - 0.055`. The power limit keeps the whole ring dim (full white is about 49 of 255), so the picture
  needs a brightness control or its own scaling.

## Reading it

```js
async function watch(table, key, on, signal) {
  const r = await fetch(table + "/live", { headers: { Authorization: "Bearer " + key }, signal });
  if (!r.ok) throw Error((await r.json()).error);
  const rd = r.body.pipeThrough(new TextDecoderStream()).getReader();
  for (let buf = ""; ;) {
    const { value, done } = await rd.read();
    if (done) return;                       // the table went away: wait a second, then call again
    buf += value;
    for (let i; (i = buf.indexOf("\n\n")) >= 0; buf = buf.slice(i + 2)) {
      const m = /^event: (\w+)\ndata: (.*)$/.exec(buf.slice(0, i));
      if (m) on(m[1], JSON.parse(m[2]));    // on("frame", {t, state, ...})
    }
  }
}
```

From the table's own page, signed in, leave out the key: `fetch("/live")`. The stream ends when the table restarts, the key is cancelled or the person signs out. Call again after a second; you get `hello` and `drawing` afresh.

## Playing a file from the editor

Signed in, or with a key: `PUT /files/NAME.thrl` (the file as body, as large as the free storage allows, 7.8 MB in all), `POST /play?file=NAME.thrl`, `POST /pause`, `/resume`, `/stop`,
`/speed?mm_s=6` (1 to 20). Names are letters, digits, `_`, `-`, at most 27 with the ending. An answer other than 200 carries `{"error":"why"}`. A
playing file can't be replaced (409): stop it first.
