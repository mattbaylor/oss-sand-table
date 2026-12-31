// Copyright (C) 2026 Matt Baylor
// SPDX-License-Identifier: GPL-3.0-only
/** The licenses a shared drawing may have, and why somebody would pick each. The drawings repository's README says the same. */
export const LICENSES = [
  { id: 'CC-BY-4.0', name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', why: 'You’re happy for anyone to use and change your drawing, as long as they credit you.' },
  { id: 'CC-BY-SA-4.0', name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/', why: 'You want credit, and you want changed versions that people share to stay under the same license.' },
  { id: 'CC0-1.0', name: 'CC0', url: 'https://creativecommons.org/publicdomain/zero/1.0/', why: 'You want anyone to use it for anything, without having to credit you.' },
] as const;
const plain = (s: string) => s.toUpperCase().replace(/[\s_-]+/g, '-');
/** "cc by 4.0" and "CC-BY-4.0" are the same license. */
export const licenseOf = (text = '') => { const t = plain(text.trim()); return LICENSES.find((l) => plain(l.id) === t || plain(l.name) === t); };
