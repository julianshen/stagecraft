import { afterEach, describe, expect, it, vi } from 'vitest';

const textMetrics = vi.hoisted(() => vi.fn());
vi.mock('@stagecraft/renderer/canvas/paint.js', () => ({ textMetrics }));
const { layoutTextMetrics } = await import('./layoutTextMetrics.js');

const withFonts = (fonts) => Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
afterEach(() => { delete document.fonts; textMetrics.mockReset(); });

describe('layoutTextMetrics', () => {
  it('measures once the layouts\' fonts are in, in every weight they use', async () => {
    const loaded = [];
    withFonts({ load: async (spec) => { loaded.push(spec); } });
    const metrics = {};
    textMetrics.mockImplementation(() => { expect(loaded).toHaveLength(8); return metrics; });
    expect(await layoutTextMetrics()).toBe(metrics);
    expect(loaded).toContain('600 16px "Inter"');
    expect(loaded).toContain('500 16px "JetBrains Mono"');
  });

  it('measures with the fallback when a font fails to load, or the page has no font loader', async () => {
    const metrics = {};
    textMetrics.mockReturnValue(metrics);
    withFonts({ load: () => Promise.reject(new Error('offline')) });
    expect(await layoutTextMetrics()).toBe(metrics);
    delete document.fonts;
    expect(await layoutTextMetrics()).toBe(metrics);
  });

  it('does not hold the export up for a font that never arrives', async () => {
    vi.useFakeTimers();
    try {
      const metrics = {};
      textMetrics.mockReturnValue(metrics);
      withFonts({ load: () => new Promise(() => {}) });
      const got = layoutTextMetrics();
      await vi.advanceTimersByTimeAsync(3000);
      expect(await got).toBe(metrics);
    } finally { vi.useRealTimers(); }
  }, 2000);

  it('gives none where there is no canvas to measure on, leaving the export its built-in widths', async () => {
    textMetrics.mockImplementation(() => { throw new Error('no 2d context'); });
    expect(await layoutTextMetrics()).toBeUndefined();
  });
});
