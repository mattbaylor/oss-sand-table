// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
import { css } from 'lit';
export const base = css`
  :host { box-sizing: border-box; } *, *::before, *::after { box-sizing: inherit; }
  button, input, select, textarea { font: inherit; color: var(--text); }
  button, .button { background: var(--button); border: 1px solid var(--edge); border-radius: 7px; color: var(--text); padding: 6px 12px; cursor: pointer; white-space: nowrap; }
  button:hover:not(:disabled) { background: var(--hover); }
  a.button { display: inline-flex; align-items: center; justify-content: center; text-decoration: none; }
  button.main, a.button.main { background: var(--sand); border-color: var(--sand); color: var(--ink); font-weight: 600; } button.main:hover:not(:disabled), a.button.main:hover { background: var(--sand-hover); }
  button[aria-pressed=true], button[aria-pressed=true]:hover:not(:disabled) { background: var(--sand); border-color: var(--sand); color: var(--ink); }
  button.plain { background: none; border-color: transparent; padding: 4px 8px; color: var(--dim); } button.plain:hover { color: var(--text); }
  button:disabled, button.main:disabled, select:disabled, input:disabled { opacity: 1; background: none; border: 1px dashed var(--edge); color: var(--dim); cursor: default; }
  :focus-visible { outline: 2px solid var(--sand); outline-offset: 2px; }
  input[type=text], input[type=number], select, textarea { background: var(--field); border: 1px solid var(--edge); border-radius: 6px; padding: 5px 8px; min-width: 0; }
  input[type=range] { accent-color: var(--sand); min-width: 0; margin: 0; height: 24px; } input[type=checkbox] { accent-color: var(--sand); }
  input[type=color] { width: 44px; height: 28px; padding: 2px; background: var(--field); border: 1px solid var(--edge); border-radius: 6px; cursor: pointer; }
  ::placeholder { color: var(--dim); opacity: 1; }
  /* for a screen reader only */ .heard { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  output, .num { font-variant-numeric: tabular-nums; }
  @media (pointer: coarse) { button, .button, select, input[type=text], input[type=number] { min-height: 42px; } input[type=range] { height: 40px; } input[type=color] { height: 42px; } }
`;
