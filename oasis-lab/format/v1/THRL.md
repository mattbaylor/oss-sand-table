# The retired draft: a sand drawing with its light

> **Retired. Don't write such files.** The format is now [THRL 1](../THRL-1.md), whose first line is `#@ thrl: 1`, with a colon. Here it is `#@ thrl 1`, and the light lines differ too.
> The table plays the line of a draft file but not its light. The editor still opens one and saves it as THRL 1. This folder is the draft as it was, with its own reader, tests and examples.

A `.thrl` file holds one drawing for a sand table and the light that goes with it. It is a normal `.thr` file with
extra lines that start with `#@`. Tools that skip `#` lines can still draw it: rename it to `.thr` and you get the same
line in the sand, without the light.

Light changes are tied to **places on the line, not to the clock**. A slower table, a pause or a different table size
never puts the light out of step with the ball.

## 1. A complete example

```
#@ thrl 1
#@ title Dawn spiral
#@ by Matt

# faint blue everywhere, warm light low from one side
#@ ring color=#102040 bright=0.2
#@ arc1 dir=90 width=80 color=#ff8000 bright=0.7 fade=3s
0 0
31.4159 0.5
# over the next 6 table radii of travel, the warm light swings to the far side
#@ arc1 dir=270 fade=6r
62.8319 1
#@ wait 2s
#@ arc1 bright=0 fade=4s
```

## 2. The file

- UTF-8 text without a byte order mark. Lines end in LF or CRLF. The extension is `.thrl`.
- A line is at most 200 bytes, not counting its line ending. A reader ignores a longer line completely.
- Spaces and tabs separate words. They are also allowed before the first word and after the last.
- Everything is case-sensitive and lower case, except hex digits, `e`/`E` in numbers, and free text.
- A **number** is a decimal such as `3`, `-0.25`, `.5` or `1e-05`. `inf`, `nan` and hex are not numbers.

Each line is one of:

| Line | Meaning |
|---|---|
| empty | nothing |
| `theta rho` | a point (section 3) |
| `#@ word ...` | a directive (sections 4 to 6) |
| any other line starting with `#` | a comment |

The first line must be `#@ thrl 1`. The `1` is the version of this definition.

## 3. Points

A point is exactly two numbers.

- `theta` is the angle in radians, from -20000 to 20000. It is not wrapped: 0 to 62.83 is ten full turns.
- `rho` is the distance from the centre: 0 is the centre, 1 is the rim.

Between two points, theta and rho both change evenly, so `0 0` to `31.4159 0.5` is a spiral, not a straight line.
The ball never lifts. A drawing needs at least two points.

**Straight through the centre:** go in to rho 0, change theta by half a turn there, and come out: `0 0.5`, `0 0`,
`3.14159 0`, `3.14159 0.5`. Turning at rho 0 moves nothing, so a table may make that turn any way it likes, or skip it.

**Distance** is measured in table radii, written `r`. Between points (t1, r1) and (t2, r2) it is

    sqrt( ((r1 + r2) / 2 * (t2 - t1))^2 + (r2 - r1)^2 )

and it builds up evenly as the ball goes from one to the other. Distance is 0 at the first point. Bringing the ball to
the first point does not count.

## 4. Where a directive takes effect

A directive takes effect **when the ball arrives at the last point above it**. Directives above the first point take
effect when play starts, before the ball moves. Directives at the same place take effect in the order written.

## 5. Light

There are five lights, and what you see is their sum:

- `ring` lights the whole ring evenly.
- `arc1`, `arc2`, `arc3`, `arc4` each light one side of the ring.

A light line names a light and the settings to change: `#@ arc1 dir=90 color=#ff8000 fade=2s`.
Settings that are not named are left alone.

| Setting | Values | Default | Meaning |
|---|---|---|---|
| `color` | `#rrggbb` | `#ffffff` | sRGB, as on a screen |
| `bright` | 0 to 1 | 1 | share of full light: 0.5 is half the light |
| `dir` | degrees from -36000 to 36000, or `ball`, `ball+N`, `ball-N` | 0 | arcs only: where the middle of the arc is |
| `width` | 1 to 360 degrees | 90 | arcs only: the whole width |
| `soft` | 0 to 1 | 1 | arcs only: 0 is a hard edge, 1 fades from the middle to the edge |
| `fade` | `Ns` (seconds) or `Nr` (table radii of travel), N from 0 to 10000 | `0s` | how long this line's changes take |

**Direction** uses the same angle as theta, in degrees: `dir=90` is the side where the ball is at theta = pi/2.
`dir=ball` keeps the arc beside the ball and `dir=ball+180` keeps it opposite.

**First use.** Every light is dark until its first line. That line starts from the defaults, so a light comes on at
full brightness unless it says otherwise.

**Fades**
- Each setting moves evenly from its value at that moment to the new one. Colour moves evenly in light, not in hex.
- A later line replaces only the settings it names. Other fades carry on.
- If the light is dark and not coming up, only `bright` fades. Its other settings change at once, because nobody can
  see them move.
- `dir` moves through the numbers as written: 0 to 360 is one full turn, and 350 to 10 goes back the long way. To or
  from `ball`, it takes the shorter way. If both are equally long, either is right.
- Seconds keep running while the drawing is paused. Table radii do not.

**The sum, exactly.** For an LED at angle *x*, with *d* the angle between *x* and `dir` (0 to 180), h = width / 2 and
e = h * soft, an arc's weight is 1 if d <= h - e, else 0 if d >= h, else (h - d) / e. The ring's weight is always 1.
Convert each colour from sRGB to linear light, multiply by `bright` and the weight, add the five lights, and limit
each of red, green and blue to 1.

**What a table may do.** It may dim everything by the same factor (the owner's dimmer, or a power limit), and it may
soften sudden changes by up to half a second. If a person sets the light by hand during a drawing, their choice wins
until the drawing ends or they hand the light back. After the last point the final look stays.
A file with no light lines leaves the table's light as it was.

## 6. Other directives

| Directive | Meaning |
|---|---|
| `#@ speed N` | From here on, N times the owner's chosen speed, 0.1 to 1. It starts at 1. A file can slow the ball but never exceed the owner's speed. |
| `#@ wait Ns` | Rest the ball here for 0 to 60 seconds. Directives after it wait too. A pause stops this clock. |
| `#@ title ...` | Name of the drawing. The rest of the line is free text. |
| `#@ by ...` | Who made it |
| `#@ about ...` | A sentence about it |
| `#@ license ...` | Terms of use, such as `CC-BY-4.0` |

## 7. Mistakes and newer files

A reader never refuses to draw because of the light. It reports the problem if it can, and:

| Problem | What the reader does |
|---|---|
| first line is not `#@ thrl N` | plays the points and ignores every directive |
| version N is newer than it knows | plays the points and ignores every directive |
| unknown directive | ignores the line |
| unknown setting, such as `glow=3`, or `dir` on `ring` | ignores that setting and uses the rest |
| known setting with a bad or out-of-range value, or given twice | ignores the whole line |
| a word without `=` in a light line, or a light line that changes no setting | ignores the whole line |
| `thrl` anywhere but the first line | ignores the line |
| a line that is not a valid point | ignores the line |
| rho below 0 or above 1 | uses 0 or 1 |

A program that *writes* files must produce none of these. `thrl.py check` reports them all.

New settings and directives can be added to version 1, because old readers skip them. The version changes only if an
old reader would get an existing file wrong.

## 8. Limits every player must meet

- 64 light lines within any 64 points in a row, without disturbing the ball
- any number of points and any length of file that fits its storage

## 9. Checking an implementation

`thrl.py` is the reference reader. `vectors.json` holds small files with the light they must give at chosen moments.
A player passes when every value is within 0.005 of the expected one.
