# THR and SVG to THRL converter

One static page, Lit 3 and TypeScript. Everything runs in the browser. The built file carries a content security policy
that blocks all network requests.

    npm run dev      # http://127.0.0.1:5199
    npm test         # needs python3: runs the reference reader on what this writes
    npm run build    # dist/index.html, one self-contained file

- `src/core/thrl1.ts` THRL 1.1, the locked format: reader, checker and writer
- `src/core/thrl.ts` the retired draft (first line `#@ thrl 1`, no colon): kept to open old files and to make the ready-made looks
- `src/core/carry.ts` opens projects saved before the format was locked
- `src/core/centre.ts` centre crossings: straight through, or a small eye
- `src/core/path.ts`, `svg.ts`, `join.ts`, `polar.ts` SVG shapes to one line with the least new marks
- `src/core/arm.ts` arm model: time, stalls, slow stretches, reversals
- `src/core/light.ts` the light: keyframes for every LED, for any number of LEDs, and turning a ready-made look into them
- `src/ui/light-panel.ts`, `light-timeline.ts` the light editor's controls and its timeline
- `src/ui/fixes.ts` suggested changes; they never alter a drawing until accepted
- `src/ui/` the page

THRL 1.1 is defined by `oasis-lab/format/THRL-1.1.md`; `test/thrl11.test.ts` holds this to the reference reader and test files there.
THRL 1 is defined by `oasis-lab/format/THRL-1.md`. `test/fixtures/thrl1` holds a copy of it, the reference
reader and all its test files; refresh the lot if it changes.

What the arm model rests on: link lengths, gearing and the custom firmware's limits are from `oasis-lab/firmware/main`.
The original firmware's pace is fitted to two whole drawings on one real table at speed setting 500 (28 December 2026). No
other setting has been timed. Gear slack and corner limits have
not been measured.

Both firmwares go to the centre and come back out the same side; neither folds the elbow past it. Past it is where another
firmware's author measured a one-way catch on their own table (17 to 18 mm), so nothing here may model or suggest that.
Times for the custom firmware are rough: its speed limits are still changing.

The light editor's levels, fades and dark LEDs follow THRL 1 exactly, so the preview is what the file says. A file's own
ball speeds, rests and changes timed in milliseconds are kept when it is saved, and the times shown count them. There are no
controls for them yet: speeds and rests set on the page stay in the project file (.json), and the Save tab says so.
In the times shown, a rest between two points is taken at the next one. The preview stops at the last point, so a light change
that runs on after it isn't shown to its end. A fade by points that starts while a timed change may still be running, and that
would run past the last point, is shortened to end there.

## Shared parts

What more than one page shows is one Lit component in `src/ui`, for the table's page, the editor, the emulated table and the website. Import it as `@thrl/ui/…`; don't copy it.

`sand-view.ts`, `<sand-view>`: the table from above, with the sand, the ball and what the light does to the sand. Set its width; it is square.

```ts
import '@thrl/ui/sand-view';
import { Track } from '@thrl/ui/track';
await view.updateComplete;
view.setTrack(new Track(points));       // the drawing; new Track([[0, 0]]) when only follow() is used
view.draw({ s, bx, by, leds, angles, room: 0.18, marks: [], line: 0, joins: false }); // each frame
view.follow(x, y);                      // draws where a real ball went; restart() smooths the sand
await view.picture(track.size - 1, 480); // the finished drawing in even light, as a webp
```

`leds` is the light of each LED, linear, 1 is full, and `angles` where each one sits in degrees. The LEDs themselves are not drawn, because from above you only see their light on the sand.
Give `chosen`, a set of LED numbers, to show the ring as well, where people choose LEDs. `bx: 9, by: 9` leaves out the ball.

`drawing-card.ts`, `<drawing-card>`: one drawing as a square card, with its picture, title, a small line and tags. It sends `open` and `tag`. A page puts its own buttons in the slots `left`, `right` and `do`, and the cards in a `<ul class="cards">` with the style `cards`.

`sand-wait.ts`, `<sand-wait>`: a ball drawing in a small dish of sand, for while something is being read. It is a picture only, so say in words beside it what is going on. It stands still for who asked for less motion. A `<drawing-card waiting>` shows it until there is a picture.

`table-bar.ts`, `<table-bar here="editor" @go=…>`: the bar at the top of every page that the table serves. `stop-bar.ts`, `<stop-bar .on=…>`: Stop, above it while the arm's setup runs.

`are-you-sure.ts`, `await sure({ title, text, yes, no, bad })`: the page's own question before something is lost or stopped. Never use the browser's `confirm()` or `alert()`. Name the buttons by what they do, and say `bad: true` when something is lost. The keyboard starts on the button that changes nothing.

`sand-picture.ts`, `pictureOf(track)`: the picture for a card, as a webp. Feed it the track that `points(text)` or `know()` gives.

`shelf.ts`: keeps what was read and drawn in the browser (`recall`, `know`, `keep`, `forget`), so each file is fetched once.
`src/core/drawing.ts` has the rest, and needs no browser: `words` and `points` of a file, `matches` for a search, `nice` and `titles` for names, `secondsLeft` and `runTime` for how long it takes.

## Live version

`npm run build:live` makes `dist-live/live.html`: the editor plus a page that shows the ball and the ring of a table running
our own firmware next to what the file says. The table serves it at `/editor` (`PUT /editor`, signed in as the owner), so page
and feed share an address and a sign-in. [LIVE-FEED.md](../oasis-lab/format/LIVE-FEED.md) describes the feed. `npm run live` opens the
page with a stand-in table (`dev/fake-table.ts`), which can be told to go wrong on purpose. The plain editor (`npm run build`)
contains none of this and still can't contact anything.
