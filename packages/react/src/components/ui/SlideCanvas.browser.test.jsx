// <SlideCanvas> in a real browser (the `chromium` project): DPR-sized backing
// store, a paint on mount, and a repaint once an image has decoded.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import SlideCanvas from './SlideCanvas.jsx';
import { createPaintEnv } from '@stagecraft/renderer/canvas/paint.js';
import { getSharedFontAvailability, setSharedFontAvailability } from '@stagecraft/renderer';
import { pixelAt, solidPng } from '../../../../../tests/helpers/pixels.js';

const blank = (elements, extra = {}) => ({ id: 's', layout: 'blank', elements, ...extra });
// The RGBA at slide point (x, y) on a rendered SlideCanvas.
const canvasPixel = (canvas, x, y) => pixelAt(canvas.getContext('2d'), canvas.width / 1920, x, y);

describe('<SlideCanvas>', () => {
  it('sizes its backing store to its CSS size × devicePixelRatio, at the slide\'s aspect ratio', () => {
    const { container } = render(<div style={{ width: 480 }}><SlideCanvas slide={blank([])} deck={{}} /></div>);
    const canvas = container.querySelector('canvas');
    expect(canvas.width).toBe(Math.round(480 * devicePixelRatio));
    expect(canvas.height).toBe(Math.round(270 * devicePixelRatio));
    expect(canvas.getBoundingClientRect().height).toBeCloseTo(270, 0);
  });

  it('follows the deck\'s slide height (4:3)', () => {
    const { container } = render(<div style={{ width: 480 }}><SlideCanvas slide={blank([])} deck={{ size: { h: 1440 } }} /></div>);
    expect(container.querySelector('canvas').getBoundingClientRect().height).toBeCloseTo(360, 0);
  });

  it('takes an explicit width instead of its container\'s', () => {
    const { container } = render(<SlideCanvas slide={blank([])} deck={{}} width={192} />);
    expect(container.querySelector('canvas').getBoundingClientRect().width).toBeCloseTo(192, 0);
  });

  it('fits whole inside a frame of any shape with fit="contain", at the pixels it is shown at', () => {
    const drawn = (width, height) => {
      const { container } = render(<div style={{ width, height }}><SlideCanvas slide={blank([])} deck={{}} fit="contain" /></div>);
      const canvas = container.querySelector('canvas');
      expect([canvas.offsetWidth, canvas.offsetHeight]).toEqual([width, height]);
      expect(getComputedStyle(canvas).objectFit).toBe('contain');
      return [canvas.width / devicePixelRatio, canvas.height / devicePixelRatio];
    };
    expect(drawn(480, 270)).toEqual([480, 270]);
    expect(drawn(480, 600)).toEqual([480, 270]);
    expect(drawn(900, 270)).toEqual([480, 270]);
  });

  it('has the slide\'s colour behind it where the slide fills it, and none where there is room beside the slide', () => {
    const behind = (width, height, props = { fit: 'contain' }) => {
      const { container } = render(<div style={{ width, height }}><SlideCanvas slide={blank([], { bgColor: '#0000ff' })} deck={{}} {...props} /></div>);
      return getComputedStyle(container.querySelector('canvas')).backgroundColor;
    };
    const BLUE = 'rgb(0, 0, 255)', NONE = 'rgba(0, 0, 0, 0)';
    expect(behind(480, 270)).toBe(BLUE);
    expect(behind(86, 48.375)).toBe(BLUE); // its pixels are not quite the slide's shape
    expect(behind(480, undefined, {})).toBe(BLUE);
    expect(behind(480, 600)).toBe(NONE);
    expect(behind(900, 270)).toBe(NONE);
  });

  it('paints the slide on mount', () => {
    const slide = blank([{ id: 'r', type: 'rect', x: 0, y: 0, w: 960, h: 1080, fill: '#ff0000' }], { bgColor: '#0000ff' });
    const { container } = render(<div style={{ width: 480 }}><SlideCanvas slide={slide} deck={{}} env={createPaintEnv()} /></div>);
    const canvas = container.querySelector('canvas');
    expect(canvasPixel(canvas, 400, 500).slice(0, 3)).toEqual([255, 0, 0]);
    expect(canvasPixel(canvas, 1500, 500).slice(0, 3)).toEqual([0, 0, 255]);
  });

  it('repaints a changed slide in the same backing store (no reallocation at an unchanged size)', () => {
    const red = blank([{ id: 'r', type: 'rect', x: 0, y: 0, w: 1920, h: 1080, fill: '#ff0000' }]);
    const blue = blank([{ id: 'r', type: 'rect', x: 0, y: 0, w: 1920, h: 1080, fill: '#0000ff' }]);
    const env = createPaintEnv();
    const { container, rerender } = render(<SlideCanvas slide={red} deck={{}} width={480} env={env} />);
    const canvas = container.querySelector('canvas');
    const size = [canvas.width, canvas.height];
    rerender(<SlideCanvas slide={blue} deck={{}} width={480} env={env} />);
    expect([canvas.width, canvas.height]).toEqual(size);
    expect(canvasPixel(canvas, 960, 540).slice(0, 3)).toEqual([0, 0, 255]);
  });

  it('leaves nothing of the last slide along its foot, where the height comes to part of a pixel', () => {
    const { container, rerender } = render(<SlideCanvas slide={blank([], { bgColor: '#0000ff' })} deck={{}} width={1082} />);
    rerender(<SlideCanvas slide={blank([], { bgColor: '#ffffff' })} deck={{}} width={1082} />);
    const canvas = container.querySelector('canvas');
    expect(canvas.height).toBeGreaterThan((canvas.width * 1080) / 1920); // 608.6 rows, rounded up
    expect([...canvas.getContext('2d').getImageData(500, canvas.height - 1, 1, 1).data]).toEqual([255, 255, 255, 255]);
  });

  it('repaints once a picture has decoded', async () => {
    const slide = blank([{ id: 'i', type: 'image', x: 0, y: 0, w: 1920, h: 1080, src: solidPng('#ff0000'), fit: 'stretch' }]);
    const { container } = render(<div style={{ width: 480 }}><SlideCanvas slide={slide} deck={{}} env={createPaintEnv()} /></div>);
    const canvas = container.querySelector('canvas');
    await waitFor(() => expect(canvasPixel(canvas, 960, 540).slice(0, 3)).toEqual([255, 0, 0]));
  });

  it('repaints with the placeholder once a picture has failed to decode', async () => {
    const slide = blank([{ id: 'i', type: 'image', x: 0, y: 0, w: 1920, h: 1080, src: 'data:image/png;base64,AAAA' }]);
    const { container } = render(<SlideCanvas slide={slide} deck={{}} width={480} env={createPaintEnv()} />);
    const canvas = container.querySelector('canvas');
    expect(canvasPixel(canvas, 100, 100).slice(0, 3)).toEqual([255, 255, 255]); // nothing while it decodes
    await waitFor(() => expect(canvasPixel(canvas, 100, 100).slice(0, 3)).toEqual([0xec, 0xea, 0xe4]));
  });

  it('frees its backing store when it unmounts (rails mount many)', () => {
    const { container, unmount } = render(<SlideCanvas slide={blank([])} deck={{}} width={480} />);
    const canvas = container.querySelector('canvas');
    expect(canvas.width).toBeGreaterThan(0);
    unmount();
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
  });

  it('exposes the slide\'s text to assistive tech (canvas text is otherwise invisible)', () => {
    const slide = blank([{ id: 't', type: 'text', x: 0, y: 0, w: 500, h: 100, content: 'Quarterly results', color: '#000000' }, { id: 'u', type: 'text', x: 0, y: 200, w: 500, h: 100, content: 'Up 12%', color: '#000000' }]);
    const { getByRole } = render(<SlideCanvas slide={slide} deck={{}} width={480} />);
    expect(getByRole('img').getAttribute('aria-label')).toBe('Quarterly results. Up 12%');
    const { getAllByRole } = render(<SlideCanvas slide={blank([])} deck={{}} width={480} label="Slide 3" />);
    expect(getAllByRole('img')[1].getAttribute('aria-label')).toBe('Slide 3');
    // A layout it does not know has its title.
    const { getAllByRole: again } = render(<SlideCanvas slide={{ id: 'c', layout: 'mystery', title: 'Q3 Review' }} deck={{}} width={480} />);
    expect(again('img')[2].getAttribute('aria-label')).toBe('Q3 Review');
  });
});

describe('<SlideCanvas> and the template layouts', () => {
  const deck = { title: 'Plan', author: 'Ada' };
  const labelOf = (container) => container.querySelector('canvas').getAttribute('aria-label');
  const paints = () => vi.spyOn(CanvasRenderingContext2D.prototype, 'setTransform');
  afterEach(() => vi.restoreAllMocks());

  it('draws a layout\'s own content on its background, with the slide\'s place in the deck', () => {
    const { container } = render(<SlideCanvas slide={{ id: 'c', layout: 'cover', bg: 'ink', title: 'Q3 Review' }} deck={deck} width={480} env={createPaintEnv()} />);
    expect(canvasPixel(container.querySelector('canvas'), 10, 10).slice(0, 3)).toEqual([0x15, 0x17, 0x1c]);
    expect(labelOf(container)).toContain('Q3 Review');
    const { container: text } = render(<SlideCanvas slide={{ id: 't', layout: 'text', title: 'T', body: 'B' }} deck={deck} sectionName="Market" num={3} total={9} width={480} env={createPaintEnv()} />);
    for (const words of ['PLAN', 'Market', 'Ada', '03 / 09']) expect(labelOf(text)).toContain(words);
  });

  it('draws again when anything it shows changes, and not for another deck edit', () => {
    const slide = { id: 't', layout: 'text', title: 'T', body: 'B' }, env = createPaintEnv();
    const view = (over = {}) => <SlideCanvas slide={slide} deck={deck} sectionName="Market" num={3} total={9} width={480} env={env} {...over} />;
    const { container, rerender } = render(view());
    const painted = paints();
    rerender(view({ slide: { ...slide }, deck: { ...deck, slides: [{ id: 'other' }] } })); // flattenDeck wraps every slide anew
    expect(painted).not.toHaveBeenCalled();
    for (const over of [{ num: 4 }, { total: 10 }, { sectionName: 'Costs' }, { deck: { ...deck, title: 'New' } }, { deck: { ...deck, headingScale: 1.2 } }, { slide: { ...slide, title: 'U' } }]) {
      painted.mockClear();
      rerender(view(over));
      expect(painted, JSON.stringify(over)).toHaveBeenCalled();
    }
    expect(labelOf(container)).toContain('U');
  });

  it('holds pixels only while it is near the screen, so a long deck does not run out of canvas memory', async () => {
    const slide = { id: 'c', layout: 'cover', bg: 'ink', title: 'Q3' };
    const { container } = render(
      <div style={{ height: 300, overflow: 'auto' }}>
        <SlideCanvas slide={slide} deck={deck} width={200} />
        <div style={{ height: 9000 }} />
        <SlideCanvas slide={slide} deck={deck} width={200} />
      </div>,
    );
    const [near, far] = container.querySelectorAll('canvas'), box = far.getBoundingClientRect();
    expect(near.width).toBeGreaterThanOrEqual(200);
    expect(far.width).toBe(0);
    expect(Math.round(box.height)).toBe(113); // it keeps its place all the same
    far.scrollIntoView();
    await waitFor(() => expect(far.width).toBe(near.width || 200));
    expect(canvasPixel(far, 10, 10).slice(0, 3)).toEqual([0x15, 0x17, 0x1c]);
    await waitFor(() => expect(near.width).toBe(0));
  });

  it('draws with a paint environment a host built from its public fields alone', () => {
    const env = { images: new Map(), imageLimit: 64, pending: new Map(), fonts: new Map(), fontEpoch: 0, prepared: new WeakMap() };
    const elements = [{ id: 'e', type: 'text', x: 0, y: 0, w: 900, h: 90, content: 'Hi' }];
    for (const slide of [{ id: 'c', layout: 'cover', bg: 'ink', title: 'Q3' }, { id: 'b', layout: 'blank', bgColor: '#15171c', elements }]) {
      const { container } = render(<SlideCanvas slide={slide} deck={deck} width={200} env={{ ...env }} />);
      expect(canvasPixel(container.querySelector('canvas'), 190, 100).slice(0, 3)).toEqual([0x15, 0x17, 0x1c]);
    }
  });

  it('leaves a Blank slide alone when only its place or the deck\'s details change: it prints neither', () => {
    const slide = { id: 'b', layout: 'blank', elements: [{ id: 'e', type: 'text', x: 0, y: 0, w: 900, h: 90, content: 'Hi' }] }, env = createPaintEnv();
    const view = (over = {}) => <SlideCanvas slide={slide} deck={deck} sectionName="Market" num={3} total={9} width={480} env={env} {...over} />;
    const { rerender } = render(view());
    const painted = paints();
    rerender(view({ num: 4, total: 10, sectionName: 'Costs', deck: { ...deck, title: 'New' } }));
    expect(painted).not.toHaveBeenCalled();
    rerender(view({ deck: { ...deck, size: { h: 1440 } } }));
    expect(painted).toHaveBeenCalled();
  });

  it('lays a layout out again once its fonts have loaded', async () => {
    const slide = { id: 'd', layout: 'divider', title: 'Growth', chapter: 2 }, env = createPaintEnv();
    vi.spyOn(document.fonts, 'check').mockReturnValue(false);
    let arrive;
    const loaded = new Promise((resolve) => { arrive = resolve; });
    vi.spyOn(document.fonts, 'load').mockReturnValue(loaded);
    const available = getSharedFontAvailability();
    setSharedFontAvailability({ ...available, isAvailable: () => false });
    try {
      const { container } = render(<SlideCanvas slide={slide} deck={deck} num={1} total={2} width={960} env={env} />);
      const canvas = container.querySelector('canvas');
      const picture = (c) => c.toDataURL();
      const before = picture(canvas);
      // The face that arrives is half as wide again as the fallback.
      const measureText = CanvasRenderingContext2D.prototype.measureText;
      vi.spyOn(CanvasRenderingContext2D.prototype, 'measureText').mockImplementation(function measure(text) {
        const m = measureText.call(this, text);
        return { width: m.width * 1.5, fontBoundingBoxAscent: m.fontBoundingBoxAscent, fontBoundingBoxDescent: m.fontBoundingBoxDescent, actualBoundingBoxAscent: m.actualBoundingBoxAscent, actualBoundingBoxDescent: m.actualBoundingBoxDescent };
      });
      arrive([{}]);
      await waitFor(() => expect(picture(canvas)).not.toBe(before));
      const { container: fresh } = render(<SlideCanvas slide={slide} deck={deck} num={1} total={2} width={960} env={createPaintEnv()} />);
      await waitFor(() => expect(picture(canvas)).toBe(picture(fresh.querySelector('canvas'))));
    } finally {
      setSharedFontAvailability(available);
    }
  });
});
