import { describe, expect, it, vi } from 'vitest';
import { imageDescriptor as descriptor } from '../../../../tests/helpers/canonicalImage.js';
import {
  IMAGE_CACHE_LIMIT_BYTES,
  createCanonicalImageCache,
  decodedImageBytes,
  decodeImageBitmap,
  imageDecodeRegion,
} from './imageCache.js';

const source = { width: 1600, height: 900 };
const bitmap = (width, height) => ({ width, height, close: vi.fn() });
const decoded = (width, height) => ({ bitmap: bitmap(width, height), width, height });
// The orientation probe asks without a rect; answer 2x1 so the engine counts as supporting
// imageOrientation:'none' unless a test says otherwise. Pictures answer at their target size.
const decodeHook = ({ probe = [2, 1], picture = options => decoded(options.target.width, options.target.height) } = {}) => vi.fn(async (bytes, contentType, options) => (
  // A picture decode always carries its source rect; the orientation probe never does.
  options?.rect === undefined ? decoded(probe[0], probe[1]) : picture(options, bytes)
));
/** A resolver for a picture of the given pixel size. */
const sized = (width, height, contentType = 'image/png') => async () => ({ bytes: new Uint8Array([1, 2]), contentType, width, height });
const resolver = sized(source.width, source.height);

describe('image decode region', () => {
  it('takes the crop rectangle in source pixels and sizes only the cropped region', () => {
    const region = imageDecodeRegion({ source, crop: { left: 0.1, top: 0.2, right: 0.3, bottom: 0.4 }, frame: { width: 320, height: 180 } });
    expect(region.rect).toEqual({ sx: 160, sy: 180, sw: 960, sh: 360 });
    expect(region.target).toEqual({ width: 960, height: 360 });
    expect(imageDecodeRegion({ source, crop: descriptor().crop, frame: { width: 40, height: 22.5 } }).target)
      .toEqual({ width: 320, height: 180 });
    expect(imageDecodeRegion({ source, crop: descriptor().crop, frame: { width: 10, height: 5 }, zoom: 2, dpr: 1 }).target)
      .toEqual({ width: 20, height: 10 });
    expect(imageDecodeRegion({ source, crop: descriptor().crop, frame: descriptor().frame }).target).toEqual({ width: 1600, height: 900 });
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

  it('never reads past the source when the crop edges round apart', () => {
    // Rounding the offset and the length separately can end one pixel past the source on an odd size,
    // and createImageBitmap pads that with transparent black. Edges, not lengths.
    for (const size of [1, 3, 7, 161, 1601]) {
      for (const [left, right] of [[0.5, 0], [0, 0.5], [0.1, 0.1], [0.3, 0.3], [0.9, 0], [0, 0.9]]) {
        const { rect } = imageDecodeRegion({
          source: { width: size, height: size },
          crop: { left, top: left, right, bottom: right },
          frame: { width: 10, height: 10 },
        });
        const label = `size ${size}, crop ${left}/${right}`;
        expect(rect.sx, label).toBeGreaterThanOrEqual(0);
        expect(rect.sy, label).toBeGreaterThanOrEqual(0);
        expect(rect.sw, label).toBeGreaterThanOrEqual(1);
        expect(rect.sh, label).toBeGreaterThanOrEqual(1);
        expect(rect.sx + rect.sw, label).toBeLessThanOrEqual(size);
        expect(rect.sy + rect.sh, label).toBeLessThanOrEqual(size);
      }
    }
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
  it('sizes a picture from its bytes when the resolver does not know the size', async () => {
    // Core's imageBytesSize is the reader (IMG-0); the cache only has to use it when the resolver
    // omits the size, and refuse when the bytes carry no usable header.
    const decode = decodeHook();
    const cache = createCanonicalImageCache({ decode });
    try {
      const dimensionless = async () => ({ bytes: pngHeader(160, 90), contentType: 'image/png' });
      const result = await cache.ensure([descriptor()], dimensionless, { sessionKey: 's' });
      expect(result.status).toBe('ready');
      const options = decode.mock.calls.at(-1)[2];
      expect(options.rect).toEqual({ sx: 0, sy: 0, sw: 160, sh: 90 });
      expect(options.target).toEqual({ width: 160, height: 90 });
      const cropped = await cache.ensure([descriptor({ assetId: 'cropped', crop: { left: 0.1, top: 0, right: 0.4, bottom: 0 } })], dimensionless, { sessionKey: 's' });
      expect(cropped.status).toBe('ready');
      expect(decode.mock.calls.at(-1)[2].rect).toEqual({ sx: 16, sy: 0, sw: 80, sh: 90 });
    } finally {
      cache.dispose();
    }
    const unreadable = createCanonicalImageCache({ decode: decodeHook() });
    try {
      const refused = await unreadable.ensure([descriptor({ crop: { left: 0.1, top: 0, right: 0, bottom: 0 } })], async () => ({ bytes: new Uint8Array([1, 2, 3]), contentType: 'image/png' }), { sessionKey: 's' });
      expect(refused.status).toBe('refused');
      expect(refused.diagnostics).toEqual([{ code: 'image-size-unknown', objectId: 'pic-1' }]);
    } finally {
      unreadable.dispose();
    }
  });
});

describe('canonical image cache', () => {
  it('peeks only fully cached handles for a synchronous revisit before another ensure', async () => {
    const decode = decodeHook();
    const resolve = vi.fn(resolver);
    const cache = createCanonicalImageCache({ decode });
    const image = descriptor({ frame: { x: 0, y: 0, width: 20, height: 10 } });
    try {
      expect(cache.peek([image], { sessionKey: 's' })).toBeNull();
      const first = await cache.ensure([image], resolve, { sessionKey: 's' });
      const calls = { resolve: resolve.mock.calls.length, decode: decode.mock.calls.length };
      const moved = { ...image, frame: { ...image.frame, x: image.frame.x + 100 } };
      const revisit = cache.peek([moved], { sessionKey: 's' });
      expect(revisit).toMatchObject({ status: 'ready', diagnostics: [] });
      expect(revisit.handles.get('pic-1')).toBe(first.handles.get('pic-1'));
      expect(resolve).toHaveBeenCalledTimes(calls.resolve);
      expect(decode).toHaveBeenCalledTimes(calls.decode);
      expect(cache.peek([{ ...moved, frame: { ...moved.frame, width: 200 } }], { sessionKey: 's' })).toBeNull();
    } finally {
      cache.dispose();
    }
  });

  it('decodes the crop rectangle itself, not the whole picture', async () => {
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

  it('reuses an entry only when it is at least as large as the frame now needs', async () => {
    const decode = decodeHook();
    const cache = createCanonicalImageCache({ decode });
    const small = { width: 10, height: 10 };
    const smallSource = sized(small.width, small.height);
    try {
      // A 1x1 pt frame needs 8x8 px, so the decode is small.
      const first = await cache.ensure([descriptor({ frame: { x: 0, y: 0, width: 1, height: 1 } })], smallSource, { sessionKey: 's' });
      expect(first.handles.get('pic-1').width).toBe(8);
      const decodes = decode.mock.calls.length;
      await cache.ensure([descriptor({ frame: { x: 0, y: 0, width: 1, height: 1 } })], smallSource, { sessionKey: 's' });
      expect(decode.mock.calls.length).toBe(decodes); // same need: reused
      // A 2x2 pt frame needs 16x16 px: the 8x8 entry must not be stretched.
      await cache.ensure([descriptor({ frame: { x: 0, y: 0, width: 2, height: 2 } })], smallSource, { sessionKey: 's' });
      expect(decode.mock.calls.length).toBeGreaterThan(decodes);
      const larger = await cache.ensure([descriptor({ frame: { x: 0, y: 0, width: 2, height: 2 } })], smallSource, { sessionKey: 's' });
      expect(larger.handles.get('pic-1').width).toBe(10); // capped at the source, still larger than 8
    } finally {
      cache.dispose();
    }
  });

  it('refuses a slide whose pictures cannot fit the cap, and keeps what it already served', async () => {
    // Each 10x10 decode is 400 B; the cache holds three, and one unrelated entry is already there.
    const cache = createCanonicalImageCache({ limitBytes: 3 * decodedImageBytes(10, 10), decode: decodeHook() });
    const ten = sized(10, 10);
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
      // What it already served is still there; nothing from the refused slide was retained.
      expect(cache.getStats().entries).toBe(1);
      const again = await cache.ensure([descriptor({ assetId: 'kept', frame })], ten, { sessionKey: 's' });
      expect(again.handles.get('pic-1')).toBeTruthy();
    } finally {
      cache.dispose();
    }
  });

  it('closes evicted bitmaps at the start of the next ensure, never one it handed out', async () => {
    const created = [];
    const cache = createCanonicalImageCache({
      limitBytes: 2 * decodedImageBytes(10, 10),
      decode: decodeHook({
        picture: () => {
          const image = bitmap(10, 10);
          created.push(image);
          return { bitmap: image, width: 10, height: 10 };
        },
      }),
    });
    const ten = sized(10, 10);
    try {
      const first = await cache.ensure([descriptor({ assetId: 'a' })], ten, { sessionKey: 's' });
      const handedOut = first.handles.get('pic-1');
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
      decode: decodeHook({ picture: () => decoded(20, 20) }),
    });
    const ten = sized(10, 10);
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
      await cache.ensure([descriptor({ orientation: 6 })], resolver, { sessionKey: 's' });
      const probeCalls = decode.mock.calls.filter(([, , options]) => options?.rect === undefined).length;
      await cache.ensure([descriptor({ assetId: 'second', orientation: 6 })], resolver, { sessionKey: 's' });
      expect(decode.mock.calls.filter(([, , options]) => options?.rect === undefined).length).toBe(probeCalls);
      cache.dispose();
      cache.dispose(); // idempotent
    } finally {
      cache.dispose();
    }
  });

  it('refuses to decode without a browser bitmap constructor', async () => {
    await expect(decodeImageBitmap(new Uint8Array([1]), 'image/png', {})).rejects.toThrow(/decode unavailable/);
  });

  it('keeps two crops of one asset apart', async () => {
    const decode = decodeHook();
    const cache = createCanonicalImageCache({ decode });
    const square = { width: 400, height: 400 };
    const shared = sized(square.width, square.height);
    const frame = { x: 0, y: 0, width: 400, height: 400 };
    try {
      const result = await cache.ensure([
        descriptor({ id: 'left-10', assetId: 'same', frame, crop: { left: 0.1, top: 0, right: 0, bottom: 0 } }),
        descriptor({ id: 'left-20', assetId: 'same', frame, crop: { left: 0.2, top: 0, right: 0, bottom: 0 } }),
      ], shared, { sessionKey: 's' });
      expect(result.status).toBe('ready');
      const rects = decode.mock.calls.filter(([, , options]) => options?.rect).map(([, , options]) => options.rect);
      expect(rects).toEqual([
        { sx: 40, sy: 0, sw: 360, sh: 400 },
        { sx: 80, sy: 0, sw: 320, sh: 400 },
      ]);
      // One handle per picture, and they are not the same bitmap.
      expect([...result.handles.keys()].sort()).toEqual(['left-10', 'left-20']);
      expect(result.handles.get('left-10')).not.toBe(result.handles.get('left-20'));
      expect(cache.getStats().entries).toBe(2);
    } finally {
      cache.dispose();
    }
  });

  it('decodes same-crop twins once and never retires the live bitmap', async () => {
    const created = [];
    const decode = decodeHook({
      picture: () => {
        const image = bitmap(10, 10);
        created.push(image);
        return { bitmap: image, width: 10, height: 10 };
      },
    });
    const cache = createCanonicalImageCache({ decode });
    const ten = sized(10, 10);
    const frame = { x: 0, y: 0, width: 10, height: 10 };
    try {
      const result = await cache.ensure([
        descriptor({ id: 'twin-a', assetId: 'same', frame }),
        descriptor({ id: 'twin-b', assetId: 'same', frame }),
      ], ten, { sessionKey: 's' });
      expect(result.status).toBe('ready');
      expect(created).toHaveLength(1);
      expect(result.handles.get('twin-a')).toBe(result.handles.get('twin-b'));
      // A later ensure must not close the bitmap that is still the live entry, and must reuse it.
      const later = await cache.ensure([descriptor({ id: 'twin-a', assetId: 'same', frame })], ten, { sessionKey: 's' });
      expect(created[0].close).not.toHaveBeenCalled();
      expect(later.handles.get('twin-a')).toBe(created[0]);
      expect(created).toHaveLength(1);
    } finally {
      cache.dispose();
    }
  });

  it('cannot be undone by a decode that resolves after dispose', async () => {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const created = [];
    const decode = decodeHook({
      picture: async () => {
        await gate;
        const image = bitmap(10, 10);
        created.push(image);
        return { bitmap: image, width: 10, height: 10 };
      },
    });
    const cache = createCanonicalImageCache({ decode });
    const ten = sized(10, 10);
    try {
      const pending = cache.ensure([descriptor({ frame: { x: 0, y: 0, width: 10, height: 10 } })], ten, { sessionKey: 's' });
      await new Promise(resolve => setTimeout(resolve, 0)); // let the decode start
      cache.dispose();
      release();
      const result = await pending;
      expect(result.status).not.toBe('ready');
      expect(cache.getStats().entries).toBe(0);
      expect(created).toHaveLength(1);
      expect(created[0].close).toHaveBeenCalled();
    } finally {
      cache.dispose();
    }
  });

  it('does not reuse one crop for another across separate ensures', async () => {
    const decode = decodeHook();
    const cache = createCanonicalImageCache({ decode });
    const square = { width: 400, height: 400 };
    const shared = sized(square.width, square.height);
    const frame = { x: 0, y: 0, width: 400, height: 400 };
    try {
      const first = await cache.ensure([descriptor({ id: 'left-10', assetId: 'same', frame, crop: { left: 0.1, top: 0, right: 0, bottom: 0 } })], shared, { sessionKey: 's' });
      const second = await cache.ensure([descriptor({ id: 'left-20', assetId: 'same', frame, crop: { left: 0.2, top: 0, right: 0, bottom: 0 } })], shared, { sessionKey: 's' });
      const rects = decode.mock.calls.filter(([, , options]) => options?.rect).map(([, , options]) => options.rect);
      expect(rects).toEqual([
        { sx: 40, sy: 0, sw: 360, sh: 400 },
        { sx: 80, sy: 0, sw: 320, sh: 400 },
      ]);
      expect(second.handles.get('left-20')).not.toBe(first.handles.get('left-10'));
    } finally {
      cache.dispose();
    }
  });

  it('keeps the live bitmap when two ensures share one in-flight decode', async () => {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const created = [];
    const decode = decodeHook({
      picture: async () => {
        await gate;
        const image = bitmap(10, 10);
        created.push(image);
        return { bitmap: image, width: 10, height: 10 };
      },
    });
    const cache = createCanonicalImageCache({ decode });
    const ten = sized(10, 10);
    const frame = { x: 0, y: 0, width: 10, height: 10 };
    try {
      const first = cache.ensure([descriptor({ id: 'one', assetId: 'same', frame })], ten, { sessionKey: 's' });
      const second = cache.ensure([descriptor({ id: 'two', assetId: 'same', frame })], ten, { sessionKey: 's' });
      await new Promise(resolve => setTimeout(resolve, 0)); // both awaits are parked on the same decode
      release();
      const [a, b] = await Promise.all([first, second]);
      expect(a.handles.get('one')).toBe(b.handles.get('two'));
      expect(created).toHaveLength(1);
      const later = await cache.ensure([descriptor({ id: 'one', assetId: 'same', frame })], ten, { sessionKey: 's' }); // flushes anything retired
      expect(created[0].close).not.toHaveBeenCalled();
      expect(later.handles.get('one')).toBe(created[0]);
      expect(created).toHaveLength(1);
    } finally {
      cache.dispose();
    }
  });

  it('retires a superseded smaller decode of the same region', async () => {
    const created = [];
    const cache = createCanonicalImageCache({
      decode: decodeHook({
        picture: options => {
          const image = bitmap(options.target.width, options.target.height);
          created.push(image);
          return { bitmap: image, width: options.target.width, height: options.target.height };
        },
      }),
    });
    const ten = sized(10, 10);
    try {
      await cache.ensure([descriptor({ frame: { x: 0, y: 0, width: 1, height: 1 } })], ten, { sessionKey: 's' }); // 8x8
      expect(cache.getStats().entries).toBe(1);
      const larger = await cache.ensure([descriptor({ frame: { x: 0, y: 0, width: 2, height: 2 } })], ten, { sessionKey: 's' }); // 10x10
      expect(larger.handles.get('pic-1').width).toBe(10);
      // The 8x8 entry is superseded: retired now, closed on the next ensure, not left to LRU.
      expect(created[0].close).not.toHaveBeenCalled();
      expect(cache.getStats().entries).toBe(1);
      await cache.ensure([], ten, { sessionKey: 's' });
      expect(created[0].close).toHaveBeenCalledTimes(1);
    } finally {
      cache.dispose();
    }
  });

  it('decodes a same-key pair once under a serial pool and retires nothing', async () => {
    // The pool works through one job per decode key, so a serial pool cannot decode the key twice and
    // there is no losing bitmap to retire — the live entry is the only one.
    const created = [];
    const decode = decodeHook({
      picture: () => {
        const image = bitmap(10, 10);
        created.push(image);
        return { bitmap: image, width: 10, height: 10 };
      },
    });
    const cache = createCanonicalImageCache({ decode, concurrency: 1 });
    const ten = sized(10, 10);
    const frame = { x: 0, y: 0, width: 10, height: 10 };
    try {
      const result = await cache.ensure([
        descriptor({ id: 'twin-a', assetId: 'same', frame }),
        descriptor({ id: 'twin-b', assetId: 'same', frame }),
      ], ten, { sessionKey: 's' });
      expect(created).toHaveLength(1);
      expect(result.handles.get('twin-a')).toBe(created[0]);
      expect(result.handles.get('twin-b')).toBe(created[0]);
      await cache.ensure([], ten, { sessionKey: 's' });
      expect(created[0].close).not.toHaveBeenCalled();
      expect(cache.getStats().entries).toBe(1);
    } finally {
      cache.dispose();
    }
  });

  it('never retires a smaller decode this ensure still returns', async () => {
    const created = [];
    const decode = decodeHook({
      picture: options => {
        const image = bitmap(options.target.width, options.target.height);
        created.push({ image, width: options.target.width, height: options.target.height });
        return { bitmap: image, width: options.target.width, height: options.target.height };
      },
    });
    const cache = createCanonicalImageCache({ decode });
    const ten = sized(10, 10);
    try {
      // Same asset and crop, two frame sizes on one slide: the small decode is handed out by this
      // same ensure, so the larger one must not retire it.
      const result = await cache.ensure([
        descriptor({ id: 'small', assetId: 'same', frame: { x: 0, y: 0, width: 1, height: 1 } }),
        descriptor({ id: 'large', assetId: 'same', frame: { x: 0, y: 0, width: 2, height: 2 } }),
      ], ten, { sessionKey: 's' });
      expect(result.status).toBe('ready');
      expect(created.map(item => item.width)).toEqual([8, 10]);
      expect(result.handles.get('small')).toBe(created[0].image);
      expect(result.handles.get('large')).toBe(created[1].image);
      expect(created[0].image.close).not.toHaveBeenCalled();
      expect(cache.getStats().entries).toBe(2);
    } finally {
      cache.dispose();
    }
  });

  it('stops before decoding when a disposal lands during the orientation probe', async () => {
    // The size is already known and the bitmap was evicted, so this ensure resolves nothing before the
    // probe: the only work left is the probe, and a disposal during it must end the ensure there.
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const created = [];
    const decode = async (bytes, contentType, options) => {
      if (options?.rect === undefined) { await gate; return decoded(2, 1); } // the probe is held
      const image = bitmap(10, 10);
      created.push(image);
      return { bitmap: image, width: 10, height: 10 };
    };
    const cache = createCanonicalImageCache({ decode, limitBytes: decodedImageBytes(10, 10) });
    const frame = { x: 0, y: 0, width: 10, height: 10 };
    try {
      await cache.ensure([descriptor({ assetId: 'a', frame })], sized(10, 10), { sessionKey: 's' });
      await cache.ensure([descriptor({ assetId: 'b', frame })], sized(10, 10), { sessionKey: 's' }); // evicts a
      const resolve = vi.fn(sized(10, 10));
      const decodesBefore = created.length;
      const pending = cache.ensure([descriptor({ assetId: 'a', orientation: 6, frame })], resolve, { sessionKey: 's' });
      await new Promise(resolve => setTimeout(resolve, 0)); // the probe is in flight
      cache.dispose();
      release();
      const result = await pending;
      expect(result.status).toBe('refused');
      // The disposal is the only diagnostic and the resolver is never asked for the bytes.
      expect(result.diagnostics).toEqual([{ code: 'image-cache-disposed' }]);
      expect(created).toHaveLength(decodesBefore); // no picture decode was started
      expect(resolve).toHaveBeenCalledTimes(0);
    } finally {
      cache.dispose();
    }
  });

  it('resolves nothing for a picture it already holds', async () => {
    // The size memo and the reuse check are what let a repaint skip the source session entirely.
    const cache = createCanonicalImageCache({ decode: decodeHook() });
    const resolve = vi.fn(sized(10, 10));
    const frame = { x: 0, y: 0, width: 10, height: 10 };
    try {
      const first = await cache.ensure([descriptor({ frame })], resolve, { sessionKey: 's' });
      expect(first.status).toBe('ready');
      expect(resolve).toHaveBeenCalledTimes(1);
      resolve.mockClear();
      const again = await cache.ensure([descriptor({ frame })], resolve, { sessionKey: 's' });
      expect(again.status).toBe('ready');
      expect(again.handles.get('pic-1')).toBe(first.handles.get('pic-1'));
      expect(resolve).toHaveBeenCalledTimes(0);
    } finally {
      cache.dispose();
    }
  });

  it('resolves an evicted picture once, and fetches no bytes for a slide the cap refuses', async () => {
    // The size outlives the bitmap, so a re-decode resolves once; and the cap is decided from the
    // planned sizes, so a refused slide never asks the resolver for bytes.
    const cache = createCanonicalImageCache({ limitBytes: decodedImageBytes(10, 10), decode: decodeHook() });
    const frame = { x: 0, y: 0, width: 10, height: 10 };
    try {
      await cache.ensure([descriptor({ assetId: 'a', frame })], sized(10, 10), { sessionKey: 's' });
      await cache.ensure([descriptor({ assetId: 'b', frame })], sized(10, 10), { sessionKey: 's' }); // evicts a
      const resolve = vi.fn(sized(10, 10));
      const again = await cache.ensure([descriptor({ assetId: 'a', frame })], resolve, { sessionKey: 's' });
      expect(again.status).toBe('ready');
      expect(resolve).toHaveBeenCalledTimes(1); // the bytes only: the size was remembered
      resolve.mockClear();
      const refused = await cache.ensure([
        descriptor({ id: 'a-again', assetId: 'a', frame }),
        descriptor({ id: 'fresh', assetId: 'fresh', frame }),
      ], resolve, { sessionKey: 's' });
      expect(refused.status).toBe('refused');
      // Only the picture that had to decode is reported; the cached one is served and protected.
      expect(refused.diagnostics).toEqual([{ code: 'image-memory-cap', objectId: 'fresh' }]);
      expect(resolve).toHaveBeenCalledTimes(1); // the unknown size only, never the bytes
    } finally {
      cache.dispose();
    }
  });

  it('closes the orientation probe bitmap', async () => {
    const probe = bitmap(2, 1);
    const decode = vi.fn(async (bytes, contentType, options) => (
      options?.rect === undefined ? { bitmap: probe, width: 2, height: 1 } : decoded(10, 10)
    ));
    const cache = createCanonicalImageCache({ decode });
    try {
      await cache.ensure([descriptor({ orientation: 6 })], sized(10, 10), { sessionKey: 's' });
      expect(probe.close).toHaveBeenCalledTimes(1);
    } finally {
      cache.dispose();
    }
  });

  it('refuses when a disposal lands while the decode bytes are being resolved', async () => {
    // The size is known and the bitmap was evicted, so the only resolver call is the one that fetches
    // the bytes; a disposal during it must refuse rather than start a decode.
    const decode = decodeHook();
    const cache = createCanonicalImageCache({ decode, limitBytes: decodedImageBytes(10, 10) });
    const frame = { x: 0, y: 0, width: 10, height: 10 };
    try {
      await cache.ensure([descriptor({ assetId: 'a', frame })], sized(10, 10), { sessionKey: 's' });
      await cache.ensure([descriptor({ assetId: 'b', frame })], sized(10, 10), { sessionKey: 's' }); // evicts a
      const decodesBefore = decode.mock.calls.length;
      const disposing = async () => {
        cache.dispose();
        return { bytes: new Uint8Array([1, 2]), contentType: 'image/png', width: 10, height: 10 };
      };
      const result = await cache.ensure([descriptor({ assetId: 'a', frame })], disposing, { sessionKey: 's' });
      expect(result.status).toBe('refused');
      expect(result.diagnostics).toEqual([{ code: 'image-cache-disposed' }]);
      expect(decode.mock.calls.length).toBe(decodesBefore); // no decode was started
    } finally {
      cache.dispose();
    }
  });

  it('keeps the most recently used entry when the cap forces an eviction', async () => {
    // a, b, then a again: a is now the most recently used, so the next entry evicts b.
    const created = [];
    const cache = createCanonicalImageCache({
      limitBytes: 2 * decodedImageBytes(10, 10),
      decode: decodeHook({
        picture: () => {
          const image = bitmap(10, 10);
          created.push(image);
          return { bitmap: image, width: 10, height: 10 };
        },
      }),
    });
    const frame = { x: 0, y: 0, width: 10, height: 10 };
    const ten = sized(10, 10);
    try {
      await cache.ensure([descriptor({ assetId: 'a', frame })], ten, { sessionKey: 's' });
      await cache.ensure([descriptor({ assetId: 'b', frame })], ten, { sessionKey: 's' });
      await cache.ensure([descriptor({ assetId: 'a', frame })], ten, { sessionKey: 's' }); // promotes a
      await cache.ensure([descriptor({ assetId: 'c', frame })], ten, { sessionKey: 's' }); // evicts b
      expect(created[1].close).not.toHaveBeenCalled(); // retired, not closed mid-paint
      await cache.ensure([], ten, { sessionKey: 's' }); // flush
      expect(created[1].close).toHaveBeenCalledTimes(1);
      expect(created[0].close).not.toHaveBeenCalled();
      expect(cache.getStats().entries).toBe(2);
      const again = await cache.ensure([descriptor({ assetId: 'a', frame })], ten, { sessionKey: 's' });
      expect(again.handles.get('pic-1')).toBe(created[0]); // a was not re-decoded
      expect(created).toHaveLength(3);
    } finally {
      cache.dispose();
    }
  });

  it('does not promote render-only image probes in the LRU', async () => {
    const cache = createCanonicalImageCache({ limitBytes: 2 * decodedImageBytes(10, 10), decode: decodeHook() });
    const frame = { x: 0, y: 0, width: 10, height: 10 };
    const ten = sized(10, 10);
    try {
      await cache.ensure([descriptor({ assetId: 'a', frame })], ten, { sessionKey: 's' });
      await cache.ensure([descriptor({ assetId: 'b', frame })], ten, { sessionKey: 's' });
      const renderProbe = cache.peek([descriptor({ assetId: 'a', frame })], { sessionKey: 's', touch: false });
      expect(renderProbe?.status).toBe('ready');
      await cache.ensure([descriptor({ assetId: 'c', frame })], ten, { sessionKey: 's' });
      expect(cache.peek([descriptor({ assetId: 'a', frame })], { sessionKey: 's', touch: false })).toBeNull();
      expect(cache.peek([descriptor({ assetId: 'b', frame })], { sessionKey: 's', touch: false })?.status).toBe('ready');
    } finally {
      cache.dispose();
    }
  });

  it('promotes effect image peeks in the LRU by default', async () => {
    const cache = createCanonicalImageCache({ limitBytes: 2 * decodedImageBytes(10, 10), decode: decodeHook() });
    const frame = { x: 0, y: 0, width: 10, height: 10 };
    const ten = sized(10, 10);
    try {
      await cache.ensure([descriptor({ assetId: 'a', frame })], ten, { sessionKey: 's' });
      await cache.ensure([descriptor({ assetId: 'b', frame })], ten, { sessionKey: 's' });
      expect(cache.peek([descriptor({ assetId: 'a', frame })], { sessionKey: 's' })?.status).toBe('ready');
      await cache.ensure([descriptor({ assetId: 'c', frame })], ten, { sessionKey: 's' });
      expect(cache.peek([descriptor({ assetId: 'a', frame })], { sessionKey: 's', touch: false })?.status).toBe('ready');
      expect(cache.peek([descriptor({ assetId: 'b', frame })], { sessionKey: 's', touch: false })).toBeNull();
    } finally {
      cache.dispose();
    }
  });

  it('decodes a repeated picture once even when the pool spans it across workers', async () => {
    // One decode key, more pictures than workers: a worker that finishes the key must not let the next
    // one decode it again.
    const created = [];
    const decode = decodeHook({
      picture: () => {
        const image = bitmap(10, 10);
        created.push(image);
        return { bitmap: image, width: 10, height: 10 };
      },
    });
    const cache = createCanonicalImageCache({ decode, concurrency: 4 });
    const frame = { x: 0, y: 0, width: 10, height: 10 };
    const ten = sized(10, 10);
    try {
      const nine = Array.from({ length: 9 }, (_, index) => descriptor({ id: `same-${index}`, assetId: 'same', frame }));
      const result = await cache.ensure(nine, ten, { sessionKey: 's' });
      expect(result.status).toBe('ready');
      expect(created).toHaveLength(1);
      expect(new Set(nine.map(item => result.handles.get(item.id))).size).toBe(1);
      expect(new Set(nine.map(item => result.handles.get(item.id))).values().next().value).toBe(created[0]);
      // Nothing was retired: the one bitmap is the live entry and stays open.
      await cache.ensure([], ten, { sessionKey: 's' });
      expect(created[0].close).not.toHaveBeenCalled();
      expect(cache.getStats().entries).toBe(1);
    } finally {
      cache.dispose();
    }
  });

  it('decodes two keys interleaved across workers once each', async () => {
    const created = [];
    const decode = decodeHook({
      picture: () => {
        const image = bitmap(10, 10);
        created.push(image);
        return { bitmap: image, width: 10, height: 10 };
      },
    });
    const cache = createCanonicalImageCache({ decode, concurrency: 4 });
    const frame = { x: 0, y: 0, width: 10, height: 10 };
    const ten = sized(10, 10);
    try {
      const mixed = [
        ...Array.from({ length: 5 }, (_, index) => descriptor({ id: `a-${index}`, assetId: 'a', frame })),
        ...Array.from({ length: 5 }, (_, index) => descriptor({ id: `b-${index}`, assetId: 'b', frame })),
      ];
      const result = await cache.ensure(mixed, ten, { sessionKey: 's' });
      expect(result.status).toBe('ready');
      expect(created).toHaveLength(2);
      const a = result.handles.get('a-0');
      const b = result.handles.get('b-0');
      expect(a).not.toBe(b);
      for (let index = 0; index < 5; index += 1) {
        expect(result.handles.get(`a-${index}`)).toBe(a);
        expect(result.handles.get(`b-${index}`)).toBe(b);
      }
    } finally {
      cache.dispose();
    }
  });

  it('retires the losing bitmap when a concurrent ensure decodes the same key again', async () => {
    // A holds the decode; B (size known, entry missing) parks on its bytes resolve. A settles, clears
    // the in-flight map and stores the key; B then decodes the key again. Only the store loop's guard
    // closes B's bitmap — without it that bitmap leaks.
    const created = [];
    let releaseDecode;
    const decodeGate = new Promise(resolve => { releaseDecode = resolve; });
    let releaseBytes;
    const bytesGate = new Promise(resolve => { releaseBytes = resolve; });
    let armAt = -1;
    const decode = decodeHook({
      picture: async () => {
        if (created.length === armAt) await decodeGate;
        const image = bitmap(10, 10);
        created.push(image);
        return { bitmap: image, width: 10, height: 10 };
      },
    });
    const cache = createCanonicalImageCache({ decode, limitBytes: decodedImageBytes(10, 10) });
    const frame = { x: 0, y: 0, width: 10, height: 10 };
    const ten = sized(10, 10);
    try {
      // Prime the size of x, then evict it so both ensures below must decode.
      await cache.ensure([descriptor({ assetId: 'x', frame })], ten, { sessionKey: 's' });
      await cache.ensure([descriptor({ assetId: 'y', frame })], ten, { sessionKey: 's' });
      armAt = created.length;
      const first = cache.ensure([descriptor({ id: 'a', assetId: 'x', frame })], ten, { sessionKey: 's' });
      await new Promise(resolve => setTimeout(resolve, 0)); // A is parked on its decode
      const second = cache.ensure(
        [descriptor({ id: 'b', assetId: 'x', frame })],
        async () => {
          await bytesGate;
          return { bytes: new Uint8Array([1, 2]), contentType: 'image/png', width: 10, height: 10 };
        },
        { sessionKey: 's' },
      );
      await new Promise(resolve => setTimeout(resolve, 0)); // B is parked on its bytes
      releaseDecode();
      const resultA = await first;
      releaseBytes();
      const resultB = await second;

      expect(created).toHaveLength(armAt + 2); // A decoded, then B decoded the same key again
      const [aBitmap, bBitmap] = created.slice(armAt);
      expect(resultA.handles.get('a')).toBe(aBitmap);
      // B is served the live entry, and its own decode is retired rather than dropped.
      expect(resultB.handles.get('b')).toBe(aBitmap);
      expect(bBitmap.close).not.toHaveBeenCalled();
      await cache.ensure([], ten, { sessionKey: 's' }); // flush
      expect(bBitmap.close).toHaveBeenCalledTimes(1);
      expect(aBitmap.close).not.toHaveBeenCalled();
      expect(cache.getStats().entries).toBe(1); // x; y was evicted by it
    } finally {
      cache.dispose();
    }
  });

  it('keeps a bitmap another in-flight ensure is about to hand out', async () => {
    // Two-bitmap cap. A is cached; ensure(A + B) reuses A and parks on B's decode, so A's handle is
    // already promised. A later ensure(C + D) must not evict A — it cannot fit and refuses instead.
    const created = [];
    let releaseB;
    const bGate = new Promise(resolve => { releaseB = resolve; });
    let gateArmed = false;
    const decode = decodeHook({
      picture: async options => {
        const image = bitmap(options.target.width, options.target.height);
        created.push(image);
        if (gateArmed && created.length === 2) await bGate;
        return { bitmap: image, width: options.target.width, height: options.target.height };
      },
    });
    const cache = createCanonicalImageCache({ decode, limitBytes: 2 * decodedImageBytes(10, 10) });
    const frame = { x: 0, y: 0, width: 10, height: 10 };
    const ten = sized(10, 10);
    const of = id => descriptor({ id, assetId: id, frame });
    try {
      await cache.ensure([of('a')], ten, { sessionKey: 's' });
      const aBitmap = created[0];
      gateArmed = true;
      const pending = cache.ensure([of('a'), of('b')], ten, { sessionKey: 's' });
      await new Promise(resolve => setTimeout(resolve, 0)); // parked on b's decode, a already promised
      const overlapping = await cache.ensure([of('c'), of('d')], ten, { sessionKey: 's' });
      // a is promised to the in-flight ensure, so the two new pictures cannot fit.
      expect(overlapping.status).toBe('refused');
      expect(overlapping.diagnostics).toEqual([
        { code: 'image-memory-cap', objectId: 'c' },
        { code: 'image-memory-cap', objectId: 'd' },
      ]);
      await cache.ensure([], ten, { sessionKey: 's' }); // a flush must find nothing of a's to close
      expect(aBitmap.close).not.toHaveBeenCalled();
      releaseB();
      const result = await pending;
      expect(result.status).toBe('ready');
      expect(result.handles.get('a')).toBe(aBitmap);
      expect(aBitmap.close).not.toHaveBeenCalled();
      expect(result.handles.get('b').close).not.toHaveBeenCalled();
    } finally {
      cache.dispose();
    }
  });

  // Rollback scope: a refused call removes only the keys it inserted and that nobody else relies on.
  // The harness makes a chosen decode return more than it planned (the only way to reach the post-store
  // cap check with entries already in the map) and parks chosen decodes so two ensures can overlap.
  const rollbackHarness = () => {
    const created = [];
    const parked = new Map(); // decode index -> release
    const bigAt = new Set();
    const parkAt = new Set();
    let seq = 0;
    const decode = decodeHook({
      picture: async options => {
        // A monotonic index, not created.length: a parked decode has not pushed its bitmap yet, so the
        // two would collide and a release would wake the wrong one.
        const index = seq++;
        if (parkAt.has(index)) await new Promise(resolve => parked.set(index, resolve));
        const [width, height] = bigAt.has(index) ? [20, 20] : [options.target.width, options.target.height];
        const image = bitmap(width, height);
        created.push(image);
        return { bitmap: image, width, height };
      },
    });
    return {
      created, decode,
      bigAt: index => { bigAt.add(index); },
      parkAt: index => { parkAt.add(index); },
      release: index => { parked.get(index)?.(); parked.delete(index); },
    };
  };

  it('keeps a key another ensure reused when this call rolls back', async () => {
    // The bot's repro. X decodes k (large) and parks on its second picture, so it fails the cap after
    // storing k. Y reuses k while X is parked and is still in flight when X rolls back: removing k
    // would leave Y handing out a retired bitmap once a flush closes the queue.
    const harness = rollbackHarness();
    const cache = createCanonicalImageCache({ decode: harness.decode, limitBytes: 2 * decodedImageBytes(10, 10), concurrency: 1 });
    const frame = { x: 0, y: 0, width: 10, height: 10 };
    const ten = sized(10, 10);
    const of = (id, assetId) => descriptor({ id, assetId, frame });
    try {
      harness.bigAt(1); // X's second picture decodes large, so the overflow is its own to remove
      harness.parkAt(1); // ... and parks first, so Y can reuse k while X waits
      const x = cache.ensure([of('xk', 'k'), of('xz', 'z')], ten, { sessionKey: 's' });
      await new Promise(resolve => setTimeout(resolve, 0)); // k stored, X parked on z
      harness.parkAt(2); // Y's second picture parks
      const y = cache.ensure([of('yk', 'k'), of('ym', 'm')], ten, { sessionKey: 's' }); // reuses k
      await new Promise(resolve => setTimeout(resolve, 0));
      harness.release(1); // z decodes; X rolls back while Y is still parked
      const xResult = await x;
      expect(xResult.status).toBe('refused');
      expect(xResult.diagnostics).toEqual([
        { code: 'image-memory-cap', objectId: 'xk' },
        { code: 'image-memory-cap', objectId: 'xz' },
      ]);
      // The kept entry stays in the byte accounting, and the refused call leaves nothing over the cap.
      expect(cache.getStats().bytes).toBeLessThanOrEqual(2 * decodedImageBytes(10, 10));
      await cache.ensure([], ten, { sessionKey: 's' }); // flush: k must not be in the queue
      harness.release(2);
      const yResult = await y;
      expect(yResult.status).toBe('ready');
      const kBitmap = yResult.handles.get('yk');
      expect(kBitmap.close).not.toHaveBeenCalled();
      const again = await cache.ensure([of('yk', 'k')], ten, { sessionKey: 's' });
      expect(again.handles.get('yk')).toBe(kBitmap);
    } finally {
      cache.dispose();
    }
  });

  it('keeps a key another ensure joined the decode for when this call rolls back', async () => {
    // Same shape, but Y joins k's decode instead of reusing its entry: both calls hold one bitmap, and
    // the rollback must not retire it out from under the ensure that is about to store it.
    const harness = rollbackHarness();
    const cache = createCanonicalImageCache({ decode: harness.decode, limitBytes: 2 * decodedImageBytes(10, 10), concurrency: 1 });
    const frame = { x: 0, y: 0, width: 10, height: 10 };
    const ten = sized(10, 10);
    const of = (id, assetId) => descriptor({ id, assetId, frame });
    try {
      harness.parkAt(0); // k's decode parks, so Y can join it
      harness.bigAt(1); // X's second picture decodes large
      harness.parkAt(2); // Y's second picture parks, so Y's pin outlives X's rollback
      const x = cache.ensure([of('xk', 'k'), of('xz', 'z')], ten, { sessionKey: 's' });
      await new Promise(resolve => setTimeout(resolve, 0));
      const y = cache.ensure([of('yk', 'k'), of('ym', 'm')], ten, { sessionKey: 's' }); // joins k's decode
      await new Promise(resolve => setTimeout(resolve, 0));
      harness.release(0); // k resolves for both, then z decodes large
      const xResult = await x;
      expect(xResult.status).toBe('refused');
      expect(cache.getStats().bytes).toBeLessThanOrEqual(2 * decodedImageBytes(10, 10));
      await cache.ensure([], ten, { sessionKey: 's' }); // flush
      harness.release(2);
      const yResult = await y;
      expect(yResult.status).toBe('ready');
      const kBitmap = yResult.handles.get('yk');
      expect(kBitmap.close).not.toHaveBeenCalled();
      const again = await cache.ensure([of('yk', 'k')], ten, { sessionKey: 's' });
      expect(again.handles.get('yk')).toBe(kBitmap);
    } finally {
      cache.dispose();
    }
  });

  it('keeps sessions and assets that differ only in a separator apart', async () => {
    const decode = decodeHook();
    const cache = createCanonicalImageCache({ decode });
    const ten = sized(10, 10);
    try {
      await cache.ensure([descriptor({ id: 'first', assetId: 'y|z', frame: { x: 0, y: 0, width: 10, height: 10 } })], ten, { sessionKey: 'x' });
      const second = await cache.ensure([descriptor({ id: 'second', assetId: 'z', frame: { x: 0, y: 0, width: 10, height: 10 } })], ten, { sessionKey: 'x|y' });
      expect(second.status).toBe('ready');
      expect(cache.getStats().entries).toBe(2);
      // Each session keeps its own entry: re-serving each returns a different bitmap.
      const again = await cache.ensure([descriptor({ id: 'first', assetId: 'y|z', frame: { x: 0, y: 0, width: 10, height: 10 } })], ten, { sessionKey: 'x' });
      const other = await cache.ensure([descriptor({ id: 'second', assetId: 'z', frame: { x: 0, y: 0, width: 10, height: 10 } })], ten, { sessionKey: 'x|y' });
      expect(again.handles.get('first')).toBeTruthy();
      expect(other.handles.get('second')).toBeTruthy();
      expect(again.handles.get('first')).not.toBe(other.handles.get('second'));
    } finally {
      cache.dispose();
    }
  });

  it('reuses a larger decode for a smaller target of the same region', async () => {
    const decode = decodeHook();
    const cache = createCanonicalImageCache({ decode });
    const ten = sized(10, 10);
    try {
      await cache.ensure([descriptor({ frame: { x: 0, y: 0, width: 2, height: 2 } })], ten, { sessionKey: 's' }); // target 10x10 (source cap)
      const decodes = decode.mock.calls.length;
      const smaller = await cache.ensure([descriptor({ frame: { x: 0, y: 0, width: 1, height: 1 } })], ten, { sessionKey: 's' }); // target 8x8
      expect(smaller.status).toBe('ready');
      expect(decode.mock.calls.length).toBe(decodes); // the 10x10 decode serves the 8x8 need
      expect(smaller.handles.get('pic-1').width).toBe(10);
    } finally {
      cache.dispose();
    }
  });

  it('stops after a disposal that lands during the resolver', async () => {
    const decode = decodeHook();
    const cache = createCanonicalImageCache({ decode });
    try {
      const slowResolver = async () => {
        cache.dispose();
        return { bytes: new Uint8Array([1, 2]), contentType: 'image/png', width: 10, height: 10 };
      };
      const result = await cache.ensure([descriptor()], slowResolver, { sessionKey: 's' });
      expect(result.status).toBe('refused');
      expect(result.diagnostics).toEqual([{ code: 'image-cache-disposed' }]);
      expect(result.handles.size).toBe(0);
      expect(cache.getStats().entries).toBe(0);
      // The early check is the point: no picture decode is started for a disposed cache.
      expect(decode.mock.calls.filter(([, , options]) => options?.rect)).toHaveLength(0);
    } finally {
      cache.dispose();
    }
  });

  it('falls back to the bytes when the resolver knows only one dimension, and keys a nameless picture by asset', async () => {
    const decode = decodeHook();
    const cache = createCanonicalImageCache({ decode });
    try {
      // Only a width: the cache reads both from the header rather than trusting half a size.
      const halfKnown = async () => ({ bytes: pngHeader(160, 90), contentType: 'image/png', width: 160 });
      const sized = await cache.ensure([descriptor({ id: undefined })], halfKnown, { sessionKey: 's' });
      expect(sized.status).toBe('ready');
      expect(decode.mock.calls.at(-1)[2].rect).toEqual({ sx: 0, sy: 0, sw: 160, sh: 90 });
      // A picture with no id still gets a handle, keyed by its asset.
      expect(sized.handles.get('asset:1')).toBeTruthy();
    } finally {
      cache.dispose();
    }
  });

  it('drops entries whose decode exceeded the planned size and reports the cap', async () => {
    // A decode that returns a bitmap larger than its target overruns the cap after the fact; the
    // entries it inserted are removed again and the slide is refused.
    const created = [];
    const cache = createCanonicalImageCache({
      limitBytes: 3 * decodedImageBytes(10, 10),
      decode: decodeHook({
        picture: () => {
          const image = bitmap(20, 20);
          created.push(image);
          return { bitmap: image, width: 20, height: 20 };
        },
      }),
    });
    const ten = sized(10, 10);
    try {
      const result = await cache.ensure([
        descriptor({ id: 'over', frame: { x: 0, y: 0, width: 10, height: 10 } }),
        descriptor({ id: 'also', assetId: 'asset:2', frame: { x: 0, y: 0, width: 10, height: 10 } }),
      ], ten, { sessionKey: 's' });
      expect(result.status).toBe('refused');
      expect(cache.getStats().entries).toBe(0);
      // Both over-size decodes are retired now and closed on the next ensure.
      await cache.ensure([], ten, { sessionKey: 's' });
      expect(created).toHaveLength(2);
      expect(created[0].close).toHaveBeenCalledTimes(1);
      expect(created[1].close).toHaveBeenCalledTimes(1);
    } finally {
      cache.dispose();
    }
  });

  it('closes an evicted bitmap at the next ensure, not while a paint could hold it', async () => {
    const created = [];
    const cache = createCanonicalImageCache({
      limitBytes: decodedImageBytes(10, 10),
      decode: decodeHook({
        picture: () => {
          const image = bitmap(10, 10);
          created.push(image);
          return { bitmap: image, width: 10, height: 10 };
        },
      }),
    });
    const ten = sized(10, 10);
    try {
      await cache.ensure([descriptor({ assetId: 'a' })], ten, { sessionKey: 's' });
      await cache.ensure([descriptor({ assetId: 'b' })], ten, { sessionKey: 's' }); // retires a
      expect(created[0].close).not.toHaveBeenCalled();
      await cache.ensure([], ten, { sessionKey: 's' });
      expect(created[0].close).toHaveBeenCalledTimes(1);
      expect(cache.getStats().entries).toBe(1);
    } finally {
      cache.dispose();
    }
  });

  it('refuses an EXIF-oriented picture where this engine cannot decode the stored raster', async () => {
    const unsupporting = createCanonicalImageCache({ decode: decodeHook({ probe: [1, 2], picture: () => decoded(10, 10) }) });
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
    const decode = decodeHook({
      picture: async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise(resolve => setTimeout(resolve, 2));
        active -= 1;
        return decoded(10, 10);
      },
    });
    const cache = createCanonicalImageCache({ decode, concurrency: 4 });
    const ten = sized(10, 10);
    try {
      const many = Array.from({ length: 9 }, (_, index) => descriptor({ assetId: `asset-${index}` }));
      const result = await cache.ensure(many, ten, { sessionKey: 's' });
      expect(result.status).toBe('ready');
      expect(peak).toBeGreaterThan(1);
      expect(peak).toBeLessThanOrEqual(4);
    } finally {
      cache.dispose();
    }

    const cache2 = createCanonicalImageCache({ decode: decodeHook({ picture: () => { throw new Error('nope'); } }) });
    try {
      expect((await cache2.ensure([descriptor()], resolver, { sessionKey: 's' })).diagnostics).toEqual([{ code: 'image-decode-failed', objectId: 'pic-1' }]);
      expect((await cache2.ensure([descriptor()], async () => null, { sessionKey: 's' })).diagnostics).toEqual([{ code: 'image-asset-missing', objectId: 'pic-1' }]);
      // A different asset whose bytes carry no header: the size is unknown, not a decode failure.
      const croppedNoSize = await cache2.ensure(
        [descriptor({ assetId: 'headerless', crop: { left: 0.1, top: 0, right: 0.1, bottom: 0 } })],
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

  it('counts a decode shared by two pictures once against the cap', async () => {
    // Two pictures of one asset, same crop, same target: one decode, so it must be counted once.
    // With the cap between one and two decodes, counting per picture would refuse a slide that fits.
    const decode = decodeHook({ picture: () => decoded(10, 10) });
    const cache = createCanonicalImageCache({ decode, limitBytes: decodedImageBytes(10, 10) });
    const ten = sized(10, 10);
    const frame = { x: 0, y: 0, width: 10, height: 10 };
    try {
      const result = await cache.ensure([
        descriptor({ id: 'twin-a', assetId: 'same', frame }),
        descriptor({ id: 'twin-b', assetId: 'same', frame }),
      ], ten, { sessionKey: 's' });
      expect(result.status).toBe('ready');
      expect(result.diagnostics).toEqual([]);
      expect(decode.mock.calls.filter(([, , options]) => options?.rect).length).toBe(1);
      expect(result.handles.get('twin-a')).toBe(result.handles.get('twin-b'));
    } finally {
      cache.dispose();
    }
  });

  it('keeps equal asset ids from different sessions apart and dedupes in-flight decodes', async () => {
    const decode = decodeHook({ picture: () => decoded(10, 10) });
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

// Deterministic pseudo-randomness: a fixed seed list reproduces every schedule exactly, and the seed
// is printed when an invariant fails.
const mulberry32 = seed => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

describe('interleaved ensures (seeded)', () => {
  const SEEDS = Array.from({ length: 50 }, (_, index) => index + 1);

  it.each(SEEDS)('keeps every cross-ensure invariant under seed %i', async seed => {
    const random = mulberry32(seed);
    const pick = list => list[Math.floor(random() * list.length)];
    const chance = fraction => random() < fraction;
    const cap = 2 + Math.floor(random() * 2); // 2-3 bitmaps
    const concurrency = 1 + Math.floor(random() * 4);
    const limitBytes = cap * decodedImageBytes(10, 10);
    const created = [];
    const gates = [];
    // A decode or a resolve may park until the schedule releases it, which is what makes two ensures
    // overlap in a different order per seed.
    const maybeGate = () => (chance(0.5) ? new Promise(resolve => gates.push(resolve)) : null);
    const decode = decodeHook({
      picture: async options => {
        const gate = maybeGate();
        if (gate) await gate;
        // One decode in five comes back larger than it planned, which is what reaches the post-store
        // cap check (and so the rollback) with entries already in the map.
        const overrun = chance(0.2);
        const [width, height] = overrun ? [20, 20] : [options.target.width, options.target.height];
        const image = bitmap(width, height);
        created.push(image);
        return { bitmap: image, width, height };
      },
    });
    const cache = createCanonicalImageCache({ decode, limitBytes, concurrency });
    const isOpen = image => image.close.mock.calls.length === 0;
    const frame = size => ({ x: 0, y: 0, width: size, height: size });
    const descriptorPool = [
      descriptor({ id: 'a1', assetId: 'a', frame: frame(10) }),
      descriptor({ id: 'a2', assetId: 'a', frame: frame(10) }),
      descriptor({ id: 'a3', assetId: 'a', frame: frame(20) }),
      descriptor({ id: 'a4', assetId: 'a', frame: frame(20), crop: { left: 0.1, top: 0, right: 0, bottom: 0 } }),
      descriptor({ id: 'b1', assetId: 'b', frame: frame(10) }),
      descriptor({ id: 'c1', assetId: 'c', frame: frame(10) }),
      // A source big enough that its decode alone fills the cap: an ensure holding one of these can
      // only be admitted by evicting, so the rollback path runs under overlap.
      descriptor({ id: 'big1', assetId: 'big', frame: frame(20) }),
    ];
    const resolver = async assetId => {
      const gate = maybeGate();
      if (gate) await gate;
      const size = assetId === 'big' ? 20 : 10;
      return { bytes: new Uint8Array([1, 2]), contentType: 'image/png', width: size, height: size };
    };
    const promised = []; // handles handed out by a ready ensure, checked before the next ensure
    const inFlight = [];
    let ensureSeq = 0;
    let disposedHere = false;

    const startEnsure = () => {
      // Every handle promised so far must still be open when the next ensure begins. This is checked
      // synchronously, so it is exact: whatever the next ensure does may close them, but only after.
      for (const image of promised) expect(isOpen(image), `seed ${seed}: a promised handle was closed`).toBe(true);
      promised.length = 0;
      const size = 1 + Math.floor(random() * 3);
      const batch = Array.from({ length: size }, () => pick(descriptorPool));
      const order = (ensureSeq += 1);
      const pending = cache.ensure(batch, resolver, { sessionKey: pick(['s1', 's2']) });
      inFlight.push(pending.then(result => {
        // The result is observed a microtask after it was produced, so a newer ensure or a disposal may
        // legitimately have closed its handles by now; only a quiet observation can judge them.
        const quiet = ensureSeq === order && !cache.getStats().disposed;
        // A ready return is inside the cap. A refusal removes what it stored unless another call relies
        // on it, and a kept entry stays in the accounting — which can leave the cache over the cap while
        // that call is still in flight (the designed rollback tests cover the case where it fits). The
        // final flush below asserts the cache returns inside the cap once nothing is pinned.
        if (quiet && result.status === 'ready') expect(cache.getStats().bytes, `seed ${seed}: over the cap after a ready return`).toBeLessThanOrEqual(limitBytes);
        if (result.status === 'ready') {
          for (const image of result.handles.values()) {
            if (quiet) expect(isOpen(image), `seed ${seed}: a ready handle is closed`).toBe(true);
            promised.push(image);
          }
          // A newer ensure may be mid-store (store, then evict) when this observation runs, so the cap
          // is judged only when nothing else is in flight.
          if (quiet) expect(cache.getStats().bytes, `seed ${seed}: over the cap after a ready return`).toBeLessThanOrEqual(limitBytes);
        }
        return result;
      }, error => {
        expect(error.message, `seed ${seed}: unexpected rejection`).toMatch(/DISPOSED/);
        return null;
      }));
    };

    for (let step = 0; step < 40; step += 1) {
      const roll = random();
      if (!disposedHere && roll < 0.55) startEnsure();
      else if (gates.length && roll < 0.85) gates.splice(Math.floor(random() * gates.length), 1)[0]();
      else if (!disposedHere && roll < 0.93) await cache.ensure([], resolver, { sessionKey: 's1' }); // flush
      else if (!disposedHere) {
        cache.dispose();
        disposedHere = true;
        await expect(cache.ensure([], resolver, {})).rejects.toThrow(/DISPOSED/);
      }
    }

    // Drain: release whatever is parked until every ensure has settled. Releasing one gate can start
    // the next decode, which may park again, so this loops instead of draining once.
    let settled = 0;
    for (const pending of inFlight) pending.then(() => { settled += 1; });
    for (let round = 0; round < 200 && settled < inFlight.length; round += 1) {
      while (gates.length) gates.pop()();
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    await Promise.all(inFlight);

    // After a flush every open bitmap is a live entry, and the byte total is exactly theirs. Two
    // passes: the first may still evict down to the cap, and the second closes what it retired.
    for (let pass = 0; pass < 2; pass += 1) await cache.ensure([], resolver, { sessionKey: 's1' }).catch(() => {});
    const stats = cache.getStats();
    const open = created.filter(isOpen);
    expect(open.length, `seed ${seed}: open bitmaps vs entries`).toBe(stats.entries);
    expect(stats.bytes, `seed ${seed}: bytes vs open bitmaps`).toBe(open.reduce((sum, image) => sum + decodedImageBytes(image.width, image.height), 0));
    expect(stats.bytes, `seed ${seed}: bytes vs cap`).toBeLessThanOrEqual(limitBytes);

    // Dispose closes everything, live or queued.
    cache.dispose();
    for (const image of created) expect(isOpen(image), `seed ${seed}: leaked a bitmap past dispose`).toBe(false);
  });
});
