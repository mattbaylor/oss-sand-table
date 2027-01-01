# Before our firmware goes on the table

Every line needs a yes, in order. "Done" in part A is about the one table this has run on: do A1, A3, A4 and A7 again for yours.
**The full first setup in part C has run step by step on one real table, but not yet from start to finish.** The short one has worked there. Part C says what ran.
Times, from a rehearsal against an emulated chip at real USB speed (`harness/qemu/usb.py`) and one real backup: backup 27 minutes, flash 3 to 5, B and C about an hour. Back to stock: 13 to 16 minutes.

## A. Before flashing
| | Gate | How | State |
|---|---|---|---|
| A1 | Backup is whole | 16 MB, its MD5 written down; partition table, bootloader and both programs pass their own checksums | done |
| A2 | Restore works on the emulated table | `harness/qemu/restore.sh`: our firmware in, Espressif's own flashing tool writes the backup over it, bytes compared | done: every byte matches |
| A3 | A second copy of the backup exists | It holds the table's private key, so the copy is encrypted, on another computer, with its key kept somewhere else | done: fetched back and decrypted, every byte matches |
| A4 | Power supply can feed it | Ours came with a 5 V, 2 A adapter. See B0 | the LED cap stays at 0.5 A |
| A5 | Our firmware never goes through the centre | See "The elbow catch". `fw_test.py` checks it on the emulated arm | done |
| A6 | Fault tests pass | `harness/qemu/fault_test.py` | done, all 12; run again on the final image |
| A7 | A backup from the same day | Our firmware uses the whole flash, so stock's patterns go too, and an older backup lacks the ones added since. First step at the table, below | on the day |

**A7, the fresh backup.** Plug the table into the computer FIRST: moving the plug cuts the power, and stock may move the ball when it starts. Then let stock stop where C wants the ball, and run `STAY=1 tools/dump_flash_chunked.sh`. It only reads, takes about half an hour, and
must end with "VERIFY OK". The chip then waits, so stock doesn't start and move the ball. Next comes `tools/flash_ours.sh /dev/cu.XXXX table.bin`
(keep that image, its MD5 and the source it was built from together), which refuses to run without that backup. Going back uses the newest
verified backup by itself. `STAY=1` on the flash tool too leaves our firmware waiting, for a flash with nobody there; `tools/listen.sh /dev/cu.XXXX` starts it.
**Interrupted:** during the backup nothing has changed. During the flash neither firmware starts (rehearsed: ring and motors get nothing); run the same command again. Afterwards make a second copy, like A3.

**If the table already runs our firmware** and you want to start from nothing, all of it goes too: drawings, playlists, password, keys, WiFi. Save the drawings first. Keep this backup apart, or `restore_stock.sh` would take it
for stock: put `OASIS_BACKUP_DIR=~/oasis-firmware/ours` before both commands. Bring the ball about halfway out with a drawing beforehand. After that our firmware moves nothing by itself when the power comes back, so the plug may be moved.

**B0, the sum.** The LEDs may take 0.5 A at most (`LED_MAX_MA`), by the usual 20 mA per colour. The board, WiFi and motors come on top, and the
motor current is not known. A USB meter in the cable while stock draws gives it. Go only if the label is at least 0.5 A above what stock
draws with its lights off. Raise `LED_MAX_MA` only from those two readings.

## The elbow catch
The author of [WillyGarage's firmware](https://github.com/WillyGarage/oasis-sand-table) measured this on **another** Oasis Mini: 0.336 rad (19 degrees, 547 steps) past
folded, the elbow meets a one-way catch ([the figure](https://github.com/WillyGarage/oasis-sand-table/blob/2c2469caaf32003b62f67f8464b51cbd60289a96/firmware/our-fw/our-fw.ino#L13),
[the story](https://github.com/WillyGarage/oasis-sand-table#the-snap-in-the-middle-of-the-night)). The calibration file published with that firmware puts the same catch at
[0.303 rad, 494 steps](https://github.com/WillyGarage/oasis-sand-table/blob/2c2469caaf32003b62f67f8464b51cbd60289a96/firmware-notes/calibration.json),
so we keep clear of the nearer one. It was once forced through with a loud snap. Nobody has measured it on our table, and we won't:
measuring it means driving into it. Their rule is ours now: **to the middle, never through it.**

In a whole drawing the elbow stays between 0 and 152 degrees from folded, and at the centre the shoulder turns half round instead.

Only homing goes past folded, on purpose: 460 steps (16 degrees), because that is where the sensor lets go. It leaves 34 to 87 steps (1 to 3 degrees) before the catch.

**The sensor is not trusted alone.** Whenever the firmware knows where the elbow is, no move takes it more than
20 steps beyond where the sensor let go at the last homing, and never more than 490 past folded, sensor or not. `GET /bench` shows this table's own figure as `let_go`.
It goes slowly near there. If homing reaches the limit, this firmware may not suit the table: it stops, locks the arm and keeps it locked, through restarts too,
until the first setup has been done again. `lowest()` and `refuse()` in `motion.c` do this; `harness/qemu/home_test.py` tests it. The first setup has its own guards: see C.

| The firmware knows where the elbow is | It doesn't, so homing has only the sensor |
|---|---|
| After any homing since the power came on | The first homing after this version is installed |
| At the end of the first setup, when a person has found the middle | After a fault, or when the elbow was stopped by force. Then nothing moves: the arm is locked until the setup is done again |
| After a power cut at rest, also in a rest within a drawing: the place is saved two seconds after the arm stops, and wiped before it moves again | |
| After a power cut while it moves: the place is written down every 14 steps (`place.c`), and homing counts its limit from there. Not while a file is saved: a power cut then locks the arm, and the setup has to be done again | |
| After a run faster than 15 mm/s. The elbow may have slipped a little, so the next homing counts anew | |

**When it knows where the arm is, homing brings the ball out to 19 mm first** and then turns the shoulder the short way to its mark. That leaves a short line in the sand. It is there because a motor that
sticks while the shoulder turns makes the elbow fold: from the middle that could reach the catch, from 19 mm out it can't (`to_mark()` in `motion.c`). If the mark isn't there, it stops and says that the arm isn't
where it was left. The arm is then locked, and the setup finds everything anew.

**Until 2026-12-31** homing after a power cut in the middle of a drawing went inwards by half a turn at most, with only the sensor to stop it. From the rim, at the widest reach, that is too short: a real table stopped there, with
the ball 10 mm past the middle. From anywhere else a failed sensor would have let it fold into the catch. `home_test.py cut` tries both.

If something pushes the elbow while the power is off, the saved place is wrong. Turned outwards, homing stops early and locks the arm for nothing: do the first setup again.
Turned inwards, the limit comes later than it should, and the sensor has to do its work.

**When something went wrong,** sign in on the table's page and open `/log` in the same browser. It has the last 32 KB of what the table wrote down, also from before a restart or an update, but not from before a power cut. It names your WiFi network, so look before you post it.

**Two inputs nobody has explained.** GPIO 5 and 11 look like inputs in the original firmware. They could be a sensor at the elbow, the motor drivers' fault lines, or nothing. `GET /bench` shows under `inputs` how often each was high
and low since the power came on, and where the arm was at the last 12 changes: `[shoulder, elbow, high]` in motor steps. The firmware only reads them, and nothing depends on them. If one of them changes at the same elbow
angle every time on your table, please open an issue: that would be a second sensor, and it could stop a stuck motor in time.

## What we rely on, and who else says so
Our firmware, the emulator and its tests share these numbers, so a passing test proves none of them. A mistake in the first one went unnoticed that way.

| Fact | Source outside our own code | Sure? |
|---|---|---|
| A joint turn is 10,240 full steps | WillyGarage measured 10,237. A real run took the time it predicts | yes; the first two questions in C show another |
| Turning the shoulder drags the elbow by 1/5 | How the belt runs; the second question in C would show another figure | yes |
| Two equal links; full reach is 98.4 mm, and drawings use 97% | None for the millimetres | shape yes, size unmeasured |
| Motor 0 is the shoulder, motor 1 the elbow | WillyGarage's pin map | yes; C shows it |
| Which way each motor turns | **None** | **not before C, whose first two questions prove it** |
| Drawings keep the elbow on one side of folded | WillyGarage's rule | yes |
| The catch, 494 to 547 steps past folded | WillyGarage, on another Mini (links above) | not checked here, on purpose |
| The shoulder's mark is about 178 steps wide, once a turn | WillyGarage | the first setup measures it |
| The elbow can switch the same sensor off, 460 steps past folded | Measured on our table. **WillyGarage believes the elbow has no sensor** | yes; the first setup measures it on each table |
| Where LED 0 is, and that the numbers run clockwise | Our table | the first setup asks, on each table |
| 20 mA per LED colour | The usual figure for this LED type | not measured |

## B. First power-up, arm locked
Our firmware starts with the arm locked and the motors unpowered. It can't draw or home until C passes. Leave the ball in: the arm can't be seen,
only the ball. Keep a hand near the plug.
1. The ring blinks a sign-in code. If the colours are wrong or the ring stays dark, stop here: LED pin or colour order.
2. Join the "Sand table XXXX" WiFi (`tools/listen.sh /dev/cu.XXXX` restarts the table and shows its password; the network and the code last ten minutes, and a restart brings both back), open `https://192.168.4.1`, sign in, choose a password.
3. After ten minutes the table's underside must be no more than warm.

## C. The first setup, judged from the ball
**Before flashing**, get the ball **halfway out, or a little further**, and the sand smooth. The best way: let stock do a full wipe, and pull the power plug when the ball is there.
We don't remember stock moving the ball when the power comes back, but nobody has checked. Look again, and repeat it if the ball is closer in. With the table already plugged into the computer, stop stock there instead of pulling the plug.
Then make the fresh backup (A7) and flash without cutting the power, because stock may home when it starts. If the ball is nearer to the middle, don't begin: on a table that was never set up, the firmware doesn't know yet which way is out. Put stock back and let
it draw again. Nobody has to open the table. Once a table has been set up, the page offers to bring the ball out: 2,200 steps outwards, which is safe from the sensor's place past the middle on, and doesn't need the sensor.

Smooth the sand, open Settings, Arm, "Set up the arm", and answer what the page asks. The page lists these seven steps and checks them off. Nothing moves until you answer. Allow half an hour, and stay with the table.

1. **Light.** The whole ring glows softly during the setup, so that you see the sand. Move the one pink light to the ball. This tells the firmware where the ring begins.
2. **An eighth of a turn.** The light must stay with the ball, and the ball must keep its distance. If either is wrong, the arm stays locked:

   | What is wrong | The ball goes round | Its distance from the middle, starting 72 mm out |
   |---|---|---|
   | nothing | 45 degrees, with the light | the same |
   | the motors are crossed | 31 degrees | 20 mm further out, or 30 mm closer |
   | one motor runs backwards | 36 degrees, or the other way | 10 to 15 mm different |
   | the scale is wrong by 4 | 180 or 11 degrees | the same |
   | the LEDs run the other way | 45 degrees, the light goes the other way | the same |

   From halfway out, none of these takes the elbow to the catch in an eighth of a turn. In a whole turn they could, so that comes after.
3. **One whole circle, in two halves.** The same two questions after each half. The sensor must come on once and go off once.
4. **To the middle.** The ball rolls a little way in, and you say whether it came closer. Then it rolls on slowly, and you tap once when it looks like it is in the middle. That only has to look right. If it stops before the middle, just wait:
   it draws a circle to see how far there is still to go, and rolls again. Then come circles around that place, yellow and blue in turn. You say which of the last two is bigger. No answer is wrong: each only says where to go on.
5. **Until the ball stands still.** The ball turns once in a few places close to the middle, with a green light, until you say that it stayed in one place.
6. **Until it just moves.** The ball turns a little further out each time, 0.4 mm, until you see it move, and then the same further in. Halfway between the two is the middle. This is done twice. If the two don't agree, or the answers show that small movements are hard to see, there is a third time.
7. **Past the middle and back.** The ball goes about 14 mm beyond, until the elbow switches the sensor, and comes back. It never goes more than 475 steps past, and the last 30 go one by one, with the sensor read after each. If the sensor hasn't let go by
   then, it may not be working, or this firmware doesn't suit the table: the ball comes back and the arm stays locked. If it has, the ball turns once more in the middle, standing still, and you say whether it is there. A short test of the outer arm ends the setup. The table keeps what it learned (`fold`, `let_go`, where the ring begins) and unlocks. Later homings use that.

That is about 24 circles, and 60 at most.

**Setting up again** is shorter, because the table knows by then that its sensor responds to the elbow: after step 3 the ball rolls in, past the middle, until the sensor responds, comes back and turns in the middle, and you say whether it stays there. About 3 circles, and five minutes.
On that way in only the sensor ends the move, as in homing. If it failed just then, the arm would reach the catch, and Stop would hardly be in time.

**How sure is it?** `firmware/test_setup.c` tries the questions on 920,000 made-up tables and people. Someone who looks carefully gets through in more than 99 of 100 runs, with the middle within 7 steps
(0.2 mm) in 95% of those. Of people with poor eyes and 1 wrong answer in 20, a little more than half get through, and the rest are told to start over. On a table like ours the sensor ends any wrong move. Where the elbow doesn't switch the sensor, a careful person doesn't reach the catch
(at most 1 in 10,000 runs), a careless one in fewer than 1 in 1,000. **How small a movement a real eye sees in sand is a guess** (0.7 mm).

**Why it stops at 475.** Careful people on made-up tables whose sensor doesn't notice the elbow, 40,000 runs, counting the catch at 494: none reach it when the search ends at 475, 2 at 480, 162 at 485, 4,434 at 490.

**Done on a real table so far:** the short way, on 2026-12-31. The first of those builds had been told that table's measure.
Of the long way, steps 1 to 3, comparing circles, the ball standing still, and the way to the sensor and back, each in one build or another. Not yet from start to finish: the one full run, in an earlier version,
ended after 37 circles without settling on a middle, and steps 4 to 6 have been rewritten since. On the emulated table the long way runs whole.

By that table's own readings, the middle it saved moved with each setup: 460 steps from the sensor, then 443, then 424. That is about half a millimeter each time, too small to see in the sand. Since then the setup ends by homing once and keeps what that found.
In v1.0.1 that last homing had only 20 steps of room beyond the sensor's place, and on 2027-01-01 it stopped just short of the sensor there, with the arm locked. Since v1.0.2 it has 40, never beyond 475 in all, and the shoulder
comes to its mark from the same side each time. With that the same table finished its setup: 427 steps in the setup's reading, 420 in the homing. A table whose sensor lets go close to 475 has less room, and may be refused.
After a power cut during a drawing, the same day, the count was 2 steps off. `strayed` in `GET /bench` says how many steps the last homing was off.

**If it is stopped, or the power goes,** the table still knows where its arm is, and can start over from there. If it fails, it brings the ball back out first. So never start with the ball near the middle unless the page offers to bring it out. After opening the arm, tick the box that says so.

**What the ball can't show:** where the arm itself is while the ball sits in the middle, and how close the elbow came to the catch. The 14 mm in step 7 is the only sign of that.

## What the arm protection can't do
- **If the table has lost track of its arm, and the elbow's sensor fails in the setup that follows,** nothing but you stops the elbow before its catch. Press Stop if the ball goes clearly further than 15 mm past the middle.
- **A stuck motor was never tested on a real table,** because it can't be tried on a fully working one. What this guide says about it comes from the emulated table.
- There is one position sensor and no current sensing. While drawing, only the shoulder's mark is checked, once a turn, which can take most of a minute at full speed and longer in a slow drawing.
  **A jammed elbow may go unnoticed until the next homing.**
- **If a motor sticks while the shoulder turns, the elbow folds or opens by itself,** because its belt runs over the shoulder: 2,048 steps for each whole turn, so the catch
  can be reached within a quarter of a turn when the ball is near the middle. The sensor sees it too late. In the first setup's first circle the questions after each half catch it, starting halfway out.
  Homing brings the ball out first when it knows where the arm is. In later circles, in a drawing near the middle, and in homing after a power cut in motion or a fault, nothing helps. The page asks the person to press Stop if the ball leaves its circle.
  The motor drivers can't help: the pin map says DRV8833, and [that chip](https://www.ti.com/lit/ds/symlink/drv8833.pdf) reports only too much current and too much heat, on a pin we don't know to be wired.
- Until noticed, a jammed motor hums at the current its driver allows.
- The emulated arm has no friction, inertia, or belt stretch, so missed steps at speed only show on the real table.

## D. Going back to stock
`tools/restore_stock.sh /dev/cu.XXXX` writes the whole backup, compares it, and restarts. Allow about 15 minutes at 115200 baud (12 in the rehearsal, plus the real chip's erasing). The chip's loader is in ROM, so
an interrupted write can be started again. **The restore has never been tried on a real chip.**

## E. Only the real board can tell
WiFi joining and range; LED timing and motor smoothness while WiFi and HTTPS are busy (HTTPS runs on the core the motors don't use);
memory left with WiFi and three browsers; whether the program runs from the chip's extra memory as it does in the emulator (the USB log says so within a second of starting); setting the clock from the internet; motor heat.
- Page flaw: loading an update while a drawing runs is refused ("stop the drawing first"), but Safari shows "The string did not match the expected pattern". Later: stop the drawing first automatically, and show the reason.
- LED position on our table: the LED at the USB plug is the ring's own number 37, and sits at theta 0. LED0_DEG 308, clockwise. So THRL file LED 0 = the plug LED, rising counterclockwise.
- Speed on our table (smooth spiral on the outer half): 300 steps/s fine, 400 steps/s one whole turn with the shoulder still right (elbow can't be checked), 500 steps/s slipped and the shoulder check stopped it. **15 mm/s (300 steps/s) runs smoothly. 20 mm/s (400 steps/s) is possible and the firmware accepts it, but a drawing may not come out right:** the elbow can slip without anyone knowing.
  After a run faster than 15 the arm finds its center again before the next drawing.
