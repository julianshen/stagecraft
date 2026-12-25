import { afterEach, describe, expect, it, vi } from 'vitest';
import { stubLocalStorage } from '../../../../tests/helpers/localStorage.js';
import { generalSettings } from './generalSettings.js';

const order = [];
vi.mock('@stagecraft/renderer/canvas/assets.js', () => ({
  decodeImage: vi.fn(),
  ensureAssets: async (scene, env) => { order.push(`ready ${scene.fonts}`); env.fontEpoch += 1; return true; },
}));
vi.mock('@stagecraft/renderer/canvas/paint.js', () => ({
  createPaintEnv: () => ({ fontEpoch: 0 }),
  envMetrics: (env) => env.fontEpoch,
  paintSlide: (ctx, scene) => { order.push(`paint ${scene.fonts}`); },
}));
vi.mock('@stagecraft/renderer/canvas/scene.js', () => ({
  canvasDraws: (slide) => slide.layout !== 'odd',
  buildScene: (slide, dims, { metrics }) => ({ ...dims, nodes: [], fonts: metrics }),
}));

const { drawsOnCanvas, slideRasterizer } = await import('./slideRaster.js');

stubLocalStorage();
afterEach(() => { vi.restoreAllMocks(); order.length = 0; });

describe('slideRasterizer', () => {
  it('lays a slide out with the fonts it waited for, not those it started with', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ setTransform() {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done({ arrayBuffer: async () => new ArrayBuffer(3) }));
    expect(await slideRasterizer()({ slide: { layout: 'text' }, deck: {} })).toHaveLength(3);
    expect(order).toEqual(['ready 0', 'paint 1']);
  });
});

describe('drawsOnCanvas', () => {
  it('takes the setting, a layout the canvas draws, and a browser with a canvas', () => {
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(drawsOnCanvas({ layout: 'text' })).toBe(false);
    expect(getContext).not.toHaveBeenCalled();
    generalSettings.write({ ...generalSettings.defaults, canvasRenderer: true });
    expect(drawsOnCanvas({ layout: 'text' })).toBe(false);
    getContext.mockReturnValue({});
    expect(drawsOnCanvas({ layout: 'text' })).toBe(true);
    expect(drawsOnCanvas({ layout: 'odd' })).toBe(false);
    expect(drawsOnCanvas({ layout: 'text' }, { canvasRenderer: false })).toBe(false);
  });
});
