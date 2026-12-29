// What HTML drew that a deck or a host can still hold, now slides are drawn and edited on canvas by default (K7.1).
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import '@stagecraft/react/styles.css';
import { SlideEditor } from '@stagecraft/react';
import { roadmapModel } from '@stagecraft/core/lib/roadmapSpec.js';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';
import { normalizeDeck } from '@stagecraft/core/lib/normalizeDeck.js';
import SlideCanvas from '@stagecraft/react/components/ui/SlideCanvas.jsx';
import PresenterView from '../apps/playground/src/components/views/PresenterView.jsx';
import { useDesktopPage } from './helpers/desktopPage.js';
import { pixelAt } from './helpers/pixels.js';

useDesktopPage();
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const deckOf = (...elements) => ({ theme: 'indigo', title: 'D', sections: [{ id: 's', name: 'S', slides: ['one'] }], slides: [{ id: 'one', layout: 'blank', elements }] });
const box = { id: 'r', type: 'rect', x: 200, y: 200, w: 400, h: 400 };

describe('a host with its own slides', () => {
  const editor = (props) => render(
    <div style={{ height: 800 }}><SlideEditor deck={deckOf({ ...box, fill: '#ff0000' })} renderSlide={() => <p className="mine">Mine</p>} {...props} /></div>,
  ).container;
  const settle = () => new Promise((resolve) => { setTimeout(resolve, 300); });

  it('edits them as it draws them', async () => {
    const root = editor();
    await settle();
    expect(root.querySelector('.slide-stage')).toBeNull();
    expect(root.querySelector('.slide-frame .mine')).not.toBeNull();
  });
  it('gets the stage by asking for it, with nothing selected', async () => {
    const root = editor({ canvasStage: true });
    await waitFor(() => expect(root.querySelectorAll('.slide-stage canvas')).toHaveLength(3), { timeout: 10_000 });
  });
});

describe('elements written by an agent', () => {
  const draw = (...elements) => {
    const deck = normalizeDeck(deckOf(...elements));
    const { container } = render(<SlideCanvas slide={deck.slides[0]} deck={deck} width={960} num={1} total={1} />);
    const canvas = container.querySelector('canvas');
    return (x, y) => pixelAt(canvas.getContext('2d'), canvas.width / 1920, x, y).slice(0, 3);
  };
  it('have the colour they name, and none where it is transparent', () => {
    expect(draw({ ...box, fill: 'red' })(400, 400)).toEqual([255, 0, 0]);
    const seen = draw({ ...box, fill: 'transparent', stroke: 'rgb(0, 0, 255)', strokeWidth: 40 });
    expect(seen(400, 400)).toEqual([255, 255, 255]);
    expect(seen(200, 400)).toEqual([0, 0, 255]);
    const [grey] = draw({ ...box, fill: 'rgba(0, 0, 0, 0.5)' })(400, 400);
    expect(Math.abs(grey - 127)).toBeLessThan(3);
  });
  it('are drawn without a height, or with a number for words', async () => {
    const big = { id: 't', type: 'text', x: 0, y: 0, w: 1200, fontSize: 300, color: 'black' };
    for (const text of [{ ...big, content: 'MMM' }, { ...big, h: 400, content: 888 }]) {
      const seen = draw(text);
      const dark = () => Array.from({ length: 200 }, (_, i) => seen(10 + 3 * i, 180)).filter(([r]) => r < 100);
      await waitFor(() => expect(dark().length).toBeGreaterThan(5)); // drawn once its font is in
    }
  });
});

it('names a chart\'s and a roadmap\'s own words for a screen reader', () => {
  for (const [layout, words] of [['chart', (s) => s.chart.categories], ['roadmap', (s) => roadmapModel(s).lanes.flatMap((lane) => [lane.name, ...lane.items.map((item) => item.lbl)])]]) {
    const slide = SAMPLE_DECK.slides.find((s) => s.layout === layout);
    const { container, unmount } = render(<SlideCanvas slide={slide} deck={SAMPLE_DECK} width={400} num={1} total={1} />);
    const label = container.querySelector('canvas').getAttribute('aria-label');
    expect(words(slide).length, layout).toBeGreaterThan(3);
    for (const word of words(slide)) expect(label).toContain(word);
    unmount();
  }
});

it('plays a moving picture in the slide show', () => {
  const gif = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const { container } = render(<div className="stagecraft-editor" style={{ width: 1200, height: 700 }}><PresenterView deck={deckOf({ ...box, type: 'image', src: gif })} onExit={() => {}} /></div>);
  expect(container.querySelector('.presenter-current img')).not.toBeNull();
});
