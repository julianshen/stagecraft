// The `canvasRenderer` setting (docs/CANVAS-EDITOR.md, K4): the read-only slides drawn on canvas in the real views.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';
import '@stagecraft/react/styles.css';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';
import { flattenDeck } from '@stagecraft/core/lib/deckOrder.js';
import { StagecraftEditor } from '@stagecraft/react';
import SlidePicture from '@stagecraft/react/components/ui/SlidePicture.jsx';
import { generalSettings } from '@stagecraft/react/lib/generalSettings.js';
import SorterView from '../apps/playground/src/components/views/SorterView.jsx';
import PresenterView from '../apps/playground/src/components/views/PresenterView.jsx';
import HomeView from '../apps/playground/src/components/views/HomeView.jsx';
import { LayoutSizeProvider, layoutSizeFor } from '@stagecraft/react/ui/layoutSize.jsx';
import { tabServerFetch } from '../apps/playground/src/lib/tabServer.js';
import { createDeckStore } from '../apps/playground/src/server/api.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import { pixelAt, solidPng } from './helpers/pixels.js';

useDesktopPage();
const count = flattenDeck(SAMPLE_DECK).length;
const turnOn = () => generalSettings.write({ ...generalSettings.defaults, canvasRenderer: true });
const shapeOf = (node) => { const { width, height } = node.getBoundingClientRect(); return [Math.round(width), Math.round(height)]; };
afterEach(() => localStorage.clear());

describe('the canvas renderer setting', () => {
  const editor = () => render(<div style={{ height: 800 }}><StagecraftEditor defaultDeck={SAMPLE_DECK} /></div>).container;
  const sorter = () => render(<div className="stagecraft-editor" style={{ height: 800 }}><SorterView deck={SAMPLE_DECK} onOpenSlide={() => {}} /></div>).container;

  it('is off by default: every slide is HTML', () => {
    expect(editor().querySelectorAll('.thumb canvas')).toHaveLength(0);
    expect(sorter().querySelectorAll('.sorter-card canvas')).toHaveLength(0);
  });

  it('draws the editor\'s thumbnails on canvas, filling their frames, and leaves the editing surface alone', () => {
    turnOn();
    const root = editor();
    const thumbs = [...root.querySelectorAll('.thumb')];
    expect(thumbs).toHaveLength(count);
    for (const thumb of thumbs) {
      expect(thumb.querySelectorAll('canvas')).toHaveLength(1);
      expect(thumb.querySelector('[data-scaled-slide]')).toBeNull();
      const frame = thumb.querySelector('.thumb-slide');
      expect(Math.abs(shapeOf(thumb.querySelector('canvas'))[0] - frame.clientWidth)).toBeLessThanOrEqual(1);
    }
    expect(root.querySelectorAll('[data-scaled-slide]')).toHaveLength(1); // the slide being edited
  });

  it('draws the sorter\'s cards on canvas', () => {
    turnOn();
    const cards = [...sorter().querySelectorAll('.sorter-card')];
    expect(cards).toHaveLength(count);
    for (const card of cards) {
      expect(shapeOf(card.querySelector('canvas'))).toEqual(shapeOf(card.querySelector('.cover')));
      expect(card.querySelector('[data-scaled-slide]')).toBeNull();
    }
  });

  it('fits a slide of another shape inside its frame, cutting nothing off', () => {
    turnOn();
    const deck = { ...SAMPLE_DECK, size: { h: 1440 } };
    const views = [
      [render(<div style={{ height: 800 }}><StagecraftEditor defaultDeck={deck} /></div>).container, '.thumb-slide'],
      [render(<div className="stagecraft-editor" style={{ height: 800 }}><SorterView deck={deck} onOpenSlide={() => {}} /></div>).container, '.sorter-card .cover'],
    ];
    for (const [root, frame] of views) {
      const box = root.querySelector(frame), canvas = box.querySelector('canvas');
      expect(canvas.getBoundingClientRect().height).toBeLessThanOrEqual(box.getBoundingClientRect().height + 0.5);
      expect(getComputedStyle(canvas).objectFit).toBe('contain');
      expect(canvas.width / canvas.height).toBeCloseTo(1920 / 1440, 1);
    }
  });

  it('keeps HTML for a layout the canvas does not draw', () => {
    turnOn();
    const { container } = render(<div className="stagecraft-editor" style={{ width: 400, height: 225 }}><SlidePicture slide={{ id: 'x', layout: 'mystery', title: 'T' }} deck={SAMPLE_DECK} num={1} total={1} /></div>);
    expect(container.querySelector('canvas')).toBeNull();
    expect(container.querySelector('[data-scaled-slide]')).not.toBeNull();
  });

  const present = (deck = SAMPLE_DECK, layout = layoutSizeFor(1440, 900), style = { width: 1200, height: 700 }) => render(
    <LayoutSizeProvider layout={layout}><div className="stagecraft-editor" style={style}><PresenterView deck={deck} onExit={() => {}} /></div></LayoutSizeProvider>,
  ).container;
  const blankDeck = (slides) => ({ title: 'D', sections: [{ id: 's', name: 'S', slides: slides.map((s) => s.id) }], slides: slides.map((s) => ({ layout: 'blank', elements: [], ...s })) });

  it('presents on canvas: the slide, and the next one', () => {
    expect(present().querySelectorAll('canvas')).toHaveLength(0);
    turnOn();
    const root = present();
    for (const place of ['.presenter-current', '.presenter-next']) {
      expect(root.querySelectorAll(`${place} canvas`), place).toHaveLength(1);
      expect(root.querySelector(`${place} [data-scaled-slide]`), place).toBeNull();
    }
    const label = () => root.querySelector('.presenter-current canvas').getAttribute('aria-label');
    const next = root.querySelector('.presenter-next canvas').getAttribute('aria-label');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(label()).toBe(next);
  });

  it('puts the slide where the HTML show does: top left on a desktop, in the middle on a phone', () => {
    turnOn();
    const position = (root) => getComputedStyle(root.querySelector('.presenter-current canvas')).objectPosition;
    expect(position(present())).toBe('0% 0%');
    expect(position(present(SAMPLE_DECK, layoutSizeFor(390, 844), { width: 390, height: 800 }))).toBe('50% 50%');
  });

  it('plays a slide\'s transition when it comes on', () => {
    turnOn();
    const root = present(blankDeck([{ id: 'a' }, { id: 'b', transition: { type: 'fade', duration: 480 } }]));
    const animation = () => getComputedStyle(root.querySelector('.presenter-current canvas')).animationDuration;
    expect(animation()).toBe('0s');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(animation()).toBe('0.48s');
  });

  it('has the next slide\'s picture ready on a phone, so no placeholder shows when it comes on', async () => {
    turnOn();
    const decoded = vi.spyOn(HTMLImageElement.prototype, 'decode');
    const root = present(
      blankDeck([{ id: 'a' }, { id: 'b', elements: [{ id: 'i', type: 'image', x: 0, y: 0, w: 1920, h: 1080, src: solidPng('#12ab34') }] }]),
      layoutSizeFor(390, 844), { width: 390, height: 800 },
    );
    await waitFor(() => expect(decoded).toHaveBeenCalled());
    await Promise.all(decoded.mock.results.map((r) => r.value));
    await new Promise((done) => { setTimeout(done); });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    const canvas = root.querySelector('.presenter-current canvas');
    expect(pixelAt(canvas.getContext('2d'), canvas.width / 1920, 960, 540).slice(0, 3)).toEqual([0x12, 0xab, 0x34]);
    decoded.mockRestore();
  });

  it('keeps showing a slide on a phone when the next one is badly written', () => {
    turnOn();
    const root = present(blankDeck([{ id: 'a' }, { id: 'b', elements: [null] }]), layoutSizeFor(390, 844), { width: 390, height: 800 });
    expect(root.querySelectorAll('.presenter-current canvas')).toHaveLength(1);
  });

  it('shows each deck\'s first slide on its Home card', async () => {
    turnOn();
    const store = createDeckStore(SAMPLE_DECK);
    vi.stubGlobal('fetch', tabServerFetch(fetch.bind(window), { origin: location.origin, store }));
    const decks = await (await fetch('/api/decks')).json();
    const { container } = render(<div className="stagecraft-editor" style={{ height: 800 }}><HomeView decks={decks} /></div>);
    const canvas = await waitFor(() => { const c = container.querySelector('.deck-card canvas'); expect(c).not.toBeNull(); return c; });
    const frame = canvas.closest('[aria-hidden]');
    expect(Math.abs(canvas.width / devicePixelRatio - frame.getBoundingClientRect().width)).toBeLessThan(1); // edge to edge: no strip beside it
    const actions = container.querySelector('.deck-card button[title^="Actions"]');
    expect(getComputedStyle(actions).backgroundColor).not.toBe('rgba(0, 0, 0, 0)'); // seen on a dark slide too
    expect(canvas.getAttribute('aria-label')).toContain(flattenDeck(SAMPLE_DECK)[0].title.replace(/\s+/g, ' ').slice(0, 8));
    vi.unstubAllGlobals();
  });
});
