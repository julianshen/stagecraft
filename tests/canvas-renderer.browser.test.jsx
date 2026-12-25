// The `canvasRenderer` setting (docs/CANVAS-EDITOR.md, K4): the read-only slides drawn on canvas in the real views.
import { afterEach, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import '@stagecraft/react/styles.css';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';
import { flattenDeck } from '@stagecraft/core/lib/deckOrder.js';
import { StagecraftEditor } from '@stagecraft/react';
import SlidePicture from '@stagecraft/react/components/ui/SlidePicture.jsx';
import { generalSettings } from '@stagecraft/react/lib/generalSettings.js';
import SorterView from '../apps/playground/src/components/views/SorterView.jsx';
import { useDesktopPage } from './helpers/desktopPage.js';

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
});
