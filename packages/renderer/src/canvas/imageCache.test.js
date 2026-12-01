import { describe, expect, it, vi } from 'vitest';
import {
  IMAGE_CACHE_LIMIT_BYTES,
  createCanonicalImageCache,
  decodedImageBytes,
  imageDecodeRegion,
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
  orientation: 1,
  ...overrides,
});

const source = { width: 1600, height: 900 };
const bitmap = (width, height) => ({ width, height, close: vi.fn() });
const decoded = (width, height) => ({ bitmap: bitmap(width, height), width, height });
// The orientation probe decodes a 2x1 JPEG; answer 2x1 so the engine is treated as supporting
// imageOrientation:'none' unless a test says otherwise.
const decodeHook = () => vi.fn(async (bytes, contentType, options) => (
  options?.rect === undefined && bytes.length < 200
    ? decoded(2, 1)
    : decoded(options.target.width, options.target.height)
));
const resolver = async () => ({ bytes: new Uint8Array([1, 2, 3]), contentType: 'image/png', width: source.width, height: source.height });

describe('image decode region', () => {
  it('takes the crop rectangle in source pixels and sizes only the cropped region', () => {
    const region = imageDecodeRegion({ source, crop: { left: 0.1, top: 0.2, right: 0.3, bottom: 0.4 }, frame: { width: 320, height: 180 } });
    expect(region.rect).toEqual({ sx: 160, sy: 180, sw: 960, sh: 360 });
    expect(region.target).toEqual({ width: 960, height: 360 });
    expect(imageDecodeRegion({ source, crop: descriptor().crop, frame: { width: 40, height: 22.5 } }).target)
      .toEqual({ width: 320, height: 180 });
    expect(imageDecodeRegion({ source, crop: descriptor().crop, frame: { width: 10, height: 5 }, zoom: 2, dpr: 1 }).target)
      .toEqual({ width: 20, height: 10 });
    expect(imageDecodeSize({ source, crop: descriptor().crop, frame: descriptor().frame })).toEqual({ width: 1600, height: 900 });
    expect(imageDecodeRegion({ source: { width: 3, height: 3 }, crop: { left: 0.99, top: 0, right: 0, bottom: 0 }, frame: { width: 10, height: 10 } }).target)
      .toEqual({ width: 1, height: 3 });
    expect(decodedImageBytes(160, 90)).toBe(160 * 90 * 4);
    expect(IMAGE_CACHE_LIMIT_BYTES).toBe(256 * 1024 * 1024);
  });
});

describe('canonical image cache', () => {
  it('decodes the crop rectangle itself, not the whole picture (B1)', async () => {
    const decode = decodeHook();
    const cache = createCanonicalImageCache({ decode });
    try {
      await cache.ensure([descriptor({ crop: { left: 0.4, top: 0.4, right: 0.4, bottom: 0.4 } })], resolver, { sessionKey: 's' });
      const options = decode.mock.calls.at(-1)[2];
      expect(options.rect).toEqual({ sx: 640, sy: 360, sw: 320, sh: 180 });
      expect(options.target).toEqual({ width: 320, height: 180 });
    } finally {
      cache.dispose();
    }
  });

  it('reuses an entry only when it is at least as large as the frame now needs (B2)', async () => {
    const decode = decodeHook();
    const cache = createCanonicalImageCache({ decode });
    const small = { width: 10, height: 10 };
    const smallSource = async () => ({ bytes: new Uint8Array([1, 2]), contentType: 'image/png', width: small.width, height: small.height });
    try {
      // A 1x1 pt frame needs 8x8 px, so the decode is small.
      await cache.ensure([descriptor({ frame: { x: 0, y: 0, width: 1, height: 1 } })], smallSource, { sessionKey: 's' });
      expect(cache.get('s', 'asset:1').width).toBe(8);
      const decodes = decode.mock.calls.length;
      await cache.ensure([descriptor({ frame: { x: 0, y: 0, width: 1, height: 1 } })], smallSource, { sessionKey: 's' });
      expect(decode.mock.calls.length).toBe(decodes); // same need: reused
      // A 2x2 pt frame needs 16x16 px: the 8x8 entry must not be stretched.
      await cache.ensure([descriptor({ frame: { x: 0, y: 0, width: 2, height: 2 } })], smallSource, { sessionKey: 's' });
      expect(decode.mock.calls.length).toBeGreaterThan(decodes);
      expect(cache.get('s', 'asset:1').width).toBe(10); // capped at the source, still larger than 8
    } finally {
      cache.dispose();
    }
  });

  it('refuses a slide whose pictures cannot fit the cap, and keeps what it already served (B3)', async () => {
    // Each 10x10 decode is 400 B; the cache holds three, and one unrelated entry is already there.
    const cache = createCanonicalImageCache({ limitBytes: 3 * decodedImageBytes(10, 10), decode: decodeHook() });
    const ten = async () => ({ bytes: new Uint8Array([1, 2]), contentType: 'image/png', width: 10, height: 10 });
    const frame = { x: 0, y: 0, width: 10, height: 10 }; // 10 * 4 * 2 = 80 >= 10, so target = source 10x10
    try {
      await cache.ensure([descriptor({ assetId: 'kept', frame })], ten, { sessionKey: 's' });
      const refused = await cache.ensure(
        [descriptor({ assetId: 'big-a', frame }), descriptor({ assetId: 'big-b', frame }), descriptor({ assetId: 'big-c', frame }), descriptor({ assetId: 'big-d', frame })],
        ten,
        { sessionKey: 's' },
      );
      expect(refused.status).toBe('refused');
      expect(refused.diagnostics).toEqual([
        { code: 'image-memory-cap', objectId: 'pic-1' },
        { code: 'image-memory-cap', objectId: 'pic-1' },
        { code: 'image-memory-cap', objectId: 'pic-1' },
        { code: 'image-memory-cap', objectId: 'pic-1' },
      ]);
      expect(cache.get('s', 'kept')).toBeTruthy();
      expect(cache.get('s', 'big-a')).toBeFalsy();
    } finally {
      cache.dispose();
    }
  });

  it('closes evicted bitmaps at the start of the next ensure, never one it handed out (B4)', async () => {
    const created = [];
    const cache = createCanonicalImageCache({
      limitBytes: 2 * decodedImageBytes(10, 10),
      decode: async (bytes, contentType, options) => {
        if (options?.rect === undefined && bytes.length < 200) return decoded(2, 1);
        const image = bitmap(10, 10);
        created.push(image);
        return { bitmap: image, width: 10, height: 10 };
      },
    });
    const ten = async () => ({ bytes: new Uint8Array([1, 2]), contentType: 'image/png', width: 10, height: 10 });
    try {
      const first = await cache.ensure([descriptor({ assetId: 'a' })], ten, { sessionKey: 's' });
      const handedOut = first.handles.get('a');
      await cache.ensure([descriptor({ assetId: 'b' })], ten, { sessionKey: 's' });
      await cache.ensure([descriptor({ assetId: 'c' })], ten, { sessionKey: 's' }); // evicts a
      expect(handedOut.close).not.toHaveBeenCalled();
      await cache.ensure([descriptor({ assetId: 'd' })], ten, { sessionKey: 's' }); // next ensure closes a
      expect(handedOut.close).toHaveBeenCalledTimes(1);
      expect(created.at(-1).close).not.toHaveBeenCalled();
    } finally {
      cache.dispose();
    }
  });

  it('closes retired bitmaps on demand and reports the queue', async () => {
    const created = [];
    const cache = createCanonicalImageCache({
      limitBytes: decodedImageBytes(10, 10),
      decode: async (bytes, contentType, options) => {
        if (options?.rect === undefined && bytes.length < 200) return decoded(2, 1);
        const image = bitmap(10, 10);
        created.push(image);
        return { bitmap: image, width: 10, height: 10 };
      },
    });
    const ten = async () => ({ bytes: new Uint8Array([1, 2]), contentType: 'image/png', width: 10, height: 10 });
    try {
      await cache.ensure([descriptor({ assetId: 'a' })], ten, { sessionKey: 's' });
      await cache.ensure([descriptor({ assetId: 'b' })], ten, { sessionKey: 's' }); // retires a
      expect(cache.getStats().retired).toBe(1);
      cache.flushRetired();
      expect(cache.getStats().retired).toBe(0);
      expect(created[0].close).toHaveBeenCalledTimes(1);
    } finally {
      cache.dispose();
    }
  });

  it('refuses an EXIF-oriented picture where this engine cannot decode the stored raster (B5)', async () => {
    const unsupporting = createCanonicalImageCache({ decode: async (bytes, contentType, options) => (options?.rect === undefined && bytes.length < 200 ? decoded(1, 2) : decoded(10, 10)) });
    try {
      const rotated = await unsupporting.ensure([descriptor({ orientation: 6 })], resolver, { sessionKey: 's' });
      expect(rotated.status).toBe('refused');
      expect(rotated.diagnostics).toEqual([{ code: 'image-orientation-unsupported', objectId: 'pic-1' }]);
      const upright = await unsupporting.ensure([descriptor({ orientation: 1 })], resolver, { sessionKey: 's' });
      expect(upright.status).toBe('ready');
    } finally {
      unsupporting.dispose();
    }
  });

  it('decodes a slide a few pictures at a time, and reports the branch failures', async () => {
    let active = 0;
    let peak = 0;
    const decode = vi.fn(async (bytes, contentType, options) => {
      if (options?.rect === undefined && bytes.length < 200) return decoded(2, 1);
      active += 1;
      peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 2));
      active -= 1;
      return decoded(10, 10);
    });
    const cache = createCanonicalImageCache({ decode, concurrency: 4 });
    const ten = async () => ({ bytes: new Uint8Array([1, 2]), contentType: 'image/png', width: 10, height: 10 });
    try {
      const many = Array.from({ length: 9 }, (_, index) => descriptor({ assetId: `asset-${index}` }));
      const result = await cache.ensure(many, ten, { sessionKey: 's' });
      expect(result.status).toBe('ready');
      expect(peak).toBeGreaterThan(1);
      expect(peak).toBeLessThanOrEqual(4);
    } finally {
      cache.dispose();
    }

    const cache2 = createCanonicalImageCache({ decode: async (bytes, contentType, options) => { if (options?.rect === undefined && bytes.length < 200) return decoded(2, 1); throw new Error('nope'); } });
    try {
      expect((await cache2.ensure([descriptor()], resolver, { sessionKey: 's' })).diagnostics).toEqual([{ code: 'image-decode-failed', objectId: 'pic-1' }]);
      expect((await cache2.ensure([descriptor()], async () => null, { sessionKey: 's' })).diagnostics).toEqual([{ code: 'image-asset-missing', objectId: 'pic-1' }]);
      const croppedNoSize = await cache2.ensure(
        [descriptor({ crop: { left: 0.1, top: 0, right: 0.1, bottom: 0 } })],
        async () => ({ bytes: new Uint8Array([1]), contentType: 'image/png' }),
        { sessionKey: 's' },
      );
      expect(croppedNoSize.diagnostics).toEqual([{ code: 'image-size-unknown', objectId: 'pic-1' }]);
    } finally {
      cache2.dispose();
    }
    const closed = createCanonicalImageCache({ decode: async () => decoded(1, 1) });
    closed.dispose();
    await expect(closed.ensure([], resolver, {})).rejects.toThrow(/DISPOSED/);
  });

  it('keeps equal asset ids from different sessions apart and dedupes in-flight decodes', async () => {
    const decode = vi.fn(async (bytes, contentType, options) => (options?.rect === undefined && bytes.length < 200 ? decoded(2, 1) : decoded(10, 10)));
    const cache = createCanonicalImageCache({ decode });
    try {
      await Promise.all([
        cache.ensure([descriptor()], resolver, { sessionKey: 's1' }),
        cache.ensure([descriptor()], resolver, { sessionKey: 's1' }),
      ]);
      await cache.ensure([descriptor()], resolver, { sessionKey: 's2' });
      const pictureDecodes = decode.mock.calls.filter(([, , options]) => options?.rect !== undefined).length;
      expect(pictureDecodes).toBe(2);
      expect(cache.getStats().entries).toBe(2);
    } finally {
      cache.dispose();
    }
  });
});
