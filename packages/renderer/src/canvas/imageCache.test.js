import { describe, expect, it, vi } from 'vitest';
import {
  IMAGE_CACHE_LIMIT_BYTES,
  createCanonicalImageCache,
  decodedImageBytes,
  imageDecodeSize,
} from './imageCache.js';

const descriptor = (overrides = {}) => ({
  kind: 'image',
  id: 'pic-1',
  assetId: 'asset:1',
  frame: { x: 0, y: 0, width: 320, height: 180, rotation: 0 },
  crop: { left: 0, top: 0, right: 0, bottom: 0 },
  flipH: false,
  flipV: false,
  alpha: 1,
  ...overrides,
});

const source = { width: 1600, height: 900 };
const bitmap = (width, height) => ({ width, height, close: vi.fn() });
// What the decode hook resolves with: the bitmap plus the dimensions it was decoded at.
const decoded = (width, height) => ({ bitmap: bitmap(width, height), width, height });

describe('image decode size', () => {
  it('never upscales past the cropped source', () => {
    expect(imageDecodeSize({ source, crop: descriptor().crop, frame: descriptor().frame }))
      .toEqual({ width: 1600, height: 900 });
  });

  it('downsamples to the largest on-slide display size at 400% and DPR 2', () => {
    expect(imageDecodeSize({ source, crop: descriptor().crop, frame: { width: 40, height: 22.5 } }))
      .toEqual({ width: 320, height: 180 });
    expect(imageDecodeSize({ source, crop: descriptor().crop, frame: { width: 10, height: 5 } }))
      .toEqual({ width: 80, height: 40 });
    expect(imageDecodeSize({ source, crop: descriptor().crop, frame: { width: 10, height: 5 }, zoom: 2, dpr: 1 }))
      .toEqual({ width: 20, height: 10 });
  });

  it('applies the crop before sizing and keeps whole pixels', () => {
    expect(imageDecodeSize({ source, crop: { left: 0.1, top: 0.2, right: 0.3, bottom: 0.4 }, frame: { width: 240, height: 135 } }))
      .toEqual({ width: 960, height: 360 });
    expect(imageDecodeSize({ source: { width: 3, height: 3 }, crop: { left: 0.99, top: 0, right: 0, bottom: 0 }, frame: { width: 10, height: 10 } }))
      .toEqual({ width: 1, height: 3 });
  });

  it('counts decoded bytes from the pixel dimensions', () => {
    expect(decodedImageBytes(160, 90)).toBe(160 * 90 * 4);
  });
});

describe('canonical image cache', () => {
  it('decodes once per session, asset and size, sharing an in-flight decode', async () => {
    const decode = vi.fn(async () => decoded(100, 50));
    const cache = createCanonicalImageCache({ decode });
    try {
      const [first, second] = await Promise.all([
        cache.ensure([descriptor()], async () => ({ bytes: new Uint8Array([1]), contentType: 'image/png' }), { sessionKey: 's1' }),
        cache.ensure([descriptor()], async () => ({ bytes: new Uint8Array([1]), contentType: 'image/png' }), { sessionKey: 's1' }),
      ]);
      expect(decode).toHaveBeenCalledTimes(1);
      expect(first.status).toBe('ready');
      expect(second.handles.get('asset:1')).toBe(first.handles.get('asset:1'));
      await cache.ensure([descriptor()], async () => ({ bytes: new Uint8Array([1]), contentType: 'image/png' }), { sessionKey: 's1' });
      expect(decode).toHaveBeenCalledTimes(1);
    } finally {
      cache.dispose();
    }
  });

  it('keeps equal asset ids from different sessions apart', async () => {
    const decode = vi.fn(async () => decoded(10, 10));
    const cache = createCanonicalImageCache({ decode });
    try {
      await cache.ensure([descriptor()], async () => ({ bytes: new Uint8Array([1]), contentType: 'image/png' }), { sessionKey: 's1' });
      await cache.ensure([descriptor()], async () => ({ bytes: new Uint8Array([1]), contentType: 'image/png' }), { sessionKey: 's2' });
      expect(decode).toHaveBeenCalledTimes(2);
      expect(cache.getStats().entries).toBe(2);
    } finally {
      cache.dispose();
    }
  });

  it('evicts the least recently used entry when the decoded cap is reached', async () => {
    const cache = createCanonicalImageCache({ limitBytes: 3 * decodedImageBytes(10, 10), decode: async () => decoded(10, 10) });
    try {
      const resolver = async () => ({ bytes: new Uint8Array([1]), contentType: 'image/png' });
      await cache.ensure([descriptor({ assetId: 'a' })], resolver, { sessionKey: 's' });
      await cache.ensure([descriptor({ assetId: 'b' })], resolver, { sessionKey: 's' });
      await cache.ensure([descriptor({ assetId: 'c' })], resolver, { sessionKey: 's' });
      await cache.ensure([descriptor({ assetId: 'a' })], resolver, { sessionKey: 's' }); // touch a
      await cache.ensure([descriptor({ assetId: 'd' })], resolver, { sessionKey: 's' }); // evicts b
      expect(cache.getStats().entries).toBe(3);
      expect(cache.get('s', 'a')).toBeTruthy();
      expect(cache.get('s', 'b')).toBeFalsy();
      expect(cache.get('s', 'c')).toBeTruthy();
      expect(cache.get('s', 'd')).toBeTruthy();
    } finally {
      cache.dispose();
    }
  });

  it('refuses an image that cannot fit the cap on its own, and a failed decode', async () => {
    const cache = createCanonicalImageCache({ limitBytes: decodedImageBytes(10, 10), decode: async () => decoded(20, 20) });
    try {
      const tooBig = await cache.ensure([descriptor()], async () => ({ bytes: new Uint8Array([1]), contentType: 'image/png' }), { sessionKey: 's' });
      expect(tooBig.status).toBe('refused');
      expect(tooBig.diagnostics).toEqual([{ code: 'image-memory-cap', objectId: 'pic-1' }]);
    } finally {
      cache.dispose();
    }
    const failing = createCanonicalImageCache({ decode: async () => { throw new Error('decode failed'); } });
    try {
      const failed = await failing.ensure([descriptor()], async () => ({ bytes: new Uint8Array([1]), contentType: 'image/jpeg' }), { sessionKey: 's' });
      expect(failed.status).toBe('refused');
      expect(failed.diagnostics).toEqual([{ code: 'image-decode-failed', objectId: 'pic-1' }]);
    } finally {
      failing.dispose();
    }
    const missing = createCanonicalImageCache({ decode: async () => decoded(1, 1) });
    try {
      const unresolved = await missing.ensure([descriptor()], async () => null, { sessionKey: 's' });
      expect(unresolved.status).toBe('refused');
      expect(unresolved.diagnostics).toEqual([{ code: 'image-asset-missing', objectId: 'pic-1' }]);
    } finally {
      missing.dispose();
    }
  });

  it('closes every decoded bitmap on dispose and never closes one it evicted', async () => {
    const created = [];
    const cache = createCanonicalImageCache({ limitBytes: 2 * decodedImageBytes(10, 10), decode: async () => { const image = bitmap(10, 10); created.push(image); return { bitmap: image, width: 10, height: 10 }; } });
    const resolver = async () => ({ bytes: new Uint8Array([1]), contentType: 'image/png' });
    await cache.ensure([descriptor({ assetId: 'a' })], resolver, { sessionKey: 's' });
    await cache.ensure([descriptor({ assetId: 'b' })], resolver, { sessionKey: 's' });
    await cache.ensure([descriptor({ assetId: 'c' })], resolver, { sessionKey: 's' }); // evicts a
    expect(created[0].close).not.toHaveBeenCalled();
    cache.dispose();
    expect(created[1].close).toHaveBeenCalledTimes(1);
    expect(created[2].close).toHaveBeenCalledTimes(1);
    expect(IMAGE_CACHE_LIMIT_BYTES).toBe(256 * 1024 * 1024);
  });
});
