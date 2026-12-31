import { describe, it, expect } from 'vitest';
import { oklchToHex } from './color.js';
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
  it('is the background and ink of each class', () => {
    expect(SCHEME_COLORS).toEqual({
      '': { bg: 'FFFFFF', ink: '0A0A0B' },
      ink: { bg: '15171C', ink: 'F8F8F6' },
      dark: { bg: '0C0E12', ink: 'F0F2F5' },
      cream: { bg: 'F5F1EA', ink: '1A1A1A' },
      accent: { bg: SLIDE_ACCENT, ink: 'FFFFFF' },
    });
  });

  it('names the slide accent', () => expect(SLIDE_ACCENT).toBe(oklchToHex('oklch(0.62 0.17 265)')));

  it('gives a slide its class\'s colours, and the white default for a class it does not know', () => {
    expect(schemeColors({ layout: 'thanks' })).toBe(SCHEME_COLORS.ink);
    expect(schemeColors({ layout: 'cover', bg: 'cream' })).toBe(SCHEME_COLORS.cream);
    expect(schemeColors({ layout: 'cover', bg: 'toString' })).toBe(SCHEME_COLORS['']);
  });
});
