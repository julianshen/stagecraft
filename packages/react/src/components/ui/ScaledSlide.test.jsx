// <ScaledSlide> in jsdom: the device-pixel floor it publishes for content that must stay at least one device
// pixel wide (a table's rules) follows the screen, not only the slide's size. A window dragged between screens
// of different density keeps its CSS size, so nothing resizes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { ScaledSlide } from './Primitives.jsx';

const original = window.devicePixelRatio;
const originalMatchMedia = window.matchMedia;
afterEach(() => {
  cleanup();
  Object.defineProperty(window, 'devicePixelRatio', { value: original, configurable: true });
  window.matchMedia = originalMatchMedia;
  vi.restoreAllMocks();
});

describe('<ScaledSlide> and the screen\'s pixel ratio', () => {
  it('updates the device-pixel floor when only the pixel ratio changes, in each direction', () => {
    // A resolution query fires only when its match flips: when the ratio leaves or reaches the value it names.
    const queries = new Map();
    window.matchMedia = vi.fn((q) => ({
      addEventListener: (_, f) => queries.set(f, q),
      removeEventListener: (_, f) => queries.delete(f),
    }));
    const setDpr = (to) => {
      const from = window.devicePixelRatio;
      Object.defineProperty(window, 'devicePixelRatio', { value: to, configurable: true });
      const flipped = [`(resolution: ${from}dppx)`, `(resolution: ${to}dppx)`];
      act(() => [...queries].filter(([, q]) => flipped.includes(q)).forEach(([f]) => f()));
    };
    // A phone-sized room: 384 px wide is a scale of 0.2, so one slide pixel is 0.2 CSS px.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 384, height: 216, top: 0, left: 0, right: 384, bottom: 216 });
    Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true });
    const { container } = render(<ScaledSlide><div /></ScaledSlide>);
    const floor = () => container.querySelector('[data-scaled-slide]').style.getPropertyValue('--sc-device-px');
    expect(floor()).toBe('5px'); // 1 / (0.2 · 1)
    setDpr(2.5);
    expect(floor()).toBe('2px'); // 1 / (0.2 · 2.5)
    setDpr(1);
    expect(floor()).toBe('5px');
  });
});
