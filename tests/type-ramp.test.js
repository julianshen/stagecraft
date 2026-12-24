// The editor chrome sets type only in the sizes of the design file's text styles (docs/figma/type.json,
// refreshed with docs/figma/export-type.js). A size that is not one of them fails, naming where it is.
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import type from '../docs/figma/type.json';
import { chromeFontSizes } from './helpers/chromeType.js';
import { RULER_LABEL_FONT_SIZE_PX } from '../packages/react/src/konva/rulerGeometry.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const RAMP = new Set(Object.values(type.styles).map((style) => `${style.size}px`));

describe('the chrome type ramp', () => {
  it('reads the ramp from the Figma text styles', () => {
    expect(RAMP.size).toBeGreaterThan(0);
    for (const size of RAMP) expect(size).toMatch(/^\d+(\.\d+)?px$/);
  });

  it('sets every chrome font size from a Figma text style', () => {
    const offRamp = chromeFontSizes(ROOT).filter(({ size }) => !RAMP.has(size)).map(({ where, size }) => `${where} | ${size}`);
    expect(offRamp, `off the ramp (${[...RAMP].join(', ')}); use a Figma text style's size, or add the style in Figma first`).toEqual([]);
  });

  // A source the check stopped reading would pass with nothing to compare.
  it('reads sizes from the stylesheets and from the components', () => {
    const found = chromeFontSizes(ROOT);
    for (const sheet of ['packages/react/src/styles/main.css', 'packages/react/src/styles/ui.css', 'packages/react/src/styles/canonical.css', 'apps/playground/src/components/views/SourceWorkspace.css']) {
      expect(found.some(({ where }) => where.startsWith(`${sheet} `)), sheet).toBe(true);
    }
    expect(found.some(({ where }) => where.endsWith('.jsx'))).toBe(true);
    expect(found.some(({ where }) => /stagecraft-canonical-(text|placeholder)/.test(where))).toBe(false);
  });

  // The canvas ruler draws its numbers from a constant, which no stylesheet or utility carries.
  it('draws the canvas ruler numbers at a Figma text style size', () => {
    expect(RAMP.has(`${RULER_LABEL_FONT_SIZE_PX}px`)).toBe(true);
  });
});
