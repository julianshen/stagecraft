import { describe, expect, it } from 'vitest';
import { EMU_PER_PX, validCanonicalGeometry } from './units.js';

describe('canonical units', () => {
  it('uses one EMU-per-pixel constant', () => {
    expect(EMU_PER_PX).toBe(9525);
  });

  it('rejects frames that overflow, have no area or carry a non-finite rotation', () => {
    const base = { x: 0, y: 0, width: 190500, height: 95250 };
    expect(validCanonicalGeometry(base)).toBe(true);
    expect(validCanonicalGeometry({ ...base, rotation: 30 })).toBe(true);
    expect(validCanonicalGeometry({ ...base, width: 0 })).toBe(false);
    expect(validCanonicalGeometry({ ...base, height: -1 })).toBe(false);
    expect(validCanonicalGeometry({ ...base, x: 1.5 })).toBe(false);
    expect(validCanonicalGeometry({ ...base, x: Number.MAX_SAFE_INTEGER, width: 2 })).toBe(false);
    expect(validCanonicalGeometry({ ...base, rotation: Number.POSITIVE_INFINITY })).toBe(false);
    expect(validCanonicalGeometry(null)).toBe(false);
  });
});
