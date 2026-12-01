import { describe, expect, it } from 'vitest';
import { imageDescriptor as descriptor } from '../../../../tests/helpers/canonicalImage.js';
import { bandRaster, withExifOrientation } from '../../../../tests/helpers/imageBytes.js';
import { near, pixelAt } from '../../../../tests/helpers/pixels.js';
import { createCanonicalImageCache } from '../canvas/imageCache.js';
import { paintCanonicalImage } from './imagePaint.js';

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
    at: (x, y) => pixelAt(context, dpr, x, y),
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
  return { cache, status, bitmap: handles.get('pic-1'), diagnostics };
}

// One named tolerance per case class, as the contract asks: PNG band interiors are exact (the bands
// are flat, so even a scaled draw resamples to the same colour away from a band edge), rotation
// resamples, and JPEG is lossy.
const EXACT = 1;
const ROTATED = 8;
const JPEG = 40;
const DOWNSCALED = 8;
// A high-quality resize averages fine detail; a nearest-neighbour one keeps the samples themselves.
const AVERAGED = 32;

const BLUE = [31, 79, 216];
const YELLOW = [242, 183, 5];
const RED = [226, 73, 42];

describe.each([1, 2])('canonical image paint at DPR %i', dpr => {
  it('paints an uncropped PNG stretched into the frame', async () => {
    const bytes = bandRaster(160, 90, ['#1f4fd8', '#f2b705', '#e2492a']);
    const { cache, status, bitmap } = await decode(bytes, 'image/png', { width: 160, height: 90 });
    try {
      expect(status).toBe('ready');
      const view = await surface({ dpr });
      expect(paintCanonicalImage(view.context, descriptor(), bitmap)).toBe(true);
      expect(near(view.at(40, 90), BLUE, EXACT)).toBe(true);
      expect(near(view.at(160, 90), YELLOW, EXACT)).toBe(true);
      expect(near(view.at(280, 90), RED, EXACT)).toBe(true);
    } finally { cache.dispose(); }
  });

  it('paints the far edge of an odd-size crop without a transparent seam', async () => {
    // 161 wide with half the left cropped: the rectangle is x 81..161, and a rectangle that rounded
    // its length separately would read one column past the source, which the decode pads transparent.
    const bytes = bandRaster(161, 161, ['#1f4fd8', '#f2b705', '#e2492a']);
    const { cache, bitmap } = await decode(bytes, 'image/png', { width: 161, height: 161 }, { left: 0.5, top: 0, right: 0, bottom: 0 });
    try {
      expect(bitmap.width).toBe(80);
      expect(bitmap.height).toBe(161);
      const view = await surface({ dpr, background: '#00ff00' });
      expect(paintCanonicalImage(view.context, descriptor(), bitmap)).toBe(true);
      // The last frame column is the picture, not the background showing through a padded edge.
      expect(near(view.at(319, 90), RED, EXACT)).toBe(true);
      expect(near(view.at(318, 90), RED, EXACT)).toBe(true);
    } finally { cache.dispose(); }
  });

  it('downsamples a source larger than the frame needs, with and without a crop', async () => {
    // 4000x2250 into a 320x180 frame: the decode target is frame x 4 x 2 = 2560x1440, so the bitmap
    // really is downsampled. Cropping to the middle 2000 wide caps the target at the source.
    const bytes = bandRaster(4000, 2250, ['#1f4fd8', '#f2b705', '#e2492a']);
    const source = { width: 4000, height: 2250 };
    for (const [label, crop, size] of [
      ['uncropped', descriptor().crop, [2560, 1440]],
      ['cropped', { left: 0.25, top: 0, right: 0.25, bottom: 0 }, [2000, 1440]],
    ]) {
      const { cache, bitmap } = await decode(bytes, 'image/png', source, crop);
      try {
        expect([bitmap.width, bitmap.height], label).toEqual(size);
        const view = await surface({ dpr });
        expect(paintCanonicalImage(view.context, descriptor(), bitmap), label).toBe(true);
        expect(near(view.at(40, 90), BLUE, DOWNSCALED), label).toBe(true);
        expect(near(view.at(160, 90), YELLOW, DOWNSCALED), label).toBe(true);
        expect(near(view.at(280, 90), RED, DOWNSCALED), label).toBe(true);
      } finally { cache.dispose(); }
    }
  });

  it('downsamples fine detail to its average, not to single samples', async () => {
    // A 1-px checkerboard 4000 wide, decoded into a 320x180 frame (target 2560x1440). A high-quality
    // resize averages each output pixel over the source cells it covers, so the bitmap is mid-grey;
    // a nearest-neighbour resize would keep pure black and white pixels.
    const checker = bandRaster(4000, 2250, ['#000000', '#ffffff'], 'image/png', (context, width, height) => {
      const tile = document.createElement('canvas');
      tile.width = 2; tile.height = 2;
      const t = tile.getContext('2d');
      t.fillStyle = '#000000'; t.fillRect(0, 0, 1, 1); t.fillRect(1, 1, 1, 1);
      t.fillStyle = '#ffffff'; t.fillRect(1, 0, 1, 1); t.fillRect(0, 1, 1, 1);
      context.fillStyle = context.createPattern(tile, 'repeat');
      context.fillRect(0, 0, width, height);
    });
    const { cache, bitmap } = await decode(checker, 'image/png', { width: 4000, height: 2250 });
    try {
      expect([bitmap.width, bitmap.height]).toEqual([2560, 1440]);
      // Sample the bitmap itself, 1:1 — the final draw smooths as well, which would hide the answer.
      const sample = document.createElement('canvas');
      sample.width = bitmap.width; sample.height = bitmap.height;
      const ctx = sample.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      for (const [x, y] of [[1280, 720], [640, 360], [1920, 1080]]) {
        const pixel = pixelAt(ctx, 1, x, y);
        expect(near(pixel, [128, 128, 128], AVERAGED), `sample ${x},${y}: ${pixel}`).toBe(true);
      }
    } finally { cache.dispose(); }
  });

  it('applies a noncentral crop before fitting the frame', async () => {
    const bytes = bandRaster(160, 90, ['#1f4fd8', '#f2b705', '#e2492a']);
    const { cache, bitmap } = await decode(bytes, 'image/png', { width: 160, height: 90 }, { left: 0.1, top: 0, right: 0.4, bottom: 0 });
    try {
      const view = await surface({ dpr, background: '#00ff00' });
      // Visible source is x 16..96 (blue to 54, yellow to 107): the red band is cropped away, and the
      // decode is the crop region itself, so the bitmap is 80x90 and is stretched over the frame.
      expect(paintCanonicalImage(view.context, descriptor(), bitmap)).toBe(true);
      expect(near(view.at(20, 90), BLUE, EXACT)).toBe(true);
      expect(near(view.at(300, 90), YELLOW, EXACT)).toBe(true);
      expect(near(view.at(300, 90), RED, EXACT)).toBe(false);
    } finally { cache.dispose(); }
  });

  it('mirrors for either flip', async () => {
    const bytes = bandRaster(160, 90, ['#1f4fd8', '#f2b705', '#e2492a']);
    // A horizontal mirror of vertical bands swaps left/right; a vertical mirror of horizontal bands
    // (the second case builds those) swaps top/bottom, so the top reads the bottom band.
    for (const [flag, expectTip] of [['flipH', RED], ['flipV', RED]]) {
      const { cache, bitmap } = await decode(bytes, 'image/png', { width: 160, height: 90 });
      try {
        const view = await surface({ dpr });
        const horizontalBands = flag === 'flipV';
        const pixels = horizontalBands ? bandRaster(160, 90, ['#1f4fd8', '#f2b705', '#e2492a'], 'image/png', (context, width, height, bands) => bands.forEach((colour, index) => { context.fillStyle = colour; context.fillRect(0, Math.round((height * index) / bands.length), width, Math.ceil(height / bands.length)); })) : null;
        const source = pixels ? await decode(pixels, 'image/png', { width: 160, height: 90 }) : { cache, bitmap };
        try {
          const flipped = await surface({ dpr });
          paintCanonicalImage(flipped.context, descriptor({ [flag]: true }), source.bitmap);
          if (flag === 'flipH') {
            expect(near(flipped.at(40, 90), RED, EXACT)).toBe(true);
            expect(near(flipped.at(280, 90), BLUE, EXACT)).toBe(true);
          } else {
            expect(near(flipped.at(160, 20), expectTip, EXACT)).toBe(true);
            expect(near(flipped.at(160, 160), BLUE, EXACT)).toBe(true);
          }
        } finally { if (pixels) source.cache.dispose(); }
      } finally { cache.dispose(); }
    }
  });

  it('lets a transparent PNG show the background through it', async () => {
    const bytes = bandRaster(160, 90, ['#1f4fd8', 'rgba(0,0,0,0)', '#e2492a']);
    const { cache, bitmap } = await decode(bytes, 'image/png', { width: 160, height: 90 });
    try {
      const view = await surface({ dpr, background: '#00ff00' });
      paintCanonicalImage(view.context, descriptor(), bitmap);
      expect(near(view.at(160, 90), [0, 255, 0], EXACT)).toBe(true);
      expect(near(view.at(40, 90), BLUE, EXACT)).toBe(true);
    } finally { cache.dispose(); }
  });

  it('rotates about the frame centre, leaving the corners to the background', async () => {
    const bytes = bandRaster(160, 90, ['#1f4fd8', '#f2b705', '#e2492a']);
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
      expect(near(view.at(160, 90), YELLOW, ROTATED)).toBe(true);
      expect(near(view.at(4, 4), [0, 255, 0], EXACT)).toBe(true);
    } finally { cache.dispose(); }
  });

  it('paints a JPEG', async () => {
    const bytes = bandRaster(160, 90, ['#1f4fd8', '#f2b705', '#e2492a'], 'image/jpeg');
    const { cache, bitmap } = await decode(bytes, 'image/jpeg', { width: 160, height: 90 });
    try {
      const view = await surface({ dpr });
      paintCanonicalImage(view.context, descriptor(), bitmap);
      expect(near(view.at(40, 90), BLUE, JPEG)).toBe(true);
      expect(near(view.at(160, 90), YELLOW, ROTATED)).toBe(true);
      expect(near(view.at(280, 90), RED, JPEG)).toBe(true);
    } finally { cache.dispose(); }
  });

  it('refuses EXIF-oriented pictures when the engine cannot guarantee a stored-raster decode', async () => {
    const plain = bandRaster(160, 90, ['#1f4fd8', '#f2b705', '#e2492a'], 'image/jpeg');
    // Orientation 1 is the control: it decodes. For 6 and 8 the cache probes the engine with a 2x1
    // EXIF-6 JPEG; this Chromium applies orientation inside createImageBitmap even with
    // imageOrientation:'none', so the probe reports unsupported and the picture must refuse rather
    // than paint a silently rotated raster (contract §1, IR4/B5).
    const upright = await decode(plain, 'image/jpeg', { width: 160, height: 90 });
    try {
      expect(upright.status).toBe('ready');
    } finally { upright.cache.dispose(); }
    for (const orientation of [6, 8]) {
      const bytes = withExifOrientation(plain, orientation);
      const { cache, status, bitmap, diagnostics } = await decode(bytes, 'image/jpeg', { width: 160, height: 90 }, undefined, orientation);
      try {
        expect(status, `orientation ${orientation}`).toBe('refused');
        expect(bitmap, `orientation ${orientation}`).toBeUndefined();
        expect(diagnostics, `orientation ${orientation}`).toEqual([{ code: 'image-orientation-unsupported', objectId: 'pic-1' }]);
      } finally { cache.dispose(); }
    }
  });

  it('sizes a picture from its own bytes when the resolver gives no size', async () => {
    const bytes = bandRaster(160, 90, ['#1f4fd8', '#f2b705', '#e2492a']);
    const cache = createCanonicalImageCache();
    try {
      const { status, handles, diagnostics } = await cache.ensure(
        [descriptor()],
        async () => ({ bytes: bytes.slice(), contentType: 'image/png' }), // no width/height at all
        { sessionKey: 'dimensionless' },
      );
      expect({ status, diagnostics }).toEqual({ status: 'ready', diagnostics: [] });
      const bitmap = handles.get('pic-1');
      expect([bitmap.width, bitmap.height]).toEqual([160, 90]);
      const view = await surface({ dpr });
      expect(paintCanonicalImage(view.context, descriptor(), bitmap)).toBe(true);
      // All three bands, not a stretched top-left pixel.
      expect(near(view.at(40, 90), BLUE, EXACT)).toBe(true);
      expect(near(view.at(160, 90), YELLOW, EXACT)).toBe(true);
      expect(near(view.at(280, 90), RED, EXACT)).toBe(true);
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
      expect(near(view.at(160, 90), [0, 255, 0], EXACT)).toBe(true);
    } finally { cache.dispose(); }
  });
});
