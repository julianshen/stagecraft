// Which renderer a read-only slide gets, where there is no canvas to draw on (jsdom).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import SlidePicture, { usePreloadedSlide } from './SlidePicture.jsx';
import { stubLocalStorage } from '../../../../../tests/helpers/localStorage.js';
import { drawsOnCanvas } from '../../lib/drawsOnCanvas.js';
import { generalSettings } from '../../lib/generalSettings.js';

const slide = { id: 't', layout: 'text', title: 'Hello', body: 'B' };
const view = <SlidePicture slide={slide} deck={{ title: 'Plan', author: 'Ada' }} sectionName="Market" num={3} total={9} />;
stubLocalStorage();
afterEach(() => vi.restoreAllMocks());

describe('<SlidePicture> without a canvas', () => {
  it('draws the slide as HTML with the setting off, asking for no canvas', () => {
    generalSettings.write({ ...generalSettings.defaults, drawOnCanvas: false });
    const asked = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const { container } = render(view);
    expect(container.querySelector('canvas')).toBeNull();
    expect(container.textContent).toContain('Hello');
    expect(container.textContent).toContain('03 / 09');
    expect(asked).not.toHaveBeenCalled();
  });

  it('draws HTML by default too, where the browser cannot draw a canvas', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const { container } = render(view);
    expect(container.querySelector('canvas')).toBeNull();
    expect(container.textContent).toContain('Hello');
  });

  it('draws the `fallback` in place of HTML, where one is given', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const { container } = render(<SlidePicture slide={slide} deck={{}} fallback={<b>Tile</b>} />);
    expect(container.innerHTML).toBe('<b>Tile</b>');
  });
});

describe('<SlidePicture> with a picture that moves', () => {
  const withImage = (src) => ({ id: 'p', layout: 'blank', elements: [{ id: 'i', type: 'image', x: 0, y: 0, w: 100, h: 100, src }] });
  const canvasBrowser = () => vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ measureText: () => ({ width: 1 }) });
  const drawn = (src, props) => {
    canvasBrowser();
    const { container } = render(<SlidePicture slide={withImage(src)} deck={{}} {...props} />);
    return container.querySelector('canvas') ? 'canvas' : 'html';
  };
  it('is HTML in the show, where it plays; a thumbnail is a still', () => {
    canvasBrowser();
    for (const src of ['data:image/gif;base64,AA', 'data:image/webp;base64,AA', 'data:image/apng;base64,AA', 'https://x.test/a.GIF?v=1']) {
      expect(drawsOnCanvas(withImage(src), { drawOnCanvas: true, plays: true }), src).toBe(false);
      expect(drawsOnCanvas(withImage(src), { drawOnCanvas: true }), src).toBe(true);
    }
    for (const src of ['data:image/png;base64,AA', 'https://x.test/gif.png', undefined, 7]) expect(drawsOnCanvas(withImage(src), { drawOnCanvas: true, plays: true }), String(src)).toBe(true);
    expect(drawsOnCanvas({ layout: 'blank', elements: [null, 3] }, { drawOnCanvas: true, plays: true })).toBe(true);
    expect(drawsOnCanvas({ layout: 'blank', elements: 'x' }, { drawOnCanvas: true, plays: true })).toBe(true);
  });
  it('knows an animated PNG by what is in it', () => {
    canvasBrowser();
    const chunk = (type, size) => `\0\0\0${String.fromCharCode(size)}${type}${'\0'.repeat(size)}\0\0\0\0`;
    const png = (...chunks) => `data:image/png;base64,${btoa(`\x89PNG\r\n\x1a\n${chunk('IHDR', 13)}${chunks.join('')}`)}`;
    const onCanvas = (src) => drawsOnCanvas(withImage(src), { drawOnCanvas: true, plays: true });
    expect(onCanvas(png(chunk('gAMA', 4), chunk('acTL', 8), chunk('IDAT', 9)))).toBe(false);
    expect(onCanvas(png(chunk('IDAT', 9)))).toBe(true);
    expect(onCanvas(png(chunk('IDAT', 9), 'acTL'))).toBe(true); // only the picture's own bytes
    expect(onCanvas('data:image/png;base64,%%%')).toBe(true);
  });
  it('is fetched ahead of the slide it is on, though HTML will show it', async () => {
    canvasBrowser();
    const asked = [];
    vi.stubGlobal('Image', class { set src(v) { asked.push(v); } decode() { return Promise.resolve(); } });
    const src = 'data:image/gif;base64,BB', slide = withImage(src), deck = {};
    const Next = () => { usePreloadedSlide(slide, deck); return null; };
    render(<Next />);
    await waitFor(() => expect(asked).toEqual([src]));
    vi.unstubAllGlobals();
  });
  it('takes `plays` from who shows it', () => {
    expect(drawn('data:image/gif;base64,AA', { plays: true })).toBe('html');
  });
});
