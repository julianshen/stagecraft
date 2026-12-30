// Which renderer a read-only slide gets, where there is no canvas to draw on (jsdom).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import SlidePicture, { usePreloadedSlide } from './SlidePicture.jsx';
import { stubLocalStorage } from '../../../../../tests/helpers/localStorage.js';
import { mayMove } from '../../lib/movingPictures.js';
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
  it('is known by its kind, or taken for one when another site sends it', () => {
    for (const src of ['data:image/gif;base64,AA', 'data:image/webp;base64,AA', 'data:image/apng;base64,AA', 'data:image/svg+xml;base64,AA', 'data:image/avif;base64,AA', 'https://x.test/a.svg', 'https://x.test/a.GIF?v=1', 'https://x.test/media/123', 'https://x.test/a.png']) {
      expect(mayMove(src), src).toBe(true);
    }
    for (const src of ['data:image/png;base64,AA', undefined, 7, '']) expect(mayMove(src), String(src)).toBe(false);
  });
  it('knows an animated PNG by what is in it', () => {
    // A real one: one pixel, red then blue. And its still twin.
    const animated = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACGFjVEwAAAACAAAAAPONk3AAAAAaZmNUTAAAAAAAAAABAAAAAQAAAAAAAAAAAAEAAgAAVGxhaAAAAAxJREFUeJxj+M/AAAADAQEAyf6S7wAAABpmY1RMAAAAAQAAAAEAAAABAAAAAAAAAAAAAQACAADPH4u8AAAAEGZkQVQAAAACeJxjYGD4DwABAwEAaL/t9AAAAABJRU5ErkJggg==';
    const still = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC';
    // With metadata (a colour profile, say) after its 33 bytes of signature and header.
    const withText = (base64, size) => {
      const bytes = atob(base64), length = String.fromCharCode(0, size >> 16, (size >> 8) & 255, size & 255);
      return btoa(`${bytes.slice(0, 33)}${length}tEXt${'acTL'.padEnd(size, 'x')}\0\0\0\0${bytes.slice(33)}`);
    };
    const moves = (base64) => mayMove(`data:image/png;base64,${base64}`);
    expect(moves(animated)).toBe(true);
    for (const size of [10, 11, 12, 70_000]) expect(moves(withText(animated, size)), `${size} bytes`).toBe(true);
    expect(moves(still)).toBe(false);
    expect(moves(withText(still, 70_000))).toBe(false); // the word in its metadata is no animation
    for (const broken of ['%%%', '', still.slice(0, 30), animated.slice(0, 45)]) expect(moves(broken), broken).toBe(false);
  });
  it('is fetched ahead of the slide it is on', async () => {
    canvasBrowser();
    const asked = [];
    vi.stubGlobal('Image', class { set src(v) { asked.push(v); } decode() { return Promise.resolve(); } });
    const src = 'data:image/gif;base64,BB', slide = withImage(src), deck = {};
    const Next = () => { usePreloadedSlide(slide, deck); return null; };
    render(<Next />);
    await waitFor(() => expect(asked).toEqual([src]));
    vi.unstubAllGlobals();
  });
  it('plays in the show, over the canvas; anywhere else it is a still', () => {
    const drawn = (props, slide = withImage('data:image/gif;base64,AA')) => {
      canvasBrowser();
      const { container } = render(<SlidePicture slide={slide} deck={{}} {...props} />);
      expect(container.querySelector('.slide')).toBeNull();
      return container.querySelectorAll('img').length;
    };
    expect(drawn({ plays: true })).toBe(1);
    expect(drawn({ plays: true }, withImage('https://x.test/media/123'))).toBe(1);
    expect(drawn({ plays: true }, withImage('data:image/png;base64,AA'))).toBe(0);
    for (const elements of [[null, 3], 'x', undefined]) expect(drawn({ plays: true }, { id: 'p', layout: 'blank', elements })).toBe(0);
    expect(drawn()).toBe(0);
  });
});
