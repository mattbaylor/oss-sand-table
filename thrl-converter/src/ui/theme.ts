// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css } from 'lit';

/** Every color of the pages around the sand, once for light and once for dark. The browser's own setting picks. They are the colors of thrl.ing (site/src/site.css). Text on any
 *  ground here has 4.5:1 or more, and --edge, the outline of anything that can be used, 3:1 or more. --line only parts one thing from the next. What shows real light (the sand, the ring, the keyframes) is always on --night. */
const theme = css`
  :root { color-scheme: light dark; scroll-padding-top: 72px; --night: #140b2e; --moon: #f3efff; --done: #157a3c;
    --bg: #f3efff; --panel: #fff; --card: #f3efff; --field: #fff; --button: #ece8ff; --hover: #d9d2ff; --line: #cfc8ea; --edge: #6a5aa8;
    --text: #1b0a4a; --dim: #4b3f74; --sand: #2a14d6; --sand-hover: #1a0a96; --ink: #fff; --bad: #a3122e; --live: #b3154a; --pink: #b3154a; }
  @media (prefers-color-scheme: dark) { :root {
    --bg: #0f0729; --panel: #1b1040; --card: #140b2e; --field: #140b2e; --button: #2a1a66; --hover: #3a268a; --line: #3b2a78; --edge: #9a86e0;
    --text: #f3efff; --dim: #c9bfec; --sand: #ffc61a; --sand-hover: #ffe07a; --ink: #1b0a4a; --bad: #ff9db0; --live: #ff5f70; --pink: #ff8390; } }
  body { margin: 0; background: var(--bg); color: var(--text); }`;
document.adoptedStyleSheets = [...document.adoptedStyleSheets, theme.styleSheet!];

/** The bar at the top of a page stands in the site's yellow, or deep violet in the dark. What is in it takes on the colors that can be read there. */
export const sun = css`
  .sun { background: var(--bg); color: var(--text); --bg: #ffc61a; --button: #ffe28a; --hover: #fff0bf; --edge: #1b0a4a; --dim: #3a2560; --line: #d99f00; }
  @media (prefers-color-scheme: dark) { .sun { --bg: #1d0d57; --button: #35208a; --hover: #452cab; --edge: #ab99ee; --dim: #d6cbfa; --line: #46318c; } }`;
