#!/usr/bin/env python3
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""
Oasis Mini — virtual-board mechanism model (emulator-agnostic).

This is the teardown-derived model the test harness plugs into whatever emulator
we pick (QEMU first, Wokwi fallback). It turns raw peripheral activity into a
physical table state, and vice-versa:

  * WS2812 (RMT on GPIO38)  -> 43 RGB pixels              [decode_ws2812]
  * DRV8833 coils (LEDC PWM) -> microstep phase -> steps  [MicrostepIntegrator]
  * two-link rotary arm: joint angles <-> ball (x,y)/(r,theta)  [TwoLinkArm]

All geometry constants are PLACEHOLDERS until bench calibration (WillyGarage keeps
an equivalent CalBlob in NVS). The structure is what matters here; numbers get
pinned later. Pure stdlib, no hardware, no network — safe to run anywhere.
"""
from __future__ import annotations
import math
from dataclasses import dataclass, field

# ---------------------------------------------------------------------------
# WS2812 ring (43 px on GPIO38, GRB). Decode an RMT pulse train to pixels.
# WS2812 timing: a bit = one high pulse then a low pulse. "1" has a long high
# (~0.8us), "0" a short high (~0.4us). We threshold on the high duration.
# ---------------------------------------------------------------------------
NUM_LEDS = 43
WS2812_HIGH_THRESH_NS = 625  # between T0H(~400) and T1H(~800)

def decode_ws2812(pulses, num_leds=NUM_LEDS):
    """pulses: iterable of (high_ns, low_ns) RMT items, MSB-first per byte,
    byte order GRB. Returns list of (r,g,b). Extra/short trailing data ignored."""
    bits = []
    for high_ns, low_ns in pulses:
        if high_ns <= 0:
            continue
        bits.append(1 if high_ns >= WS2812_HIGH_THRESH_NS else 0)
    # pack to bytes
    nbytes = len(bits) // 8
    vals = []
    for i in range(nbytes):
        b = 0
        for k in range(8):
            b = (b << 1) | bits[i * 8 + k]
        vals.append(b)
    pixels = []
    for i in range(min(num_leds, len(vals) // 3)):
        g, r, b = vals[3 * i], vals[3 * i + 1], vals[3 * i + 2]  # GRB on the wire
        pixels.append((r, g, b))
    return pixels


# ---------------------------------------------------------------------------
# Microstep integrator. The firmware drives each coil pair with sin/cos duties
# (current-control microstepping). We recover the electrical phase from the two
# coil currents and unwrap it into an accumulated step count.
# ---------------------------------------------------------------------------
@dataclass
class MicrostepIntegrator:
    steps_per_rev: float = 10237.0   # WG: ~10237 steps per arm revolution (placeholder)
    _last_phase: float | None = None
    _accum: float = 0.0              # accumulated electrical radians (unwrapped)

    def update(self, coil_a: float, coil_b: float) -> None:
        """coil_a, coil_b in [-1,1] (cos/sin current). Call every emulated tick."""
        if coil_a == 0.0 and coil_b == 0.0:
            return  # coils idle: hold position
        phase = math.atan2(coil_b, coil_a)
        if self._last_phase is not None:
            d = phase - self._last_phase
            # unwrap to nearest
            while d > math.pi:
                d -= 2 * math.pi
            while d < -math.pi:
                d += 2 * math.pi
            self._accum += d
        self._last_phase = phase

    @property
    def revs(self) -> float:
        # one electrical revolution = one full step of 4-step commutation;
        # scale by steps_per_rev for mechanical revs. Here we expose electrical
        # revolutions; callers map to mechanical angle with their own gearing.
        return self._accum / (2 * math.pi)

    def angle_rad(self) -> float:
        """Mechanical joint angle (rad), given steps_per_rev full steps / rev."""
        full_steps = self._accum / (2 * math.pi)  # 1 elec rev == 1 full step
        return (full_steps / self.steps_per_rev) * 2 * math.pi


# ---------------------------------------------------------------------------
# Two-link planar arm (shoulder + elbow). Joint angles -> ball position, and
# the inverse. Lengths are placeholders; calibrate on the bench.
# ---------------------------------------------------------------------------
@dataclass
class TwoLinkArm:
    l1: float = 1.0   # shoulder link length (normalized radius units)
    l2: float = 1.0   # elbow link length

    def forward(self, th1: float, th2: float):
        """th1 shoulder, th2 elbow (rad). Returns (x, y)."""
        x = self.l1 * math.cos(th1) + self.l2 * math.cos(th1 + th2)
        y = self.l1 * math.sin(th1) + self.l2 * math.sin(th1 + th2)
        return x, y

    def inverse(self, x: float, y: float, elbow_up: bool = True):
        """(x,y) -> (th1, th2). Raises if unreachable."""
        r2 = x * x + y * y
        c2 = (r2 - self.l1 ** 2 - self.l2 ** 2) / (2 * self.l1 * self.l2)
        if c2 < -1.0 - 1e-9 or c2 > 1.0 + 1e-9:
            raise ValueError("target unreachable")
        c2 = max(-1.0, min(1.0, c2))
        th2 = math.acos(c2) * (1 if elbow_up else -1)
        k1 = self.l1 + self.l2 * math.cos(th2)
        k2 = self.l2 * math.sin(th2)
        th1 = math.atan2(y, x) - math.atan2(k2, k1)
        return th1, th2

    @staticmethod
    def to_polar(x: float, y: float):
        return math.hypot(x, y), math.atan2(y, x)


def _selftest():
    ok = True

    # 1) WS2812 decode: build a frame of 3 pixels (red, green, blue) GRB on wire.
    def byte_pulses(v):
        out = []
        for k in range(7, -1, -1):
            bit = (v >> k) & 1
            out.append((800, 450) if bit else (400, 850))
        return out
    frame = []
    for (r, g, b) in [(255, 0, 0), (0, 255, 0), (0, 0, 255)]:
        frame += byte_pulses(g) + byte_pulses(r) + byte_pulses(b)  # GRB
    px = decode_ws2812(frame, num_leds=3)
    want = [(255, 0, 0), (0, 255, 0), (0, 0, 255)]
    print("WS2812 decode:", px, "OK" if px == want else "FAIL"); ok &= px == want

    # 2) Microstep integrator: sweep phase forward by exactly 100 full steps.
    mi = MicrostepIntegrator(steps_per_rev=10237.0)
    microsteps_per_full = 256
    total_full = 100
    for s in range(total_full * microsteps_per_full):
        ph = 2 * math.pi * (s / microsteps_per_full)
        mi.update(math.cos(ph), math.sin(ph))
    got_full = mi._accum / (2 * math.pi)
    print(f"microstep integ: {got_full:.2f} full steps (want ~{total_full})",
          "OK" if abs(got_full - total_full) < 0.5 else "FAIL")
    ok &= abs(got_full - total_full) < 0.5

    # 3) Arm FK/IK round-trip.
    arm = TwoLinkArm(l1=1.0, l2=0.8)
    for (th1, th2) in [(0.3, 0.7), (-0.5, 1.2), (1.0, -0.6)]:
        x, y = arm.forward(th1, th2)
        r1, r2 = arm.inverse(x, y, elbow_up=(th2 >= 0))
        x2, y2 = arm.forward(r1, r2)
        good = abs(x - x2) < 1e-6 and abs(y - y2) < 1e-6
        print(f"arm FK/IK ({th1},{th2}) -> ({x:.3f},{y:.3f}) r/t round-trip",
              "OK" if good else "FAIL")
        ok &= good

    print("\nSELFTEST", "PASS" if ok else "FAIL")
    return ok


if __name__ == "__main__":
    import sys
    sys.exit(0 if _selftest() else 1)
