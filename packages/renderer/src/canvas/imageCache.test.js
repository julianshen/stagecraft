import { describe, expect, it, vi } from 'vitest';
import {
  IMAGE_CACHE_LIMIT_BYTES,
  createCanonicalImageCache,
  decodedImageBytes,
  decodeImageBitmap,
  imageDecodeRegion,
  imageDecodeSize,
  readImageSourceSize,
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
    // Out-of-range and non-finite crop fractions clamp instead of producing a negative region.
    expect(imageDecodeRegion({ source, crop: { left: -1, right: 2, top: Number.NaN }, frame: { width: 10, height: 10 } }).target)
      .toEqual({ width: 1, height: 80 }); // width clamps to 1, height is the 10pt display size x 8
    // A missing source width falls back to one pixel; the display size then caps the other axis.
    expect(imageDecodeRegion({ source: { width: Number.NaN, height: 90 }, crop: {}, frame: {} }).target).toEqual({ width: 1, height: 8 });
    expect(decodedImageBytes(160, 90)).toBe(160 * 90 * 4);
    expect(IMAGE_CACHE_LIMIT_BYTES).toBe(256 * 1024 * 1024);
  });
});

const pngHeader = (width, height) => {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width); view.setUint32(20, height);
  return bytes;
};
const jpegHeader = (width, height) => {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xc0, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0, 0xff, 0xd9]);
  return bytes;
};

describe('image source size', () => {
  it('reads PNG and JPEG headers and refuses anything unreadable', () => {
    expect(readImageSourceSize(pngHeader(160, 90))).toEqual({ w: 160, h: 90 });
    expect(readImageSourceSize(jpegHeader(320, 180))).toEqual({ w: 320, h: 180 });
    expect(readImageSourceSize(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(readImageSourceSize(null)).toBeNull();
    expect(readImageSourceSize(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBeNull();
    // A JPEG that runs out of segments, or whose segment stream is not markers, has no size.
    expect(readImageSourceSize(Uint8Array.from([0xff, 0xd8, ...Array.from({ length: 30 }, () => 0x00)]))).toBeNull();
    expect(readImageSourceSize(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 100, ...Array.from({ length: 40 }, () => 0x11)]))).toBeNull();
    // Zero dimensions are as unreadable as garbage.
    expect(readImageSourceSize(pngHeader(0, 90))).toBeNull();
    expect(readImageSourceSize(jpegHeader(160, 0))).toBeNull();
  });

  it('sizes a picture from its bytes when the resolver does not know the size (B9)', async () => {
    const decode = decodeHook();
    const cache = createCanonicalImageCache({ decode });
    try {
      // No width/height from the resolver, and a 160x90 PNG header in the bytes.
      const dimensionless = async () => ({ bytes: pngHeader(160, 90), contentType: 'image/png' });
      const result = await cache.ensure([descriptor()], dimensionless, { sessionKey: 's' });
      expect(result.status).toBe('ready');
      const options = decode.mock.calls.at(-1)[2];
      expect(options.rect).toEqual({ sx: 0, sy: 0, sw: 160, sh: 90 });
      expect(options.target).toEqual({ width: 160, height: 90 });
      // A crop works too, because the size no longer has to come from the resolver.
      const cropped = await cache.ensure([descriptor({ assetId: 'cropped', crop: { left: 0.1, top: 0, right: 0.4, bottom: 0 } })], dimensionless, { sessionKey: 's' });
      expect(cropped.status).toBe('ready');
      expect(decode.mock.calls.at(-1)[2].rect).toEqual({ sx: 16, sy: 0, sw: 80, sh: 90 });
    } finally {
      cache.dispose();
    }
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

  it('treats a failing orientation probe as unsupported', async () => {
    const cache = createCanonicalImageCache({ decode: async () => { throw new Error('no probe'); } });
    try {
      const result = await cache.ensure([descriptor({ orientation: 6 })], resolver, { sessionKey: 's' });
      expect(result.status).toBe('refused');
      expect(result.diagnostics).toEqual([{ code: 'image-orientation-unsupported', objectId: 'pic-1' }]);
    } finally {
      cache.dispose();
    }
  });

  it('rolls a slide back when its decodes turn out larger than planned', async () => {
    // The planned size fits, but the decode returns a bigger bitmap; with nothing else cached to
    // evict, the slide cannot be admitted and the partial entries are removed again.
    const cache = createCanonicalImageCache({
      limitBytes: 2 * decodedImageBytes(10, 10),
      decode: async (bytes, contentType, options) => (options?.rect === undefined && bytes.length < 200 ? decoded(2, 1) : decoded(20, 20)),
    });
    const ten = async () => ({ bytes: new Uint8Array([1, 2]), contentType: 'image/png', width: 10, height: 10 });
    try {
      const result = await cache.ensure([descriptor({ frame: { x: 0, y: 0, width: 10, height: 10 } })], ten, { sessionKey: 's' });
      expect(result.status).toBe('refused');
      expect(result.diagnostics).toEqual([{ code: 'image-memory-cap', objectId: 'pic-1' }]);
      expect(cache.getStats().entries).toBe(0);
    } finally {
      cache.dispose();
    }
  });

  it('handles empty slides, unknown lookups and repeated orientation probes', async () => {
    const decode = decodeHook();
    const cache = createCanonicalImageCache({ decode });
    try {
      expect((await cache.ensure([], resolver, { sessionKey: 's' })).status).toBe('ready');
      expect((await cache.ensure([{ id: 'no-asset' }, null], resolver, { sessionKey: 's' })).status).toBe('ready');
      expect(cache.get('s', 'never-decoded')).toBeNull();
      await cache.ensure([descriptor({ orientation: 6 })], resolver, { sessionKey: 's' });
      const probeCalls = decode.mock.calls.filter(([, , options]) => options?.rect === undefined).length;
      await cache.ensure([descriptor({ assetId: 'second', orientation: 6 })], resolver, { sessionKey: 's' });
      expect(decode.mock.calls.filter(([, , options]) => options?.rect === undefined).length).toBe(probeCalls);
      cache.flushRetired();
      cache.dispose();
      cache.dispose(); // idempotent
    } finally {
      cache.dispose();
    }
  });

  it('refuses to decode without a browser bitmap constructor', async () => {
    await expect(decodeImageBitmap(new Uint8Array([1]), 'image/png', {})).rejects.toThrow(/decode unavailable/);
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
