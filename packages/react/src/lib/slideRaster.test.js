import { afterEach, describe, expect, it, vi } from 'vitest';

const order = [];
vi.mock('@stagecraft/renderer/canvas/assets.js', () => ({
  decodeImage: vi.fn(),
  sceneAssets: () => ({ images: [] }),
  ensureAssets: async (scene, env) => { order.push(`ready ${scene.fonts}`); env.fontEpoch += 1; return true; },
}));
vi.mock('@stagecraft/renderer/canvas/paint.js', () => ({
  createPaintEnv: () => ({ fontEpoch: 0, images: new Map() }),
  envMetrics: (env) => env.fontEpoch,
  paintSlide: (ctx, scene) => { order.push(`paint ${scene.fonts}`); },
}));
vi.mock('@stagecraft/renderer/canvas/scene.js', () => ({
  buildScene: (slide, dims, { metrics }) => ({ ...dims, nodes: [], fonts: metrics }),
}));

const { slideRasterizer } = await import('./slideRaster.js');

afterEach(() => { vi.restoreAllMocks(); order.length = 0; });

describe('slideRasterizer', () => {
  it('lays a slide out with the fonts it waited for, not those it started with', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ setTransform() {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done({ arrayBuffer: async () => new ArrayBuffer(3) }));
    expect(await slideRasterizer()({ slide: { layout: 'text' }, deck: {} })).toHaveLength(3);
    expect(order).toEqual(['ready 0', 'paint 1']);
  });
});
