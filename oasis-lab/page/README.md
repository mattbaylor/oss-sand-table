# The table's own page

Lit 3 and TypeScript, one file, built into the firmware as `firmware/main/app.html.gz`. It borrows the sand view, the feed reader and the
style from `thrl-converter` (also its `node_modules`, through a link), so that the page and the editor look and behave alike.

    npm run build     check the types, build, and put the result in the firmware
    TABLE=https://ADDRESS:8443 npm run dev      work on it against a running table; sign in as usual
    npm run editor    rebuild the light editor (from thrl-converter) into the firmware, served at /editor

The icon is the one of thrl.ing, put inside the page while it is built (`thrl-converter/icon.ts`): `site/public/icon.svg`, and `thrl-converter/icon-180.png` for a phone's home screen. Change both together.
Safari remembers that an address had no icon, and a reload doesn't change that. So a table that got the icon with an update may show a letter there until Safari forgets; under another address, such as `https://sandtable.local` instead of its number, the icon shows.

## Colors and controls

Every color is in `thrl-converter/src/ui/theme.ts`, once for dark and once for light; the browser's setting picks. They are the colors of thrl.ing. Use the names, never a color of your own:

- `--text` and `--dim` are for words, `--bad` for what went wrong, `--sand` for links and the one main thing to do.
- `--edge` outlines anything that can be used (3:1 or more), `--line` only parts things. `class="sun"` is the yellow bar at the top. `--night` is behind whatever shows real light, in both modes, and `--moon` is for words on it. `--done` is the green behind a white check.
- `button`, `button.main`, `button.plain`, fields and their disabled state come from `thrl-converter/src/ui/style.ts`. Don't fade things with `opacity`.
- A button's spoken name starts with the words on it, and says which thing it acts on when there are several alike: `aria-label="Remove Two suns"`.
- What changes by itself is said in a `role="status"` that is on the page before the words are. `class="heard"` is for a screen reader only. Leave out what changes all the time, such as seconds.
- While the table is being read or asked, put `<sand-wait>` (`thrl-converter/src/ui/sand-wait.ts`, a ball drawing in sand) beside the words that say so, in a `class="wait"`.
- When a button takes itself away, move the keyboard to what took its place.
- Nothing may jump under a finger. What takes the place of a question is as high as it was, "Working…" comes only when something takes longer than a moment, and a button that waits for its answer stays as it is.
- Stop, while the arm's setup runs, is a red bar at the very top of the screen on every page, the editor included (`thrl-converter/src/ui/stop-bar.ts`). Nothing else may look like it or come where it is. It takes one press and asks nothing, because it protects the arm.
- In Settings a green check is for what is set up and works, a red mark with words for what needs somebody (the arm is locked, WiFi is lost, a message failed), and nothing for what was never set up, or while a newer version is out. A mark never stands alone: the words beside it say the same.
- Ask before something is lost or stopped with `sure()` (`thrl-converter/src/ui/are-you-sure.ts`), never with the browser's own box.
- While the arm is locked, a notice under the header says so on every tab, and the page offers nothing that the table would refuse.
- While the arm moves for longer than a moment, something on the page moves too (`<sand-wait>`), and it stops when the table stops answering.

## The bar at the top

`thrl-converter/src/ui/table-bar.ts` is on every page that the table serves: Table, Drawings, Editor, and a gear for Settings at the far right. They are links, and the address says which one is open: `/`, `/#drawings`, `/editor`, `/#settings`. `/editor#NAME` opens that drawing from the table in the editor.
Editor and Live table, under the bar in the editor, are one toggle and not tabs: the same drawing, as the file says it and as the table draws it. With nothing open, the editor takes what the table draws. Something of one's own stays, and "Edit this drawing" beside the name on the live side opens the table's.

## Looking for a new version

Once a day the page asks GitHub for the newest release (`updates.ts`). If that is newer than what the table runs, it says so on top of Table and Drawings until the owner presses "Not now", and always under Settings, Version, with the release's page, "Install", and the one update file that fits this table.

- The browser asks, not the table, so a table without the internet misses nothing and needs nothing. Without an answer the page stays quiet. The answer, "Not now" and the switch in Settings are kept in that browser only.
- "Install" sends `POST /update?version=1.1`, and the table gets that release's file from GitHub over HTTPS with ESP-IDF's `esp_https_ota`. Only its owner can send that, no key can, and nothing else ever starts it. The browser can't fetch the file for the table, because GitHub doesn't let other pages read it.
- The table refuses while something is drawn or the arm moves, and from then until the restart it refuses whatever would move the arm. That holds for a file chosen by hand too. It answers with a line of JSON now and then, `{"got":..,"of":..}`, and at last `{"ok":true}` or `{"error":".."}`. If nobody reads that any more, it gives up and changes nothing.
- The file has to be a whole program for this table, of the version that was asked for. If the new version doesn't stay up for half a minute, the table goes back, as ever.
- A table that isn't on the internet gets its file by hand, under "Program file".
- The page may reach that one address and no other. It is in the Content-Security-Policy of `get_root` in `firmware/main/api.c`: change both together.
- Only a published release tagged `v1.1` or `v1.1.0` counts, no draft and no pre-release. A test build such as `1.1-daily.20270102` is older than 1.1, and `1.0.2-25-g66ba8e6` counts as 1.0.2. A version without a number gets no claim.
- `GET /status` says in `build` what the firmware was built for: `table`, `matter` or `emulator`. The emulated table asks nobody.

`thrl-converter/test/updates.test.ts` tests the rules, `harness/qemu/updates_page_test.py` the page, `harness/qemu/install_test.py` the table's part.

## The pictures on the Drawings tab

The browser makes them, not the table. For each drawing it doesn't know yet it asks for `/files/NAME?outline`, one at a time and the cards on the
screen first, and keeps the result (`thrl-converter/src/ui/shelf.ts`). The table works the outline out while it reads the file, so nothing extra
is stored and it can't differ from its drawing. The table handles one file at a time and answers 503 meanwhile: then the page asks again.

## Sharing a drawing

"Share a drawing" on the Drawings tab, and "Share" in a drawing's own window, get a file ready for the directory at
thrl.ing/drawings. `share-form.ts` asks for what the directory needs (title, author, tags, license), saves the file
through the browser and opens GitHub's upload page in a new tab. The person signs in and sends it there. The table never
sees a GitHub sign-in, sends nothing anywhere itself, and its own copy of the drawing doesn't change.
`thrl-converter/src/core/share.ts` writes those lines and holds the address; `core/licenses.ts` has the licenses, which
the website uses too.
