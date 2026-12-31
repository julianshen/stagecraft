// A slide with a moving picture in the slide show: the browser plays the picture, over the canvas that draws what is behind
// it and under one that draws what is in front (K7.3). It must look as the slide does on one canvas, but for moving.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import '@stagecraft/react/styles.css';
import SlidePicture from '@stagecraft/react/components/ui/SlidePicture.jsx';
import { sharedPaintEnv } from '../packages/renderer/src/canvas/assets.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import { mismatch, near, pixelAt, solidPng } from './helpers/pixels.js';

useDesktopPage();
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

// A still picture of a kind that can move, with nothing the same on two sides.
const svg = (w, h) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#22aa55"/><rect width="${w / 2}" height="${h / 4}" fill="#aa2255"/></svg>`)}`;
const PIC = { id: 'p', type: 'image', x: 500, y: 200, w: 700, h: 500, src: svg(400, 200) };
const back = { id: 'b', type: 'rect', x: 300, y: 100, w: 500, h: 400, fill: '#ff0000' };
const front = { id: 'f', type: 'rect', x: 900, y: 300, w: 500, h: 200, fill: '#0000ff' };
const slideOf = (...elements) => ({ id: 's', layout: 'blank', bgColor: '#ffeecc', elements });

const show = (slide, { plays, width = 960, height = 540, deck = {}, ...props } = {}) => render(
  <div className="stagecraft-editor" style={{ position: 'fixed', left: 0, top: 0, width, height }}><SlidePicture slide={slide} deck={deck} num={1} total={1} plays={plays} {...props} /></div>,
).container.firstChild;
// What the screen shows of the slide's box.
async function shot(width = 960, height = 540) {
  const img = new Image();
  img.src = `data:image/png;base64,${await page.screenshot({ save: false })}`;
  await img.decode();
  const k = img.naturalWidth / window.innerWidth, ctx = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d');
  ctx.drawImage(img, 0, 0, width * k, height * k, 0, 0, width, height);
  return ctx;
}
const playing = () => document.querySelectorAll('.stagecraft-editor img');
const loaded = async () => {
  await waitFor(() => expect([...playing()].every((img) => img.complete)).toBe(true));
  await new Promise((resolve) => { setTimeout(resolve, 100); });
};
// How far the slide in the show is from the still one.
async function playedMismatch(slide, options) {
  show(slide, options);
  await waitFor(() => expect(document.querySelectorAll('canvas')).toHaveLength(1));
  await loaded();
  const still = await shot();
  cleanup();
  show(slide, { ...options, plays: true });
  expect(playing().length).toBeGreaterThan(0);
  await loaded();
  const [a, b] = [still, await shot()].map((ctx) => ctx.getImageData(0, 0, 960, 540).data);
  return mismatch(a, b, 24);
}

describe('a slide with a moving picture, in the show', () => {
  it('plays it between what is behind it and what is in front', async () => {
    show(slideOf(back, PIC, front), { plays: true });
    await loaded();
    expect(document.querySelectorAll('canvas')).toHaveLength(2);
    const seen = await shot();
    expect(near(pixelAt(seen, 0.5, 400, 200), [255, 0, 0])).toBe(true); // the back one, where only it is
    expect(near(pixelAt(seen, 0.5, 600, 400), [0x22, 0xaa, 0x55])).toBe(true); // the picture over it
    expect(near(pixelAt(seen, 0.5, 1000, 400), [0, 0, 255])).toBe(true); // the front one over the picture
    expect(near(pixelAt(seen, 0.5, 20, 1000), [255, 0xee, 0xcc])).toBe(true);
  });

  it('moves', async () => {
    // One pixel, red and blue by turns.
    const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACGFjVEwAAAACAAAAAPONk3AAAAAaZmNUTAAAAAAAAAABAAAAAQAAAAAAAAAAAAEAAgAAVGxhaAAAAAxJREFUeJxj+M/AAAADAQEAyf6S7wAAABpmY1RMAAAAAQAAAAEAAAABAAAAAAAAAAAAAQACAADPH4u8AAAAEGZkQVQAAAACeJxjYGD4DwABAwEAaL/t9AAAAABJRU5ErkJggg==';
    show(slideOf({ ...PIC, src }), { plays: true });
    await loaded();
    const colours = new Set();
    await waitFor(async () => {
      const [r, , b] = pixelAt(await shot(), 0.5, 800, 400);
      colours.add(r > b ? 'red' : 'blue');
      expect(colours.size).toBe(2);
    }, { timeout: 10_000, interval: 130 });
  }, 15_000);

  it('is drawn as on one canvas, whatever is set for it', async () => {
    const looks = {
      cover: {}, contain: { fit: 'contain' }, stretch: { fit: 'stretch' }, turned: { rot: 30 }, 'turned and flipped': { rot: 30, flipH: true }, 'flipped down': { flipV: true },
      faded: { opacity: 0.4 }, shadowed: { shadow: { color: '#000000', blur: 30, x: 40, y: 20 } }, 'off the slide': { x: 1500, y: 800 },
      all: { fit: 'contain', rot: -20, flipH: true, opacity: 0.7, shadow: { color: '#3300ff', blur: 20, x: 30, y: 30 } },
    };
    for (const [name, look] of Object.entries(looks)) {
      expect(await playedMismatch(slideOf(back, { ...PIC, ...look }, front)), name).toBeLessThan(0.004);
      cleanup();
    }
  }, 60_000);

  it('is where the slide is, in a box of another shape', async () => {
    for (const align of ['start', 'center']) {
      for (const [width, height] of [[960, 400], [600, 540]]) {
        expect(await playedMismatch(slideOf(back, PIC, front), { align, width, height }), `${align} ${width}×${height}`).toBeLessThan(0.004);
        cleanup();
      }
    }
  }, 60_000);

  it('is one picture to a screen reader, with the words of all its layers', async () => {
    const words = (id, content, x) => ({ id, type: 'text', x, y: 300, w: 300, h: 100, content });
    show(slideOf(words('one', 'Behind', 600), PIC, words('two', 'Before', 700)), { plays: true });
    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(screen.getByRole('img')).toHaveAccessibleName('Behind. Before');
  });

  it('shows the placeholder of a picture that cannot be loaded', async () => {
    show(slideOf({ ...PIC, src: 'data:image/gif;base64,AAAA' }, front), { plays: true });
    await waitFor(() => expect(playing()).toHaveLength(0));
    expect(document.querySelectorAll('canvas')).toHaveLength(1);
    await waitFor(async () => expect(near(pixelAt(await shot(), 0.5, 600, 600), [255, 0xee, 0xcc])).toBe(false)); // in its box, not the slide's colour
  });

  it('tries a picture again that could not be loaded before', async () => {
    const src = svg(300, 100);
    sharedPaintEnv.images.set(src, false); // as a thumbnail leaves it, drawn while offline
    show(slideOf({ ...PIC, src }), { plays: true });
    await loaded();
    expect(playing()).toHaveLength(1);
    expect(near(pixelAt(await shot(), 0.5, 1100, 600), [0x22, 0xaa, 0x55])).toBe(true);
  });

  it('does not keep the rest of the slide waiting for it', async () => {
    const photo = solidPng('#0000ff'), slow = 'https://x.test/slow.gif';
    const decode = Image.prototype.decode;
    vi.spyOn(Image.prototype, 'decode').mockImplementation(function () { return this.src === slow ? new Promise(() => {}) : decode.call(this); });
    show(slideOf({ ...PIC, src: slow }, { ...PIC, id: 'photo', x: 1300, w: 400, src: photo }), { plays: true });
    await waitFor(async () => expect(near(pixelAt(await shot(), 0.5, 1500, 400), [0, 0, 255])).toBe(true), { timeout: 3000 });
  });

  it('has the browser draw each web picture beside it, whose kind may not be told', () => {
    show(slideOf(PIC, { ...PIC, id: 'q', src: 'https://x.test/media/123' }, { ...PIC, id: 'r', src: solidPng('#0000ff') }), { plays: true });
    expect([...playing()].map((img) => img.getAttribute('src'))).toEqual([PIC.src, 'https://x.test/media/123']);
  });

  it('plays over a template too', async () => {
    show({ id: 's', layout: 'text', title: 'Plan', body: 'Body', elements: [PIC] }, { plays: true, deck: { title: 'D' } });
    await loaded();
    expect(playing()).toHaveLength(1);
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('Plan');
  });
});
