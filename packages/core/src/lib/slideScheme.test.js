import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { oklchToHex } from '../../../../tests/helpers/oklchToHex.js';
import { slideBgClass, textInkOn, SCHEME_COLORS, SLIDE_ACCENT, schemeColors } from './slideScheme.js';

describe('slideBgClass', () => {
  it('is light by default and for content layouts', () => {
    for (const layout of ['text', 'kpi', 'blank', undefined]) expect(slideBgClass({ layout })).toBe('');
    expect(slideBgClass(null)).toBe('');
  });
  it('honours the cover bg, defaulting to light', () => {
    expect(slideBgClass({ layout: 'cover' })).toBe('');
    expect(slideBgClass({ layout: 'cover', bg: 'accent' })).toBe('accent');
  });
  it('defaults the divider to ink and keeps thanks ink', () => {
    expect(slideBgClass({ layout: 'divider' })).toBe('ink');
    expect(slideBgClass({ layout: 'divider', bg: 'accent' })).toBe('accent');
    expect(slideBgClass({ layout: 'thanks', bg: 'accent' })).toBe('ink');
  });
});

describe('textInkOn', () => {
  it('is light on the dark backgrounds, so new text shows there, and the default ink elsewhere', () => {
    expect(textInkOn({ layout: 'cover', bg: 'ink' })).toBe('#F8F8F6');
    expect(textInkOn({ layout: 'cover', bg: 'dark' })).toBe('#F0F2F5');
    expect(textInkOn({ layout: 'divider', bg: 'accent' })).toBe('#FFFFFF');
    expect(textInkOn({ layout: 'thanks' })).toBe('#F8F8F6');
    for (const slide of [{ layout: 'text' }, { layout: 'cover' }, { layout: 'cover', bg: 'cream' }, { layout: 'blank' }, null]) expect(textInkOn(slide)).toBeUndefined();
  });
});

describe('SCHEME_COLORS', () => {
  // The `.slide` rules in the slide sheet, as { class: { bg, ink } } in hex.
  const css = readFileSync(path.resolve(import.meta.dirname, '../../../react/src/styles/slides.css'), 'utf8');
  const hexOf = (v) => (v === 'white' ? 'FFFFFF' : v.startsWith('oklch(') ? oklchToHex(v) : v.replace('#', '').toUpperCase());
  const rule = (selector) => {
    const body = css.match(new RegExp(`\\.stagecraft-editor ${selector.replace(/\./g, '\\.')} \\{([^}]*)\\}`))[1];
    const prop = (name) => hexOf(body.match(new RegExp(`(?:^|[;\\s])${name}:\\s*([^;]+);`))[1].trim());
    return { bg: prop('background'), ink: prop('color') };
  };

  it('is the background and ink each `.slide` class draws with in the slide sheet', () => {
    expect(SCHEME_COLORS['']).toEqual(rule('.slide'));
    for (const cls of ['dark', 'cream', 'ink', 'accent']) expect(SCHEME_COLORS[cls], cls).toEqual(rule(`.slide.${cls}`));
  });

  it('names the slide accent', () => expect(SLIDE_ACCENT).toBe(oklchToHex('oklch(0.62 0.17 265)')));

  it('gives a slide its class\'s colours, and the white default for a class it does not know', () => {
    expect(schemeColors({ layout: 'thanks' })).toBe(SCHEME_COLORS.ink);
    expect(schemeColors({ layout: 'cover', bg: 'cream' })).toBe(SCHEME_COLORS.cream);
    expect(schemeColors({ layout: 'cover', bg: 'toString' })).toBe(SCHEME_COLORS['']);
  });
});
