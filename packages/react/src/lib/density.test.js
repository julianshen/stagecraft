import { DENSITIES, normalizeDensity } from './density.js';

describe('density', () => {
  it('accepts the scales the stylesheet defines', () => {
    for (const value of ['default', 'compact', 'cozy']) expect(normalizeDensity(value)).toBe(value);
  });

  it('normalises the alias that never existed in CSS, and anything unknown', () => {
    // `comfortable` was the editor's default prop for a while; no `[data-density="comfortable"]` rule exists, so
    // it rendered the base scale by accident. It maps to `default` on purpose now.
    expect(normalizeDensity('comfortable')).toBe('default');
    expect(normalizeDensity(undefined)).toBe('default');
    expect(normalizeDensity('spacious')).toBe('default');
  });

  it('lists exactly the scales the stylesheet styles', () => {
    expect(DENSITIES).toEqual(['default', 'compact', 'cozy']);
  });
});
