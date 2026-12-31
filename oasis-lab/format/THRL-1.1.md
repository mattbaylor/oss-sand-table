# THRL 1.1: a sand drawing with its light and its pace

Status: locked since 2026-12-30. It adds ball speed, rests and the `ms` light column to THRL 1, which was locked on 2026-12-29.
THRL-1.md stays as the record of version 1.

**What 1.1 adds:** the `ms` column of the light table (section 5), the play clock (section 7) and the `ball` table
(section 8). The first line is still `#@ thrl: 1`. Every THRL 1 file means exactly what it meant, and a THRL 1
player draws a 1.1 file with the same line, at its own pace, and jumps where the file asks for an `ms` change.

A `.thrl` file holds one drawing for a sand table and the light that goes with it. It is a normal `.thr` track with
light lines at the top. Light lines start with `#@`, so a `.thr` player that skips `#` lines draws the track and
leaves out the light.

Light changes are tied to places on the track, not to the clock. A slower table or a pause never puts the light out
of step with the ball.

`thrl1_1.py` beside this file is the reference reader and checker. `tests/` holds the version 1 files and
`tests-1.1/` the files for what 1.1 adds, each with what it must give. Where this text and the reference reader disagree, that is a bug in one of them: report it, and
do not pick one.

## 1. Example

```
#@ thrl: 1
#@ title: Dawn
#@ table: oasis-mini
#@ leds: 43
#@ points: 3736
#@ light[4]{point,leds,color,level,fade}:
#@   0,all,"#4080ff",30,0
#@   120,5,"#ff0000",100,0
#@   480.5,0-9 20,"#ff8000",60,200
#@   900,all,null,0,300
#@ ball[4]{point,speed,over,rest}:
#@   0,100,0,0
#@   480,40,60,0
#@   900,null,0,8000
#@   901,100,30,0
0.00000 0.10000
0.07181 0.11907
(the rest of the track)
```

The whole ring starts dim blue. At point 120, LED 5 turns full red. Halfway between points 480 and 481, LEDs 0 to 9
and 20 start a fade to orange at level 60 that takes 200 points. At point 900 the ring fades to dark over 300 points
and keeps its colors.

From point 480 the ball slows to 40% of the table's speed over 60 points. At point 900 it stands still for 8
seconds, then speeds back up to 100% over 30 points.

The smallest useful light has no level or fade:

```
#@ thrl: 1
#@ leds: 43
#@ points: 3736
#@ light[2]{point,leds,color}:
#@   0,all,"#102040"
#@   120,5,"#ff0000"
```

## 2. The file

- UTF-8 text with no byte order mark. Lines end in LF or CRLF. A line is at most 255 bytes, not counting its ending.
  A reader ignores a longer line.
- The first line is exactly `#@ thrl: 1`. A file is recognised by that line, whatever it is named. The usual
  extension is `.thrl`; the same content named `.thr` is equally valid.
- A **light line** starts with `#@` and exactly one space. The rest of the line is its content. Trailing spaces are
  ignored.
- All light lines come before the first point. A light line after the first point is ignored.
- A line whose first character after any spaces or tabs is `#`, and that is not a light line, is a comment. Blank
  lines and comments may appear anywhere, also between light lines and between rows.
- Every other line is track (section 3).
- Take the light lines, remove `#@` and one space from each, and the result is a TOON 4 document. THRL does not
  depend on TOON: this section and sections 4, 5 and 8 are the whole grammar.

## 3. The track

A **point** is a line of exactly two numbers separated by spaces or tabs: theta in radians, then rho, where 0 is the
centre and 1 is the rim. A number is a decimal such as `3`, `-0.25`, `.5` or `1e-05`. Between two points theta and
rho both change evenly. A rho below 0 or above 1 is read as 0 or 1.

**Which way theta turns.** Theta rises counterclockwise, seen from above the table, looking down at the sand. A program
that shows the drawing on a screen shows it from above, so there it rises counterclockwise too. Where theta 0 points in
the room depends on how the table stands, and the file does not say. (Written down on 2026-12-31. The first table, the
previews and the editor already did this, so no file changes its meaning. It holds for THRL 1 files as well.)

**Point numbers.** The first point is point 0. Only points count: blank lines, comments, light lines and lines that
are not a valid point are skipped and do not take a number. A drawing needs at least two points.

## 4. Header lines

A header line is `key: value`.

| Line | Required | Meaning |
|---|---|---|
| `thrl: 1` | yes, first line | Format version |
| `leds: N` | when there is a light table | How many LEDs the file addresses, 1 to 1024 |
| `points: N` | recommended | The number of points in the track when the light was written |
| `table: name` | no | A label for the table the file was made on. It never changes what a reader does. |
| `title`, `by`, `about`, `license` | no | Free text |
| `warning` | no | Free text: anything people may want to know before they watch, such as `fast flashing light` |
| `tags` | no | Words to find the drawing by, separated by commas: `spiral, calm, wipe` |
| `shape` | reserved | Absent means a ring. A reader that meets a value other than `ring` ignores all light. |

A key given twice: the first is used. An unknown key is skipped. A key with nothing after the colon opens a block
from a later version: it and the indented lines under it are skipped.

**A warning is worth writing.** If something in the drawing could bother or harm somebody, such as fast flashing light,
a `warning` line might help them. It is the author's own words and always optional. A program may show it, and an
editor keeps it, but it never changes how the drawing plays. A file without one says nothing either way, and a checker
does not report that. Readers made before this line was added skip it like any unknown key. (Added on 2026-12-31.)

**Tags.** `#@ tags: spiral, calm, wipe` holds three tags. They help people sort and find drawings and never change how
one plays. To read them, first take off double quotes around the whole value, as for any header line, and then:

1. Split the text at every comma. A tag can't contain a comma, and there is no way to escape one.
2. Remove spaces and tabs from both ends of each tag. Spaces inside a tag stay: `two suns` is one tag.
3. Leave out empty tags, so a comma too many does no harm.
4. Compare tags without regard to case for A to Z only; every other character must match exactly. If a tag comes twice,
   keep the first, spelled as it was. Show tags as the author wrote them, in the author's order.

There is no fixed list of tags, and no limit on how many there are or how long one is, except that the whole line must
fit in 255 bytes. All tags go on one line: a second `tags` line is not used, like any key given twice. Quotes go around
the whole value or not at all, never around single tags. Readers made before this line was added skip it. (Added on
2026-12-31.)

**The file's LEDs.** LED k is centred at k × 360 / `leds` degrees of theta, so LED 0 is at theta 0 and numbers rise
as theta rises: counterclockwise, seen from above. This is the file's own numbering, the same for every table. The file
never describes a table's wiring.

## 5. The light table

```
light[N]{point,leds,color,level,fade}:
  row
  row
```

- `N` is the number of rows. A reader never trusts it and never rejects by it: it reads every row. A checker
  reports a wrong N and tools correct it on save.
- The names in braces are the columns, separated by commas, in the order the cells appear. `point` and `leds` are
  required. `color`, `level`, `fade` and `ms` are optional. A reader matches columns by name and skips columns it does not
  know.
- Each row is a light line whose content is indented by exactly two spaces, with one cell per column, separated by
  commas. A cell may be in double quotes, and then it may contain commas; inside quotes `\"` and `\\` stand for a
  quote and a backslash.
- The table ends at the first light line that is not indented.
- Only the first `light` table is used. A table with another name is skipped with its rows.

| Column | Values | Meaning |
|---|---|---|
| `point` | 0 to the last point number; up to 3 decimal places | Where the change starts (section 6) |
| `leds` | `all`, a number, a range `a-b`, or several of these separated by spaces | Which LEDs. Extra spaces between them are ignored. A range includes both ends. When a is larger than b it wraps past the last LED: `41-1` of 43 is 41, 42, 0, 1. |
| `color` | `#rrggbb`, with or without double quotes, or `null` | The destination color, sRGB as on a screen. `null` leaves the color alone. |
| `level` | 0 to 100, decimals allowed, or `null` | The destination brightness as it looks: 50 looks half as bright as 100. `null` leaves it alone. |
| `fade` | 0 or more, or `null`; up to 3 decimal places | How many points the change takes. 0 or `null` is a jump. |
| `ms` | 0 to 600000, or `null` | How many milliseconds the change takes on the play clock (section 7), whatever the ball does. 0 is a jump. When `ms` is not `null`, `fade` is not used. |

A missing `color`, `level` or `ms` column is the same as `null` in every row, and a missing `fade` column is 0.
A row may give both `fade` and `ms`: a 1.1 player uses `ms`, and a THRL 1 player, which does not know `ms`, uses
`fade`.
Numbers in cells have no sign and no exponent. Writers put colors in quotes, which is the form TOON writers produce.
Rows are in order of `point`. Rows with the same `point` take effect in the order written.

## 6. Places between points

- A place is a point number with an optional fraction. `480.5` is where theta and rho are each halfway from point
  480 to point 481. It is a position on the move, not a time.
- A row takes effect when the ball reaches its place, never before.
- A player that knows where it is inside a move uses the fraction.
- A player that only knows completed points acts on arriving at the next whole point: a row at 480.5 acts at 481.
  It never rounds down and never skips a row. Its fades move in steps, one per point. The same holds for ball rows:
  it rests at 481.
- If two points in a row are the same place, a fraction between them acts on arrival at the second.
- Rows at place 0 take effect when play starts, before the ball moves.

## 7. What an LED shows

Each LED has a color and a level. Every LED starts black (`#000000`) at level 100, so it is dark until a row gives
it a color.

When a row takes effect, for each LED it names:

1. If `color` is not null, the LED's color starts changing to it. If `level` is not null, its level starts changing
   to it. Each change starts from what the LED shows at that moment, takes `fade` points or `ms` milliseconds, and
   replaces any change of the same kind still under way, whichever way that one was counted. A change of the other
   kind carries on untouched.
2. Exception: if the LED's level is 0 at that moment, a new color applies at once and only the level fades.

During a change, u runs evenly from 0 to 1: for `fade`, as the place goes from `point` to `point` + `fade`; for
`ms`, as the play clock goes from the moment the row took effect to `ms` milliseconds later.

- color = start + (end − start) × u, in linear light for each of red, green and blue
- level = start + (end − start) × u, on the 0 to 100 number

**Reference light**, per channel, as a share of that table's full brightness:

```
linear(color) × (level / 100) ^ 2.2
```

where linear() is the standard sRGB decoding. Checkers and previews use exactly this.

**The play clock** counts milliseconds while the drawing plays. It runs while the ball moves and while it rests
(section 8). It stops while a person has paused the table, so a paused table holds its light still.

When the ball reaches the last point, every `fade` change still under way shows its destination. An `ms` change
keeps running to its end, also after the last point, so a drawing can fade out once it is done.
After that the final look stays, and the table's own rules take over. A file with no light table leaves the table's light as it was.

## 8. The ball table

```
ball[N]{point,speed,over,rest}:
  row
```

It is written and read like the light table: N is never trusted, columns are matched by name, rows are indented two
spaces and in order of `point`, only the first `ball` table is used, and a player reads it as a stream beside the
track. Only `point` is required. It needs no `leds` line and may come before or after the light table.

| Column | Values | Meaning |
|---|---|---|
| `point` | as in the light table | Where it takes effect |
| `speed` | 1 to 100, or `null` | Percent of the speed set on the table. That setting is the top speed: a file can ask for it or for less, never more. `null` leaves the speed alone. |
| `over` | 0 or more, or `null`; up to 3 decimal places | How many points the change of speed takes. 0 or `null` changes as quickly as the arm allows. |
| `rest` | 0 to 600000, or `null` | Milliseconds to stand still on arriving there. 0 or `null` is no rest. |

- Every drawing starts at 100 with no rest. A file's speed never carries over to the next drawing.
- A change of speed runs evenly from the speed at that moment to the new one as the place goes from `point` to
  `point` + `over`. A new row during a change starts from the speed at that moment. `over` means nothing in a row
  whose `speed` is `null`.
- A rest begins when the ball arrives at the place, which may be between two points. Light rows at the same place
  take effect as the rest begins. A rest at point 0 comes before the ball moves. A rest at the last point comes
  before the drawing ends.
- A place takes one rest. A second row that rests at a place where an earlier row already rests is a mistake in
  the file: a reader ignores that whole row, its speed included, and keeps the first rest. A row with no rest may
  share the place.
- Pausing the table also pauses a rest.
- The table's own limits always win. If it cannot go as fast as the file asks, the drawing takes longer and the
  line stays the same. The owner's speed setting still counts: 50 on a slow table is slower than 50 on a fast one.
- The file states intent only, as for light: it never states millimetres a second.

## 9. What a table does with the file

A checker or preview does these same steps, so what it shows is what a conforming table shows.

1. File LED k is a slice of the circle centred at k × 360 / `leds` degrees of theta and 360 / `leds` wide.
2. Each of the table's own LEDs is a slice too, centred where it really sits and 360 / (its LED count) wide. The
   table knows that from its own calibration.
3. A table LED shows the average of the file LEDs its slice overlaps, weighted by overlap, in reference light.
4. If the table has the same number of LEDs as the file, it pairs them one to one instead, by turning the file's
   ring to the nearest whole LED. File LED 5 is then exactly one real LED.
5. The table turns reference light into drive for its own hardware. The file states intent only and never volts,
   amps or duty. 100 is whatever that table calls full brightness. The owner's dimmer and any power limit scale
   every LED by the same factor.

A table may also let a person's own light choice win until the drawing ends or they hand the light back.

## 10. Mistakes

A reader never refuses to draw the track because of the light.

| Problem | What a reader does |
|---|---|
| The first line is not `#@ thrl: 1` | Draws the track, ignores all light |
| `points` is present and differs from the number of points in the track | Draws the track at its own pace, ignores all light and the ball table, and reports it where it can |
| A light table but no valid `leds` | Ignores all light |
| `shape` other than `ring` | Ignores all light |
| A light heading without `point` or `leds`, with a column named twice, or with text after its colon | Ignores that table |
| A row of either table with a bad or out-of-range cell, the wrong number of cells, an LED number at or above `leds`, or a `point` past the last point | Ignores that row |
| A ball row that rests at a place where an earlier row already rests | Ignores that row and keeps the first rest |
| A ball heading without `point`, with a column named twice, or with text after its colon | Ignores that table |
| A row whose `point` is lower than an earlier row's | Applies it at the earlier row's place |
| N differs from the number of rows | Uses every row |
| A fade that runs past the last point | Shows the destination at the last point |
| An unknown header key, column, table or block | Skips it |
| A second `light` or `ball` table | Uses the first |
| A light line after the first point, or a row not indented by exactly two spaces | Ignores that line |
| A line over 255 bytes or not UTF-8 | Ignores that line |
| A track line that is not a valid point | Ignores it; it takes no point number |

A checker reports every one of these, and also a missing `points` line, more than 3 decimal places, and a row that
changes nothing. A program that writes files produces none of them.

## 11. Versions

New header keys, columns and tables may be added to version 1, because version 1 readers skip what they do not know.
1.1 is such an addition: it is the name of this text, not a number in the file.
The number changes only when a version 1 reader would show an existing or new file wrongly. A reader that meets a
number it does not know draws the track and ignores all light.

## 12. Limits every player must meet

- `leds` up to 1024, mapped onto however many LEDs it has.
- Any number of rows in each table, read as a stream beside the track. A player never needs a whole table in memory.
- Lines up to 255 bytes.

## 13. Checking an implementation

`python3 thrl1_1.py vectors tests` and `python3 thrl1_1.py vectors tests-1.1` run the reference reader over each
folder's `vectors.json`. Each test names a file, whether a reader uses its light, how many points it has, and whether
a checker reports anything. Light is given for chosen LEDs, in `tests` at chosen places and in `tests-1.1` at the end
of a journey: the ball's story as pairs of play clock in milliseconds and place. `tests-1.1` also gives the speed the
file asks for at chosen places and the list of rests, and for a few files the text of a header line or the list of tags. An implementation passes when every value is within 0.005.
Each folder's `make.py` writes its files, with the expected values worked out by hand.

A change is complete when the place reaches `point` + `fade` exactly. Binary floating point can leave 7.123 + 1 a
hair short of 8.123, so an implementation should count places in whole thousandths, or treat a share within
0.000000001 of 1 as 1. `good-fade-ends-on-fraction.thrl` tests this.

## 14. Not in 1.1

- A light that follows the ball takes many rows. With fades it needs about two rows per LED per turn. A `follow`
  table can be added later without a new version number.
- Music: a shared clock and a way to start together. With 100 as the top speed the ball cannot catch up when a beat
  comes too soon, so such a file may have to be rearranged to fit the table.
- Lights that are not a ring.

## 15. Media type and extension

The media type `text/vnd.thrl` is being registered with IANA. Until it is listed there, serve a THRL file as
`text/plain; charset=utf-8`.

The usual extension is `.thrl`. Throughline, an unrelated screenwriting application, uses the same extension for its own
files, which are gzip-compressed. Recognize a THRL file by its first line, not by its name.

## License

Copyright (C) 2026 Matt Baylor. This text and THRL-1.md are under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The test files in `tests/` and `tests-1.1/` are under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The programs beside them stay under GPLv3.
Anyone may implement THRL. The author will not assert any patent claim against anyone for implementing it.
