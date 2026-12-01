import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { useDevicePixelRatio } from './useDevicePixelRatio.js';

function Probe() {
  const ratio = useDevicePixelRatio();
  return <span data-testid="ratio">{ratio}</span>;
}

afterEach(() => cleanup());

describe('useDevicePixelRatio', () => {
  it('reports the display ratio without a matchMedia implementation', () => {
    const descriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    delete window.matchMedia;
    try {
      expect(typeof window.matchMedia).toBe('undefined');
      const view = render(<Probe />);
      expect(view.getByTestId('ratio').textContent).toBe(String(window.devicePixelRatio || 1));
    } finally {
      if (descriptor) Object.defineProperty(window, 'matchMedia', descriptor);
    }
  });

  it('falls back to one when the display reports no usable ratio', () => {
    const ratioDescriptor = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: undefined });
    try {
      const view = render(<Probe />);
      expect(view.getByTestId('ratio').textContent).toBe('1');
    } finally {
      if (ratioDescriptor) Object.defineProperty(window, 'devicePixelRatio', ratioDescriptor);
      else delete window.devicePixelRatio;
    }
  });
});
