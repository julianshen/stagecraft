// The format bar floats over the text being typed: it goes where the text goes, and stays on the screen.
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { page } from 'vitest/browser';
import StagecraftEditor from '../packages/react/src/StagecraftEditor.jsx';
import '../packages/react/src/styles/index.css';
import { buildScene } from '@stagecraft/renderer/canvas/scene.js';
import { envMetrics } from '@stagecraft/renderer/canvas/paint.js';
import { sharedPaintEnv } from '@stagecraft/renderer/canvas/assets.js';
import { usePageSize } from './helpers/desktopPage.js';
import { settledRect } from './helpers/settled.js';
import { SURFACES, pressAt, useSurface } from './helpers/slideSurfaces.js';

const far = { id: 'far', type: 'text', x: 1500, y: 500, w: 400, h: 120, size: 60, content: 'Far', paragraphs: [{ runs: [{ text: 'Far', bold: true }] }] };
const deck = {
  id: 'd', title: 'Deck', theme: 'indigo',
  sections: [{ id: 's', name: 'One', slides: ['a'] }],
  slides: [{ id: 'a', layout: 'cover', title: 'Meet Stagecraft', subtitle: 'A subtitle', elements: [far] }],
};
const titleBox = buildScene(deck.slides[0], undefined, { deck, sectionName: 'One', num: 1, total: 1, metrics: envMetrics(sharedPaintEnv) }).fields.find((f) => f.path.join() === 'title').el;
const frame = () => document.querySelector('.slide-frame').getBoundingClientRect();
const bar = () => document.querySelector('.format-toolbar');

afterEach(cleanup);

describe.each(SURFACES)('the format bar over text being typed %s', (_, surface) => {
  useSurface(surface);
  usePageSize(1194, 760);
  // The title: its field in the HTML slide, or what draws it while it is typed in on the stage.
  const title = () => document.querySelector(surface.canvas ? '.slide-text-editor' : '.slide-frame [data-fmt-key="title"]');
  const gap = () => title().getBoundingClientRect().top - bar().getBoundingClientRect().bottom;

  async function open() {
    render(<div style={{ position: 'fixed', inset: 0 }}><StagecraftEditor defaultDeck={deck} /></div>);
    await surface.ready();
    await settledRect(frame);
  }
  const at = (x, y) => { const f = frame(), k = f.width / 1920; return { x: f.left + x * k, y: f.top + y * k }; };
  async function typeTitle() {
    await open();
    if (surface.canvas) await pressAt(at(titleBox.x + 40, titleBox.y + titleBox.h / 2), 2);
    else act(() => title().focus());
    await waitFor(() => expect(bar()).not.toBeNull());
  }
  async function expectAboveTheText() {
    await waitFor(() => {
      const text = title().getBoundingClientRect(), box = bar().getBoundingClientRect();
      expect(gap()).toBeGreaterThanOrEqual(0);
      expect(gap()).toBeLessThan(16);
      expect(Math.abs(box.left - text.left)).toBeLessThan(1);
    });
  }

  it.each([375, 592, 804])('follows the text when the window becomes %i px wide', async (width) => {
    await page.viewport(1194, 760);
    await typeTitle();
    await expectAboveTheText();
    const before = title().getBoundingClientRect();
    await page.viewport(width, 760);
    await waitFor(() => expect(title().getBoundingClientRect().left).not.toBe(before.left));
    await expectAboveTheText();
  });

  it('follows the text when the slide is zoomed', async () => {
    await page.viewport(1194, 760);
    await typeTitle();
    await expectAboveTheText();
    const before = title().getBoundingClientRect();
    act(() => screen.getByRole('button', { name: 'Zoom in' }).click());
    await waitFor(() => expect(title().getBoundingClientRect().left).not.toBe(before.left));
    await expectAboveTheText();
  });

  // (A phone's text boxes are typed in a plain field, which has no bar.)
  it('stays on the screen when the text starts near the right edge', async () => {
    await page.viewport(804, 760);
    await open();
    const inside = at(1620, 560); // clear of the handles, which the first press brings
    await waitFor(() => expect(surface.elementAt(inside)).toBe('far'));
    await pressAt(inside, 2);
    await waitFor(() => expect(bar()).not.toBeNull());
    await waitFor(() => {
      expect(bar().getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
      expect(bar().getBoundingClientRect().bottom).toBeLessThanOrEqual(at(0, far.y).y);
    });
  });
});
