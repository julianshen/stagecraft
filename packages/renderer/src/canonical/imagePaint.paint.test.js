import { describe, expect, it } from 'vitest';
import { createCanonicalImageCache } from '../canvas/imageCache.js';
import { paintCanonicalImage } from './imagePaint.js';

// Three vertical bands across 160x90: blue, yellow, red (left to right).
const paintBands = (context, width, height, bands) => bands.forEach((colour, index) => {
  context.fillStyle = colour;
  context.fillRect(Math.round((width * index) / bands.length), 0, Math.ceil(width / bands.length), height);
});
const encode = (width, height, bands, type = 'image/png', painter = paintBands) => {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d');
  painter(context, width, height, bands);
  const url = canvas.toDataURL(type, 0.95);
  const binary = atob(url.slice(url.indexOf(',') + 1));
  return Uint8Array.from(binary, character => character.charCodeAt(0));
};
const resizeJpeg = (bytes, orientation) => {
  const tiff = [0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0];
  const payload = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const app1 = [0xff, 0xe1, 0, payload.length + 2, ...payload];
  return Uint8Array.from([...bytes.subarray(0, 2), ...app1, ...bytes.subarray(2)]);
};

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

async function surface({ width = 400, height = 240, dpr = 1, background = '#ffffff' } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const context = canvas.getContext('2d');
  context.scale(dpr, dpr);
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  return {
    canvas,
    context,
    at(x, y) {
      context.save();
      context.setTransform(1, 0, 0, 1, 0, 0);
      const [r, g, b, a] = context.getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data;
      context.restore();
      return { r, g, b, a };
    },
  };
}

async function decode(bytes, contentType, source, crop = descriptor().crop, orientation = 1) {
  const cache = createCanonicalImageCache();
  // The cache decodes the crop region; paint then draws the whole bitmap.
  const { status, handles, diagnostics } = await cache.ensure(
    [descriptor({ crop, orientation })],
    async () => ({ bytes: bytes.slice(), contentType, width: source.width, height: source.height }),
    { sessionKey: 'probe' },
  );
  return { cache, status, bitmap: handles.get('asset:1'), diagnostics };
}

// One named tolerance per case class, as the contract asks: PNG band interiors are exact (the bands
// are flat, so even a scaled draw resamples to the same colour away from a band edge), rotation
// resamples, and JPEG is lossy.
const EXACT = { perChannel: 1 };
const ROTATED = { perChannel: 8 };
const JPEG = { perChannel: 40 };
const isNear = (pixel, [red, green, blue], { perChannel }) =>
  Math.abs(pixel.r - red) <= perChannel && Math.abs(pixel.g - green) <= perChannel && Math.abs(pixel.b - blue) <= perChannel;

const BLUE = [31, 79, 216];
const YELLOW = [242, 183, 5];
const RED = [226, 73, 42];

describe.each([1, 2])('canonical image paint at DPR %i', dpr => {
  it('paints an uncropped PNG stretched into the frame', async () => {
    const bytes = encode(160, 90, ['#1f4fd8', '#f2b705', '#e2492a']);
    const { cache, status, bitmap } = await decode(bytes, 'image/png', { width: 160, height: 90 });
    try {
      expect(status).toBe('ready');
      const view = await surface({ dpr });
      expect(paintCanonicalImage(view.context, descriptor(), bitmap)).toBe(true);
      expect(isNear(view.at(40, 90), BLUE, EXACT)).toBe(true);
      expect(isNear(view.at(160, 90), YELLOW, EXACT)).toBe(true);
      expect(isNear(view.at(280, 90), RED, EXACT)).toBe(true);
    } finally { cache.dispose(); }
  });

  it('applies a noncentral crop before fitting the frame', async () => {
    const bytes = encode(160, 90, ['#1f4fd8', '#f2b705', '#e2492a']);
    const { cache, bitmap } = await decode(bytes, 'image/png', { width: 160, height: 90 }, { left: 0.1, top: 0, right: 0.4, bottom: 0 });
    try {
      const view = await surface({ dpr, background: '#00ff00' });
      // Visible source is x 16..96 (blue to 54, yellow to 107): the red band is cropped away, and the
      // decode is the crop region itself, so the bitmap is 80x90 and is stretched over the frame.
      expect(paintCanonicalImage(view.context, descriptor(), bitmap)).toBe(true);
      expect(isNear(view.at(20, 90), BLUE, EXACT)).toBe(true);
      expect(isNear(view.at(300, 90), YELLOW, EXACT)).toBe(true);
      expect(isNear(view.at(300, 90), RED, EXACT)).toBe(false);
    } finally { cache.dispose(); }
  });

  it('mirrors for either flip', async () => {
    const bytes = encode(160, 90, ['#1f4fd8', '#f2b705', '#e2492a']);
    // A horizontal mirror of vertical bands swaps left/right; a vertical mirror of horizontal bands
    // (the second case builds those) swaps top/bottom, so the top reads the bottom band.
    for (const [flag, expectTip] of [['flipH', RED], ['flipV', RED]]) {
      const { cache, bitmap } = await decode(bytes, 'image/png', { width: 160, height: 90 });
      try {
        const view = await surface({ dpr });
        const horizontalBands = flag === 'flipV';
        const pixels = horizontalBands ? encode(160, 90, ['#1f4fd8', '#f2b705', '#e2492a'], 'image/png', (context, width, height, bands) => bands.forEach((colour, index) => { context.fillStyle = colour; context.fillRect(0, Math.round((height * index) / bands.length), width, Math.ceil(height / bands.length)); })) : null;
        const source = pixels ? await decode(pixels, 'image/png', { width: 160, height: 90 }) : { cache, bitmap };
        try {
          const flipped = await surface({ dpr });
          paintCanonicalImage(flipped.context, descriptor({ [flag]: true }), source.bitmap);
          if (flag === 'flipH') {
            expect(isNear(flipped.at(40, 90), RED, EXACT)).toBe(true);
            expect(isNear(flipped.at(280, 90), BLUE, EXACT)).toBe(true);
          } else {
            expect(isNear(flipped.at(160, 20), expectTip, EXACT)).toBe(true);
            expect(isNear(flipped.at(160, 160), BLUE, EXACT)).toBe(true);
          }
        } finally { if (pixels) source.cache.dispose(); }
      } finally { cache.dispose(); }
    }
  });

  it('lets a transparent PNG show the background through it', async () => {
    const bytes = encode(160, 90, ['#1f4fd8', 'rgba(0,0,0,0)', '#e2492a']);
    const { cache, bitmap } = await decode(bytes, 'image/png', { width: 160, height: 90 });
    try {
      const view = await surface({ dpr, background: '#00ff00' });
      paintCanonicalImage(view.context, descriptor(), bitmap);
      expect(isNear(view.at(160, 90), [0, 255, 0], EXACT)).toBe(true);
      expect(isNear(view.at(40, 90), BLUE, EXACT)).toBe(true);
    } finally { cache.dispose(); }
  });

  it('rotates about the frame centre, leaving the corners to the background', async () => {
    const bytes = encode(160, 90, ['#1f4fd8', '#f2b705', '#e2492a']);
    const { cache, bitmap } = await decode(bytes, 'image/png', { width: 160, height: 90 });
    try {
      const view = await surface({ dpr, background: '#00ff00' });
      const node = descriptor();
      view.context.save();
      view.context.translate(160, 90);
      view.context.rotate((30 * Math.PI) / 180);
      view.context.translate(-160, -90);
      paintCanonicalImage(view.context, node, bitmap);
      view.context.restore();
      expect(isNear(view.at(160, 90), YELLOW, ROTATED)).toBe(true);
      expect(isNear(view.at(4, 4), [0, 255, 0], EXACT)).toBe(true);
    } finally { cache.dispose(); }
  });

  it('paints a JPEG', async () => {
    const bytes = encode(160, 90, ['#1f4fd8', '#f2b705', '#e2492a'], 'image/jpeg');
    const { cache, bitmap } = await decode(bytes, 'image/jpeg', { width: 160, height: 90 });
    try {
      const view = await surface({ dpr });
      paintCanonicalImage(view.context, descriptor(), bitmap);
      expect(isNear(view.at(40, 90), BLUE, JPEG)).toBe(true);
      expect(isNear(view.at(160, 90), YELLOW, ROTATED)).toBe(true);
      expect(isNear(view.at(280, 90), RED, JPEG)).toBe(true);
    } finally { cache.dispose(); }
  });

  it('refuses EXIF-oriented pictures when the engine cannot guarantee a stored-raster decode', async () => {
    const plain = encode(160, 90, ['#1f4fd8', '#f2b705', '#e2492a'], 'image/jpeg');
    // Orientation 1 is the control: it decodes. For 6 and 8 the cache probes the engine with a 2x1
    // EXIF-6 JPEG; this Chromium applies orientation inside createImageBitmap even with
    // imageOrientation:'none', so the probe reports unsupported and the picture must refuse rather
    // than paint a silently rotated raster (contract §1, IR4/B5).
    const upright = await decode(plain, 'image/jpeg', { width: 160, height: 90 });
    try {
      expect(upright.status).toBe('ready');
    } finally { upright.cache.dispose(); }
    for (const orientation of [6, 8]) {
      const bytes = resizeJpeg(plain, orientation);
      const { cache, status, bitmap, diagnostics } = await decode(bytes, 'image/jpeg', { width: 160, height: 90 }, undefined, orientation);
      try {
        expect(status, `orientation ${orientation}`).toBe('refused');
        expect(bitmap, `orientation ${orientation}`).toBeUndefined();
        expect(diagnostics, `orientation ${orientation}`).toEqual([{ code: 'image-orientation-unsupported', objectId: 'pic-1' }]);
      } finally { cache.dispose(); }
    }
  });

  it('sizes a picture from its own bytes when the resolver gives no size (B9)', async () => {
    const bytes = encode(160, 90, ['#1f4fd8', '#f2b705', '#e2492a']);
    const cache = createCanonicalImageCache();
    try {
      const { status, handles, diagnostics } = await cache.ensure(
        [descriptor()],
        async () => ({ bytes: bytes.slice(), contentType: 'image/png' }), // no width/height at all
        { sessionKey: 'dimensionless' },
      );
      expect({ status, diagnostics }).toEqual({ status: 'ready', diagnostics: [] });
      const bitmap = handles.get('asset:1');
      expect([bitmap.width, bitmap.height]).toEqual([160, 90]);
      const view = await surface({ dpr });
      expect(paintCanonicalImage(view.context, descriptor(), bitmap)).toBe(true);
      // All three bands, not a stretched top-left pixel.
      expect(isNear(view.at(40, 90), BLUE, EXACT)).toBe(true);
      expect(isNear(view.at(160, 90), YELLOW, EXACT)).toBe(true);
      expect(isNear(view.at(280, 90), RED, EXACT)).toBe(true);
    } finally {
      cache.dispose();
    }
  });

  it('refuses a decode failure and leaves the surface untouched', async () => {
    const broken = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const { cache, status, bitmap, diagnostics } = await decode(broken, 'image/png', { width: 160, height: 90 });
    try {
      expect(status).toBe('refused');
      expect(bitmap).toBeUndefined();
      expect(diagnostics).toEqual([{ code: 'image-decode-failed', objectId: 'pic-1' }]);
      const view = await surface({ dpr, background: '#00ff00' });
      expect(paintCanonicalImage(view.context, descriptor(), bitmap)).toBe(false);
      expect(isNear(view.at(160, 90), [0, 255, 0], EXACT)).toBe(true);
    } finally { cache.dispose(); }
  });
});
