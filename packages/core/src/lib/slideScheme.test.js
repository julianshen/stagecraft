import { describe, it, expect } from 'vitest';
import { slideBgClass, textInkOn } from './slideScheme.js';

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
