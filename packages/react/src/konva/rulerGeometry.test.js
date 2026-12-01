import { describe, expect, it } from 'vitest';
import { buildRulerTicks, chooseRulerMajorStep, RULER_LABEL_FONT_SIZE_PX } from './rulerGeometry.js';

const SCALE_BY_ZOOM = new Map([[50, 0.5], [100, 1], [200, 2], [400, 4]]);

describe('Konva ruler geometry', () => {
  it.each([...SCALE_BY_ZOOM])('keeps major labels at least 48 CSS px apart at %i%% zoom', (zoom, scale) => {
    const step = chooseRulerMajorStep(scale);
    const ticks = buildRulerTicks(960, scale);
    const labels = ticks.filter(tick => tick.major);

    expect(step * scale).toBeGreaterThanOrEqual(48);
    expect([1, 2, 5]).toContain(step / (10 ** Math.floor(Math.log10(step))));
    expect(labels[0]).toMatchObject({ value: 0, major: true, label: '0' });
    for (let index = 1; index < labels.length; index++) {
      expect((labels[index].value - labels[index - 1].value) * scale).toBeGreaterThanOrEqual(48);
    }
    expect(ticks.some(tick => !tick.major)).toBe(true);
    expect(ticks.every(tick => tick.value >= 0 && tick.value <= 960)).toBe(true);
  });

  it('does not emit duplicate labels or out-of-order ticks at an exact endpoint', () => {
    const ticks = buildRulerTicks(100, 1);
    expect(ticks.at(-1).value).toBe(100);
    expect(ticks.filter(tick => tick.label !== null).map(tick => tick.value)).toEqual(
      [...new Set(ticks.filter(tick => tick.label !== null).map(tick => tick.value))],
    );
  });

  it('keeps an appended extent tick minor and unlabeled', () => {
    expect(buildRulerTicks(973, 1).at(-1)).toEqual({ value: 973, major: false, label: null });
  });
});
