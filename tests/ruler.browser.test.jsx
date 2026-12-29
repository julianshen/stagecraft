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
import { HTML, useSurface } from './helpers/slideSurfaces.js';

beforeAll(() => injectChromeSheets(slidesCss));
useDesktopPage();
afterEach(cleanup);

const deckOf = () => ({
  theme: 'indigo', title: 'Deck',
  sections: [{ id: 'sec', name: 'Main', slides: ['one', 'two'] }],
  slides: [{ id: 'one', layout: 'blank', elements: [] }, { id: 'two', layout: 'blank', elements: [] }],
});

async function open({ width = 1280, height = 800 } = {}) {
  const view = render(
    <div style={{ position: 'fixed', left: 0, top: 0, width, height }}>
      <StagecraftEditor defaultDeck={deckOf()} style={{ height: '100%' }} />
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

  // The frame's height comes from the slide's shape alone. Content taller than the slide must not stretch it: WebKit
  // counts the slide drawn inside toward the frame's height, so on an iPad the frame came out a few px taller
  // than 16:9 and the 1080 tick sat above its bottom edge.
  it('end at the slide\'s bottom edge whatever the frame holds', async () => {
    const view = await open();
    const tall = document.createElement('div');
    tall.style.height = '2000px';
    view.frame().prepend(tall);
    await waitFor(() => {
      const slide = rectOf(view.frame());
      expect(slide.height).toBeCloseTo(slide.width * 9 / 16, 0);
    });
    await expectRulersOnSlide(view);
    tall.remove();
  });

  it('follow the slide when it is zoomed', async () => {
    const view = await open();
    const before = rectOf(view.frame()).width;
    await zoomIn(8);
    await waitFor(() => expect(rectOf(view.frame()).width).toBeGreaterThan(before * 1.5));
    await expectRulersOnSlide(view);
  });

  // A short editor, so the zoomed slide is taller than its area as well as wider.
  it('follow the slide when it is scrolled, sideways and down', async () => {
    const view = await open({ height: 520 });
    await zoomIn(12);
    await waitFor(() => {
      expect(view.inner().scrollWidth).toBeGreaterThan(view.inner().clientWidth + 90);
      expect(view.inner().scrollHeight).toBeGreaterThan(view.inner().clientHeight + 40);
    });
    const still = rectOf(view.frame());
    view.inner().scrollLeft = 90;
    view.inner().scrollTop = 40;
    await waitFor(() => {
      expect(rectOf(view.frame()).left).toBeCloseTo(still.left - 90, 0);
      expect(rectOf(view.frame()).top).toBeCloseTo(still.top - 40, 0);
    });
    await expectRulersOnSlide(view);
  });

  it('are not built on the phone layout, which has none', async () => {
    const view = await open({ width: 390, height: 844 });
    expect(view.container.querySelector('.size-phone')).not.toBeNull();
    expect(view.container.querySelector('.canvas-ruler')).toBeNull();
  });

  it('show a number of four digits whole, on both rulers', async () => {
    const view = await open();
    await zoomIn(12);
    await expectRulersOnSlide(view);
    for (const axis of ['x', 'y']) {
      const ruler = rectOf(view.container.querySelector(`.canvas-ruler-${axis === 'x' ? 'h' : 'v'}`));
      const numbered = [...view.container.querySelectorAll(`[data-ruler-${axis}]`)].filter((t) => t.textContent);
      const labels = [...view.container.querySelectorAll(`[data-ruler-${axis}] > span`)].filter((label) => label.textContent.length >= 4);
      expect(labels.length, axis).toBeGreaterThan(0);
      for (const label of labels) {
        // Its text is inside the ruler's strip across the strip, and ends before the next numbered tick.
        const text = document.createRange();
        text.selectNodeContents(label);
        const glyphs = text.getBoundingClientRect();
        const next = numbered[numbered.indexOf(label.parentElement) + 1];
        if (axis === 'x') { expect(glyphs.top).toBeGreaterThanOrEqual(ruler.top); expect(glyphs.bottom).toBeLessThanOrEqual(ruler.bottom); if (next) expect(glyphs.right).toBeLessThan(rectOf(next).left); }
        else { expect(glyphs.left).toBeGreaterThanOrEqual(ruler.left); expect(glyphs.right).toBeLessThanOrEqual(ruler.right); if (next) expect(glyphs.bottom).toBeLessThan(rectOf(next).top); }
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
    const view = await open({ height: 520 });
    await zoomIn(12);
    view.inner().scrollLeft = view.inner().scrollWidth;
    view.inner().scrollTop = view.inner().scrollHeight;
    await waitFor(() => { expect(view.inner().scrollLeft).toBeGreaterThan(0); expect(view.inner().scrollTop).toBeGreaterThan(0); });
    const h = rectOf(view.container.querySelector('.canvas-ruler-h'));
    const corner = { right: h.left + 20, bottom: h.bottom };
    await waitFor(() => expect(lineOf(view.container, 'x', 0)).toBeLessThan(corner.right));
    // A tick scrolled past the start of its ruler is cut off there, not drawn into the corner.
    await waitFor(() => expect(lineOf(view.container, 'y', 0)).toBeLessThan(corner.bottom));
    for (const [x, y] of [[h.left + 4, h.top + 10], [h.left + 16, h.top + 10]]) {
      expect(document.elementFromPoint(x, y)?.closest('[data-ruler-x], [data-ruler-y]')).toBeNull();
    }
  });
});

describe('the slide frame, as HTML', () => {
  useSurface(HTML);

  // The box the slide is drawn in must be the frame, no more: WebKit made it a few px taller, so a double tap just
  // under a zoomed slide did not fit it again, and the area scrolled past the slide's end.
  it('is filled exactly by the box the slide is drawn in, whatever else it holds', async () => {
    const view = await open();
    const other = document.createElement('div');
    other.style.height = '40px';
    view.frame().prepend(other);
    const box = view.frame().querySelector('[data-scaled-slide]').parentElement;
    const { left, top, width, height } = rectOf(view.frame());
    expect(rectOf(box)).toMatchObject({ left, top, width, height });
    other.remove();
  });
});
