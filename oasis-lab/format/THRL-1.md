# THRL 1: a sand drawing with its light

Status: locked since 2026-12-29. Changes from here follow section 10.

A `.thrl` file holds one drawing for a sand table and the light that goes with it. It is a normal `.thr` track with
light lines at the top. Light lines start with `#@`, so a `.thr` player that skips `#` lines draws the track and
leaves out the light.

Light changes are tied to places on the track, not to the clock. A slower table or a pause never puts the light out
of step with the ball.

`thrl1.py` beside this file is the reference reader and checker. `tests/` holds good and bad files with the light
they must give. Where this text and the reference reader disagree, that is a bug in one of them: report it, and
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
0.00000 0.10000
0.07181 0.11907
(the rest of the track)
```

The whole ring starts dim blue. At point 120, LED 5 turns full red. Halfway between points 480 and 481, LEDs 0 to 9
and 20 start a fade to orange at level 60 that takes 200 points. At point 900 the ring fades to dark over 300 points
and keeps its colors.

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
  depend on TOON: this section and sections 4 and 5 are the whole grammar.

## 3. The track

A **point** is a line of exactly two numbers separated by spaces or tabs: theta in radians, then rho, where 0 is the
centre and 1 is the rim. A number is a decimal such as `3`, `-0.25`, `.5` or `1e-05`. Between two points theta and
rho both change evenly. A rho below 0 or above 1 is read as 0 or 1.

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
| `shape` | reserved | Absent means a ring. A reader that meets a value other than `ring` ignores all light. |

A key given twice: the first is used. An unknown key is skipped. A key with nothing after the colon opens a block
from a later version: it and the indented lines under it are skipped.

**The file's LEDs.** LED k is centred at k × 360 / `leds` degrees of theta, so LED 0 is at theta 0 and numbers rise
as theta rises. This is the file's own numbering, the same for every table. The file never describes a table's
wiring.

## 5. The light table

```
light[N]{point,leds,color,level,fade}:
  row
  row
```

- `N` is the number of rows. A reader never trusts it and never rejects by it: it reads every row. A checker
  reports a wrong N and tools correct it on save.
- The names in braces are the columns, separated by commas, in the order the cells appear. `point` and `leds` are
  required. `color`, `level` and `fade` are optional. A reader matches columns by name and skips columns it does not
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

A missing `color` or `level` column is the same as `null` in every row, and a missing `fade` column is 0.
Numbers in cells have no sign and no exponent. Writers put colors in quotes, which is the form TOON writers produce.
Rows are in order of `point`. Rows with the same `point` take effect in the order written.

## 6. Places between points

- A place is a point number with an optional fraction. `480.5` is where theta and rho are each halfway from point
  480 to point 481. It is a position on the move, not a time.
- A row takes effect when the ball reaches its place, never before.
- A player that knows where it is inside a move uses the fraction.
- A player that only knows completed points acts on arriving at the next whole point: a row at 480.5 acts at 481.
  It never rounds down and never skips a row. Its fades move in steps, one per point.
- If two points in a row are the same place, a fraction between them acts on arrival at the second.
- Rows at place 0 take effect when play starts, before the ball moves.

## 7. What an LED shows

Each LED has a color and a level. Every LED starts black (`#000000`) at level 100, so it is dark until a row gives
it a color.

When a row takes effect, for each LED it names:

1. If `color` is not null, the LED's color starts changing to it. If `level` is not null, its level starts changing
   to it. Each change starts from what the LED shows at that moment, takes `fade` points, and replaces any change
   of the same kind still under way. A change of the other kind carries on untouched.
2. Exception: if the LED's level is 0 at that moment, a new color applies at once and only the level fades.

During a change, with u running evenly from 0 to 1 as the place goes from `point` to `point` + `fade`:

- color = start + (end − start) × u, in linear light for each of red, green and blue
- level = start + (end − start) × u, on the 0 to 100 number

**Reference light**, per channel, as a share of that table's full brightness:

```
linear(color) × (level / 100) ^ 2.2
```

where linear() is the standard sRGB decoding. Checkers and previews use exactly this.

When the ball reaches the last point, every change still under way shows its destination. After that the final look
stays, and the table's own rules take over. A file with no light table leaves the table's light as it was.

## 8. What a table does with the file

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

## 9. Mistakes

A reader never refuses to draw the track because of the light.

| Problem | What a reader does |
|---|---|
| The first line is not `#@ thrl: 1` | Draws the track, ignores all light |
| `points` is present and differs from the number of points in the track | Draws the track, ignores all light, and reports it where it can |
| A light table but no valid `leds` | Ignores all light |
| `shape` other than `ring` | Ignores all light |
| A light heading without `point` or `leds`, with a column named twice, or with text after its colon | Ignores that table |
| A row with a bad or out-of-range cell, the wrong number of cells, an LED number at or above `leds`, or a `point` past the last point | Ignores that row |
| A row whose `point` is lower than an earlier row's | Applies it at the earlier row's place |
| N differs from the number of rows | Uses every row |
| A fade that runs past the last point | Shows the destination at the last point |
| An unknown header key, column, table or block | Skips it |
| A second `light` table | Uses the first |
| A light line after the first point, or a row not indented by exactly two spaces | Ignores that line |
| A line over 255 bytes or not UTF-8 | Ignores that line |
| A track line that is not a valid point | Ignores it; it takes no point number |

A checker reports every one of these, and also a missing `points` line, more than 3 decimal places, and a row that
changes nothing. A program that writes files produces none of them.

## 10. Versions

New header keys, columns and tables may be added to version 1, because version 1 readers skip what they do not know.
The number changes only when a version 1 reader would show an existing or new file wrongly. A reader that meets a
number it does not know draws the track and ignores all light.

## 11. Limits every player must meet

- `leds` up to 1024, mapped onto however many LEDs it has.
- Any number of rows, read as a stream beside the track. A player never needs the whole table in memory.
- Lines up to 255 bytes.

## 12. Checking an implementation

`python3 thrl1.py vectors tests` runs the reference reader over `tests/vectors.json`. Each test names a file,
whether a reader uses its light, how many points it has, whether a checker reports anything, and the reference light
of chosen LEDs at chosen places, some after mapping onto another ring. An implementation passes when every value is
within 0.005. `tests/make.py` writes the files, with the expected values worked out by hand.

A change is complete when the place reaches `point` + `fade` exactly. Binary floating point can leave 7.123 + 1 a
hair short of 8.123, so an implementation should count places in whole thousandths, or treat a share within
0.000000001 of 1 as 1. `good-fade-ends-on-fraction.thrl` tests this.

## 13. Not in version 1

- A light that follows the ball takes many rows. With fades it needs about two rows per LED per turn. A `follow`
  table can be added later without a new version number.
- Nothing can change after the last point, such as a fade out once the drawing is done.
- Lights that are not a ring.
- No media type or registry entry exists. None should be claimed until the format is public.
