// The editor chrome sets type only in the sizes of the design file's text styles (docs/figma/type.json,
// refreshed with docs/figma/export-type.js). Sizes off that ramp that already ship are listed in
// type-ramp-baseline.json, and the list only shrinks: a new off-ramp size fails, and so does a listed one
// that is gone, so the list is tightened in the same change that fixes it.
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import type from '../docs/figma/type.json';
import baseline from './type-ramp-baseline.json';
import { chromeFontSizes } from './helpers/chromeType.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const RAMP = new Set(Object.values(type.styles).map((style) => `${style.size}px`));

// { 'where | size': count } for every size off the ramp.
function offRamp() {
  const counts = {};
  for (const { where, size } of chromeFontSizes(ROOT)) {
    if (RAMP.has(size)) continue;
    const key = `${where} | ${size}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

describe('the chrome type ramp', () => {
  const actual = offRamp();

  it('reads the ramp from the Figma text styles', () => {
    expect(RAMP.size).toBeGreaterThan(0);
    for (const size of RAMP) expect(size).toMatch(/^\d+(\.\d+)?px$/);
  });

  it('adds no font size off the ramp', () => {
    const added = Object.entries(actual).filter(([key, count]) => count > (baseline[key] ?? 0)).map(([key]) => key);
    expect(added, `off the ramp (${[...RAMP].join(', ')}); use a Figma text style's size`).toEqual([]);
  });

  it('lists only off-ramp sizes that still ship', () => {
    const fixed = Object.entries(baseline).filter(([key, count]) => (actual[key] ?? 0) < count).map(([key]) => key);
    expect(fixed, 'fixed: lower or remove these entries in tests/type-ramp-baseline.json').toEqual([]);
  });
});
