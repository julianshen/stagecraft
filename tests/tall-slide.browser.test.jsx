// A slide taller than 1080 (an imported 4:3 deck) in a window too low for it: what lies over it is where it is drawn.
import React from 'react';
import { afterEach, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import '@stagecraft/react/styles.css';
import { StagecraftEditor } from '@stagecraft/react';
import { useDeckHistory } from '@stagecraft/react/hooks/useDeckHistory.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import { settledRect } from './helpers/settled.js';
import { elementAt, slidePoint, stageReady } from './helpers/slideStage.js';

useDesktopPage();
afterEach(cleanup);

function Live({ deck, height }) {
  const history = useDeckHistory(deck);
  return <div style={{ width: 1440, height }}><StagecraftEditor deck={history.deck} onDeckChange={history.commit} /></div>;
}

it.each([[1440, 420], [1080, 340]])('a slide of %i px has its elements and rulers in one place, in a window %i px high', async (h, height) => {
  const box = { id: 'low', type: 'rect', x: 200, y: h - 240, w: 400, h: 200, fill: '#ff0000' };
  const { container } = render(<Live height={height} deck={{ theme: 'indigo', title: 'Deck', size: { h }, sections: [{ id: 'sec', name: 'Main', slides: ['one'] }], slides: [{ id: 'one', layout: 'blank', elements: [box] }] }} />);
  await stageReady();
  const f = await settledRect(() => container.querySelector('.slide-frame').getBoundingClientRect());
  const k = f.height / h;
  expect(f.width - 1920 * k).toBeGreaterThan(20); // the frame is wider than the slide needs
  const at = (x, y) => elementAt(slidePoint(x, y, { w: 1920, h }));
  expect([at(210, h - 230), at(590, h - 50), at(180, h - 100), at(620, h - 100)]).toEqual(['low', 'low', null, null]);
  const tick = container.querySelector('[data-ruler-x="1000"]').getBoundingClientRect();
  expect(tick.left - f.left).toBeCloseTo(1000 * k, 0);
});
