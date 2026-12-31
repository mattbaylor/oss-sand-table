// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css } from 'lit';

/** Every color of the pages around the sand, once for dark and once for light. The browser's own setting picks. Text on any ground here has
 *  4.5:1 or more, and --edge, the outline of anything that can be used, 3:1 or more. --line only parts one thing from the next. What shows real light (the sand, the ring, the keyframes) is always on --night. */
const theme = css`
  :root { color-scheme: light dark; scroll-padding-top: 72px; --night: #17181a;
    --bg: #f5f2eb; --panel: #fff; --card: #faf8f3; --field: #fff; --button: #efeadf; --hover: #e0d9ca; --line: #d8d2c4; --edge: #7a7365;
    --text: #26231d; --dim: #5c574c; --sand: #7a5210; --sand-hover: #5f3f0a; --ink: #fff; --bad: #a8321a; --live: #a63c12; --pink: #b3245a; }
  @media (prefers-color-scheme: dark) { :root {
    --bg: #17181a; --panel: #202225; --card: #1b1d20; --field: #15161a; --button: #2b2e32; --hover: #363a3f; --line: #35383d; --edge: #858a93;
    --text: #ece7dd; --dim: #b9b5ab; --sand: #e3c48f; --sand-hover: #f0d5a6; --ink: #221b0e; --bad: #ff9d86; --live: #ff8f6b; --pink: #ff6f91; } }
  body { margin: 0; background: var(--bg); color: var(--text); }`;
document.adoptedStyleSheets = [...document.adoptedStyleSheets, theme.styleSheet!];
