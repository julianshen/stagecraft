// The format bar floats over the text being typed: it goes where the text goes, and stays on the screen.
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { page } from 'vitest/browser';
import StagecraftEditor from '../packages/react/src/StagecraftEditor.jsx';
import '../packages/react/src/styles/index.css';
import { usePageSize } from './helpers/desktopPage.js';

const deck = {
  id: 'd', title: 'Deck', theme: 'indigo',
  sections: [{ id: 's', name: 'One', slides: ['a'] }],
  slides: [{ id: 'a', layout: 'cover', title: 'Meet Stagecraft', subtitle: 'A subtitle' }],
};
const title = () => document.querySelector('.slide-frame [data-fmt-key="title"]');
const bar = () => document.querySelector('.format-toolbar');
const gap = () => title().getBoundingClientRect().top - bar().getBoundingClientRect().bottom;

function typeTitle() {
  render(<div style={{ position: 'fixed', inset: 0 }}><StagecraftEditor defaultDeck={deck} /></div>);
  act(() => title().focus());
}
async function expectAboveTheText() {
  await waitFor(() => {
    const text = title().getBoundingClientRect(), box = bar().getBoundingClientRect();
    expect(gap()).toBeGreaterThanOrEqual(0);
    expect(gap()).toBeLessThan(16);
    expect(Math.abs(box.left - text.left)).toBeLessThan(1);
  });
}

afterEach(cleanup);

describe('the format bar over text being typed', () => {
  usePageSize(1194, 760);

  it.each([375, 592, 804])('follows the text when the window becomes %i px wide', async (width) => {
    await page.viewport(1194, 760);
    typeTitle();
    await expectAboveTheText();
    const before = title().getBoundingClientRect();
    await page.viewport(width, 760);
    await waitFor(() => expect(title().getBoundingClientRect().left).not.toBe(before.left));
    await expectAboveTheText();
  });

  it('follows the text when the slide is zoomed', async () => {
    await page.viewport(1194, 760);
    typeTitle();
    await expectAboveTheText();
    const before = title().getBoundingClientRect();
    act(() => screen.getByRole('button', { name: 'Zoom in' }).click());
    await waitFor(() => expect(title().getBoundingClientRect().left).not.toBe(before.left));
    await expectAboveTheText();
  });

  it('stays on the screen when the text starts near the right edge', async () => {
    await page.viewport(375, 760);
    typeTitle();
    title().style.marginLeft = '1400px';
    await waitFor(() => expect(title().getBoundingClientRect().left).toBeGreaterThan(200));
    await waitFor(() => {
      expect(bar().getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
      expect(gap()).toBeGreaterThanOrEqual(0);
    });
  });
});
