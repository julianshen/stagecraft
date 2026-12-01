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

async function decode(bytes, contentType, source) {
  const cache = createCanonicalImageCache();
  const { status, handles, diagnostics } = await cache.ensure(
    [descriptor()],
    async () => ({ bytes: bytes.slice(), contentType, width: source.width, height: source.height }),
    { sessionKey: 'probe' },
  );
  return { cache, status, bitmap: handles.get('asset:1'), diagnostics };
}

const isNear = (pixel, [red, green, blue], tolerance = 24) =>
  Math.abs(pixel.r - red) <= tolerance && Math.abs(pixel.g - green) <= tolerance && Math.abs(pixel.b - blue) <= tolerance;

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
      expect(isNear(view.at(40, 90), BLUE)).toBe(true);
      expect(isNear(view.at(160, 90), YELLOW)).toBe(true);
      expect(isNear(view.at(280, 90), RED)).toBe(true);
    } finally { cache.dispose(); }
  });

  it('applies a noncentral crop before fitting the frame', async () => {
    const bytes = encode(160, 90, ['#1f4fd8', '#f2b705', '#e2492a']);
    const { cache, bitmap } = await decode(bytes, 'image/png', { width: 160, height: 90 });
    try {
      const view = await surface({ dpr, background: '#00ff00' });
      // Visible source is x 16..112 (blue to 54, yellow to 107): the red band is cropped away.
      expect(paintCanonicalImage(view.context, descriptor({ crop: { left: 0.1, top: 0, right: 0.3, bottom: 0 } }), bitmap)).toBe(true);
      expect(isNear(view.at(20, 90), BLUE)).toBe(true);
      expect(isNear(view.at(300, 90), YELLOW)).toBe(true);
      expect(isNear(view.at(300, 90), RED)).toBe(false);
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
            expect(isNear(flipped.at(40, 90), RED)).toBe(true);
            expect(isNear(flipped.at(280, 90), BLUE)).toBe(true);
          } else {
            expect(isNear(flipped.at(160, 20), expectTip)).toBe(true);
            expect(isNear(flipped.at(160, 160), BLUE)).toBe(true);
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
      expect(isNear(view.at(160, 90), [0, 255, 0])).toBe(true);
      expect(isNear(view.at(40, 90), BLUE)).toBe(true);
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
      expect(isNear(view.at(160, 90), YELLOW, 40)).toBe(true);
      expect(isNear(view.at(4, 4), [0, 255, 0])).toBe(true);
    } finally { cache.dispose(); }
  });

  it('paints a JPEG', async () => {
    const bytes = encode(160, 90, ['#1f4fd8', '#f2b705', '#e2492a'], 'image/jpeg');
    const { cache, bitmap } = await decode(bytes, 'image/jpeg', { width: 160, height: 90 });
    try {
      const view = await surface({ dpr });
      paintCanonicalImage(view.context, descriptor(), bitmap);
      expect(isNear(view.at(40, 90), BLUE, 40)).toBe(true);
      expect(isNear(view.at(160, 90), YELLOW, 40)).toBe(true);
      expect(isNear(view.at(280, 90), RED, 40)).toBe(true);
    } finally { cache.dispose(); }
  });

  it('keeps stored orientation for EXIF 6 and 8 (no rotation applied)', async () => {
    const plain = encode(160, 90, ['#1f4fd8', '#f2b705', '#e2492a'], 'image/jpeg');
    for (const orientation of [1, 6, 8]) {
      const bytes = orientation === 1 ? plain : resizeJpeg(plain, orientation);
      const { cache, bitmap } = await decode(bytes, 'image/jpeg', { width: 160, height: 90 });
      try {
        expect(bitmap.width, `orientation ${orientation} width`).toBe(160);
        expect(bitmap.height, `orientation ${orientation} height`).toBe(90);
      } finally { cache.dispose(); }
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
      expect(isNear(view.at(160, 90), [0, 255, 0])).toBe(true);
    } finally { cache.dispose(); }
  });
});
