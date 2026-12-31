# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""No two tables are alike. This draws one by lot, inside what the firmware should take: for the first setup's test and for the emulated table anyone can run.
Angles are in full steps, 10,240 to a joint turn. The ranges are our own, around the one table we measured: the sensor's width and the catch are WillyGarage's figures."""
import math
REV, CATCH = 10240, 494
def draw(r):
    """r is a random.Random. The same seed gives the same table, so new measures go at the end."""
    m = {"switch": r.uniform(380, 460),     # how far past folded the elbow switches the sensor off
         "play": r.uniform(0, 35),          # how far the elbow's motor turns before the elbow follows
         "at": r.uniform(0, REV),           # where the shoulder's mark is, counted from where the shoulder stands
         "half": r.uniform(75, 105),        # half of the mark's width
         "out": r.uniform(1200, 2200),      # how far from folded the elbow stands
         "ring": r.uniform(0, 360),         # the direction LED 1 is in, in degrees from the shoulder's mark
         "arm": 98.4 * r.uniform(.98, 1.02)}   # both links together, in mm
    m["switch"] -= m["play"]              # people measured the switch at the motor (460 at most), so with the play in it
    return m
def home(m): return f"{m['at']:.0f}:{m['half']:.0f}:{m['out']:.0f}"          # $OASIS_HOME
def table(m): return f"{m['switch']:.0f}:{CATCH}:{m['play']:.0f}"            # $OASIS_TABLE
def ball(m, p0, e):
    """Where the ball is, with the shoulder's motor at p0 and the elbow at e: mm from the middle, below 0 past it, and the direction in degrees."""
    return m["arm"] * math.sin(e / REV * math.pi), (p0 - m["at"]) / REV * 360 - 90 + e / REV * 180
