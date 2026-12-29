// A slide taller than 1080 (an imported 4:3 deck) drawn as HTML: the editor and the slide pictures show all of it.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, waitFor, within } from '@testing-library/react';
import '@stagecraft/react/styles.css';
import { StagecraftEditor } from '@stagecraft/react';
import { useDeckHistory } from '@stagecraft/react/hooks/useDeckHistory.js';
import SlidePicture from '@stagecraft/react/components/ui/SlidePicture.jsx';
import { useDesktopPage } from './helpers/desktopPage.js';
import { settledRect } from './helpers/settled.js';
import { HTML, useSurface } from './helpers/slideSurfaces.js';

useDesktopPage();
useSurface(HTML);
afterEach(cleanup);

const low = { id: 'low', type: 'text', x: 200, y: 1200, w: 400, h: 200, content: 'Low', size: 100, color: '#ff0000' };
const slide = { id: 'one', layout: 'blank', elements: [low] };
const deckOf = (size) => ({ theme: 'indigo', title: 'Deck', size, sections: [{ id: 'sec', name: 'Main', slides: ['one'] }], slides: [slide] });

function Live({ deck, height = 900 }) {
  const history = useDeckHistory(deck);
  return <div style={{ width: 1440, height }}><StagecraftEditor deck={history.deck} onDeckChange={history.commit} /></div>;
}

describe('a slide taller than 1080, as HTML', () => {
  it('is all in the editor\'s frame, in its own proportions', async () => {
    const { container } = render(<Live deck={deckOf({ h: 1440 })} />);
    await waitFor(() => expect(container.querySelector('.slide-frame .slide')).not.toBeNull());
    const frame = container.querySelector('.slide-frame');
    await settledRect(() => frame.getBoundingClientRect());
    const f = frame.getBoundingClientRect(), s = frame.querySelector('.slide').getBoundingClientRect();
    expect(f.height / f.width).toBeCloseTo(1440 / 1920, 2);
    expect(s.height).toBeCloseTo(f.height, 0);
    const text = within(frame.querySelector('[data-scaled-slide]')).getByText('Low').getBoundingClientRect();
    expect(text.top).toBeGreaterThan(f.top + f.height * 1080 / 1440);
    expect(text.bottom).toBeLessThan(f.bottom);
  });

  it.each([[1440, 420], [1080, 340]])('of %i px has its click targets and rulers where it is drawn, in a window %i px high', async (h, height) => {
    const { container } = render(<Live deck={deckOf({ h })} height={height} />);
    await waitFor(() => expect(container.querySelector('.slide-frame .el-hit')).not.toBeNull());
    const frame = container.querySelector('.slide-frame');
    await settledRect(() => frame.getBoundingClientRect());
    const f = frame.getBoundingClientRect(), slideBox = frame.querySelector('.slide').getBoundingClientRect();
    expect(f.width - slideBox.width).toBeGreaterThan(20); // the frame is wider than the slide needs
    const k = slideBox.height / h;
    const hit = frame.querySelector('.el-hit').getBoundingClientRect();
    expect(hit.left - f.left).toBeCloseTo(200 * k, 0);
    expect(hit.top - f.top).toBeCloseTo(1200 * k, 0);
    expect(hit.width).toBeCloseTo(400 * k, 0);
    const tick = container.querySelector('[data-ruler-x="1000"]').getBoundingClientRect();
    expect(tick.left - f.left).toBeCloseTo(1000 * k, 0);
  });

  it('is all in a slide picture, and one of 1080 keeps its size', () => {
    for (const [size, h] of [[{ h: 1440 }, 1440], [undefined, 1080]]) {
      const { container, unmount } = render(
        <div className="stagecraft-editor" style={{ width: 384, height: 216 }}><SlidePicture slide={slide} deck={deckOf(size)} num={1} total={1} /></div>,
      );
      const box = container.querySelector('.slide').getBoundingClientRect();
      expect(box.height).toBeCloseTo(216, 0);
      expect(box.width).toBeCloseTo(1920 * 216 / h, 0);
      unmount();
    }
  });
});
