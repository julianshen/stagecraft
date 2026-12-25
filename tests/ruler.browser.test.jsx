// The rulers measure the slide: 0 is at the slide's left and top edge, the far edge is the slide's size, and
// both follow the slide when it is zoomed or scrolled.
import React from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { injectChromeSheets } from './helpers/chromeCss.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import { settledRect } from './helpers/settled.js';

beforeAll(() => injectChromeSheets(slidesCss));
useDesktopPage();
afterEach(cleanup);

const deckOf = () => ({
  theme: 'indigo', title: 'Deck',
  sections: [{ id: 'sec', name: 'Main', slides: ['one', 'two'] }],
  slides: [{ id: 'one', layout: 'blank', elements: [] }, { id: 'two', layout: 'blank', elements: [] }],
});

async function open(deck = deckOf(), style = {}) {
  const view = render(
    <div style={{ position: 'fixed', left: 0, top: 0, width: 1280, height: 800 }}>
      <StagecraftEditor defaultDeck={deck} style={{ height: '100%', ...style }} />
    </div>,
  );
  const frame = () => view.container.querySelector('.slide-frame');
  await settledRect(() => frame().getBoundingClientRect());
  return { ...view, frame, inner: () => view.container.querySelector('.canvas-inner') };
}
const rectOf = (node) => node.getBoundingClientRect();
const tick = (container, axis, value) => container.querySelector(`[data-ruler-${axis}="${value}"]`);
// Where a tick's line is drawn: its left edge on the top ruler, its top edge on the left one.
const lineOf = (container, axis, value) => { const r = rectOf(tick(container, axis, value)); return axis === 'x' ? r.left : r.top; };

async function expectRulersOnSlide(view) {
  await waitFor(() => {
    const slide = rectOf(view.frame());
    expect(lineOf(view.container, 'x', 0)).toBeCloseTo(slide.left, 0);
    expect(lineOf(view.container, 'x', 1920)).toBeCloseTo(slide.right, 0);
    expect(lineOf(view.container, 'y', 0)).toBeCloseTo(slide.top, 0);
    expect(lineOf(view.container, 'y', 1080)).toBeCloseTo(slide.bottom, 0);
  });
}
const zoomIn = async (times) => {
  const user = userEvent.setup();
  for (let i = 0; i < times; i += 1) await user.click(screen.getByRole('button', { name: 'Zoom in' }));
};

describe('the rulers', () => {
  it('start at the slide\'s left and top edge and end at its size', async () => {
    const view = await open();
    await expectRulersOnSlide(view);
  });

  it('follow the slide when it is zoomed', async () => {
    const view = await open();
    const before = rectOf(view.frame()).width;
    await zoomIn(8);
    await waitFor(() => expect(rectOf(view.frame()).width).toBeGreaterThan(before * 1.5));
    await expectRulersOnSlide(view);
  });

  it('follow the slide when it is scrolled', async () => {
    const view = await open();
    await zoomIn(12);
    await waitFor(() => expect(view.inner().scrollWidth).toBeGreaterThan(view.inner().clientWidth));
    view.inner().scrollLeft = 90;
    view.inner().scrollTop = 40;
    await waitFor(() => expect(view.inner().scrollLeft).toBe(90));
    await expectRulersOnSlide(view);
  });

  it('follow the next slide', async () => {
    const view = await open();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Slide 2' }));
    await expectRulersOnSlide(view);
  });

  it('show a number of four digits whole, on both rulers', async () => {
    const view = await open();
    await zoomIn(12);
    await expectRulersOnSlide(view);
    for (const axis of ['x', 'y']) {
      const ruler = rectOf(view.container.querySelector(`.canvas-ruler-${axis === 'x' ? 'h' : 'v'}`));
      const labels = [...view.container.querySelectorAll(`[data-ruler-${axis}] > span`)].filter((label) => label.textContent.length >= 4);
      expect(labels.length, axis).toBeGreaterThan(0);
      for (const label of labels) {
        const r = rectOf(label);
        // The label is as big as its text, and inside the ruler's strip across the strip.
        expect(label.scrollWidth, label.textContent).toBeLessThanOrEqual(label.clientWidth);
        expect(label.scrollHeight, label.textContent).toBeLessThanOrEqual(label.clientHeight);
        if (axis === 'x') { expect(r.top).toBeGreaterThanOrEqual(ruler.top); expect(r.bottom).toBeLessThanOrEqual(ruler.bottom); }
        else { expect(r.left).toBeGreaterThanOrEqual(ruler.left); expect(r.right).toBeLessThanOrEqual(ruler.right); }
      }
    }
  });

  it('number the slide at steps wide enough to read, with ticks between', async () => {
    const view = await open();
    await expectRulersOnSlide(view);
    for (const axis of ['x', 'y']) {
      const numbered = [...view.container.querySelectorAll(`[data-ruler-${axis}]`)].filter((t) => t.textContent);
      const at = numbered.map((t) => (axis === 'x' ? rectOf(t).left : rectOf(t).top));
      expect(numbered.length, axis).toBeGreaterThan(1);
      for (let i = 1; i < at.length; i += 1) expect(at[i] - at[i - 1], axis).toBeGreaterThanOrEqual(40);
      expect(view.container.querySelectorAll(`[data-ruler-${axis}]`).length).toBeGreaterThan(numbered.length);
    }
  });

  it('keep the corner between them empty when the slide is scrolled', async () => {
    const view = await open();
    await zoomIn(12);
    view.inner().scrollLeft = view.inner().scrollWidth;
    view.inner().scrollTop = view.inner().scrollHeight;
    await waitFor(() => expect(view.inner().scrollLeft).toBeGreaterThan(0));
    const h = rectOf(view.container.querySelector('.canvas-ruler-h'));
    const corner = { right: h.left + 20, bottom: h.bottom };
    await waitFor(() => expect(lineOf(view.container, 'x', 0)).toBeLessThan(corner.right));
    // A tick scrolled past the start of its ruler is cut off there, not drawn into the corner.
    for (const [x, y] of [[h.left + 4, h.top + 10], [h.left + 16, h.top + 10]]) {
      expect(document.elementFromPoint(x, y)?.closest('[data-ruler-x], [data-ruler-y]')).toBeNull();
    }
  });
});
