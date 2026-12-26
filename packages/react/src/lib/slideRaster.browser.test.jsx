// A slide as the JPEG a PDF page holds, decoded again and read back.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { near, pixelAt, solidPng } from '../../../../tests/helpers/pixels.js';
import { slideRasterizer } from './slideRaster.js';

const picture = (src) => ({ id: 'p', layout: 'blank', elements: [{ id: 'i', type: 'image', x: 200, y: 100, w: 400, h: 300, src }] });

// The picture's 2D context and its pixels per slide pixel.
async function decoded(jpeg) {
  const bitmap = await createImageBitmap(new Blob([jpeg], { type: 'image/jpeg' }));
  const canvas = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height });
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0);
  return { ctx, k: bitmap.width / 1920, size: [bitmap.width, bitmap.height] };
}

// The test server's `path` under an address that counts as another site. It listens on one of localhost's two addresses, and
// which one depends on the machine.
async function sameServerElsewhere(path) {
  const urls = ['127.0.0.1', '[::1]', 'localhost'].filter((host) => host !== window.location.hostname)
    .map((host) => new URL(path, `http://${host}:${window.location.port}`));
  return Promise.any(urls.map((url) => fetch(url, { mode: 'no-cors' }).then(() => url)));
}

afterEach(() => vi.restoreAllMocks());

describe('slideRasterizer', () => {
  it('draws a slide at twice its size, on its background, with a picture nobody has decoded yet', async () => {
    const { ctx, k, size } = await decoded(await slideRasterizer()({ slide: picture(solidPng('rgb(10 120 200)')), deck: {} }));
    expect(size).toEqual([3840, 2160]);
    expect(near(pixelAt(ctx, k, 400, 250), [10, 120, 200])).toBe(true);
    expect(near(pixelAt(ctx, k, 100, 250), [255, 255, 255])).toBe(true); // not the black of an unpainted JPEG
  });

  it('is the height of the deck, and keeps nothing of the slide before', async () => {
    const raster = slideRasterizer();
    await raster({ slide: picture(solidPng('red')), deck: {} });
    const { ctx, k, size } = await decoded(await raster({ slide: { id: 'e', layout: 'blank', elements: [] }, deck: { size: { h: 1440 } } }));
    expect(size).toEqual([3840, 2880]);
    expect(near(pixelAt(ctx, k, 400, 250), [255, 255, 255])).toBe(true);
  });

  it('fits a tall deck in the pixels a phone allows one canvas', async () => {
    const { ctx, k, size: [w, h] } = await decoded(await slideRasterizer()({ slide: picture(solidPng('rgb(10 120 200)')), deck: { size: { h: 2560 } } }));
    expect(w * h).toBeLessThanOrEqual(4096 * 4096);
    expect(w * h).toBeGreaterThan(0.99 * 4096 * 4096);
    expect(w / h).toBeCloseTo(1920 / 2560, 3);
    expect(near(pixelAt(ctx, k, 400, 250), [10, 120, 200])).toBe(true);
  });

  it('smooths text in greys, not in the colours of a screen', async () => { // which a canvas said to be opaque may get
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');
    await slideRasterizer()({ slide: picture(solidPng('red')), deck: {} });
    expect(getContext.mock.calls.some(([, options]) => options?.alpha === false)).toBe(false);
  });

  it('asks again, past the cache, for a picture the page has loaded without the right to read it', async () => {
    const png = solidPng('rgb(10 120 200)');
    const decode = HTMLImageElement.prototype.decode;
    const cached = vi.spyOn(HTMLImageElement.prototype, 'decode').mockRejectedValueOnce(new Error('no CORS header')).mockImplementation(decode);
    const fetched = vi.spyOn(window, 'fetch').mockResolvedValue(new Response());
    const { ctx, k } = await decoded(await slideRasterizer()({ slide: picture(png), deck: {} }));
    expect(fetched).toHaveBeenCalledWith(png, expect.objectContaining({ cache: 'reload' }));
    expect(cached).toHaveBeenCalledTimes(2);
    expect(near(pixelAt(ctx, k, 400, 250), [10, 120, 200])).toBe(true);
  });

  it('draws a template slide with its place in the deck', async () => {
    const raster = slideRasterizer();
    const slide = { id: 't', layout: 'text', title: 'Hello', body: 'B' };
    const at = (num) => raster({ slide, deck: { title: 'Plan' }, sectionName: 'Market', num, total: 9 });
    const [third, again, eighth] = [await at(3), await at(3), await at(8)];
    expect(again).toEqual(third);
    expect(eighth).not.toEqual(third);
  });

  it('draws a picture from another site that allows it, and the placeholder for one it cannot have', async () => {
    const elsewhere = await sameServerElsewhere('/apps/playground/public/icon-512.png');
    const jpegOf = (src) => slideRasterizer()({ slide: picture(src), deck: {} });
    const here = await jpegOf(elsewhere.pathname);
    expect(await jpegOf(elsewhere.href)).toEqual(here); // loaded as a page's own is, it would make reading the canvas throw
    expect(await jpegOf('data:image/png;base64,AAAA')).not.toEqual(here);
  });

  it('gives up on a picture that never comes', async () => {
    vi.spyOn(HTMLImageElement.prototype, 'decode').mockReturnValue(new Promise(() => {}));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const page = slideRasterizer()({ slide: picture(solidPng('red')), deck: {} });
      await vi.advanceTimersByTimeAsync(30_000);
      expect((await page).length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops asking for a picture it has given up on', async () => {
    vi.spyOn(HTMLImageElement.prototype, 'decode').mockRejectedValue(new Error('no'));
    const fetched = vi.spyOn(window, 'fetch').mockReturnValue(new Promise(() => {}));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const page = slideRasterizer()({ slide: picture(solidPng('red')), deck: {} });
      await vi.advanceTimersByTimeAsync(29_000);
      expect(fetched.mock.calls[0][1].signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(fetched.mock.calls[0][1].signal.aborted).toBe(true);
      await page;
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps every picture of a slide, however many the deck has', async () => {
    const color = (i) => `rgb(${i % 256} ${i >> 8} 200)`;
    const elements = (from, n) => Array.from({ length: n }, (_, i) => ({ id: `i${i}`, type: 'image', x: i * 4, y: 0, w: 4, h: 4, src: solidPng(color(from + i)) }));
    const raster = slideRasterizer();
    const last = { id: 'l', layout: 'blank', elements: [{ ...elements(0, 1)[0], w: 400, h: 400 }, { ...elements(300, 1)[0], x: 800 }] };
    await raster({ slide: { id: 'm', layout: 'blank', elements: elements(0, 256) }, deck: {} });
    const { ctx, k } = await decoded(await raster({ slide: last, deck: {} }));
    expect(near(pixelAt(ctx, k, 200, 200), [0, 0, 200])).toBe(true);
  });

  it('lets a picture go once a slide does without it, but not that it could not be had', async () => {
    const decode = HTMLImageElement.prototype.decode;
    const asked = [];
    vi.spyOn(HTMLImageElement.prototype, 'decode').mockImplementation(function () { asked.push(this.src); return decode.call(this); });
    const [red, blue, broken] = [solidPng('red'), solidPng('blue'), 'data:image/png;base64,AAAA'];
    const times = (src) => asked.filter((it) => it === src).length;
    const raster = slideRasterizer();
    for (const src of [red, red, broken, blue, red, broken]) await raster({ slide: picture(src), deck: {} });
    expect([times(red), times(blue)]).toEqual([2, 1]);
    expect(times(broken)).toBe(2); // the first slide's two tries: another could cost it the whole wait again
  });

  it('holds no pixels between slides', async () => {
    const toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob');
    await slideRasterizer()({ slide: picture(solidPng('red')), deck: {} });
    expect(toBlob.mock.contexts[0].width * toBlob.mock.contexts[0].height).toBe(0);
  });

  it('rejects when the browser cannot make the picture', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(null));
    await expect(slideRasterizer()({ slide: picture(solidPng('red')), deck: {} })).rejects.toThrow('picture of the slide');
  });
});
