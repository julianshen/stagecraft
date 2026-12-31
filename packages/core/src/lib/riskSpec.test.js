import { describe, it, expect } from 'vitest';
import { SEVERITY_HEX, SEVERITIES } from './riskSpec.js';
import { oklchToHex } from './color.js';

describe('risk severity palette', () => {
  it('is a traffic-light ramp — high red, med amber, low green — with a grey for an unknown severity', () => {
    expect(SEVERITIES).toEqual(['high', 'med', 'low']);
    expect(SEVERITY_HEX).toEqual({
      high: oklchToHex('oklch(0.55 0.2 25)'), med: oklchToHex('oklch(0.65 0.15 75)'), low: oklchToHex('oklch(0.62 0.15 150)'), fallback: 'AAAAAA',
    });
    for (const constant of [SEVERITY_HEX, SEVERITIES]) expect(Object.isFrozen(constant)).toBe(true);
  });
});
