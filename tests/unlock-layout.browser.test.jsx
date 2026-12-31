// MOBILE U: "Unlock layout" turns a layout slide into a Blank slide whose content is ordinary elements (core
// lib/unlockLayout.js), so it looks the same and every part of it can be moved.
import React, { useImperativeHandle } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { commands } from 'vitest/browser';

import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { useDeckHistory } from '../packages/react/src/hooks/useDeckHistory.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import { settledRect } from './helpers/settled.js';
import { SURFACES, pressableOn, useSurface } from './helpers/slideSurfaces.js';
import { mismatch } from './helpers/pixels.js';

import { SAMPLE_DECK } from '../packages/core/src/data/deck.js';
import { canUnlock, unlockSlide } from '../packages/core/src/lib/unlockLayout.js';
import { buildScene } from '../packages/renderer/src/canvas/scene.js';
import { createPaintEnv, envMetrics, paintSlide } from '../packages/renderer/src/canvas/paint.js';
import { injectChromeSheets } from './helpers/chromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';

beforeAll(() => injectChromeSheets(slidesCss));
afterEach(cleanup);

const sample = (layout) => SAMPLE_DECK.slides.find((s) => s.layout === layout);
const LONG = 'A title long enough that it has to wrap onto a second line at this size';
const RUNS = [{ text: 'Say ' }, { text: 'it', fontSize: 120, color: '#ff0000', underline: true }, { text: ' louder', bold: false, italic: true }];
const inPart = (layout) => ({ ...sample(layout), id: `${layout}-runs`, title: 'Say it louder', fmt: { title: { runs: RUNS } } });
const SLIDES = [
  ...SAMPLE_DECK.slides.filter(canUnlock),
  { ...sample('cover'), id: 'cover-long', title: LONG, eyebrow: 'Board review', kicker: 'A kicker long enough to run well past the middle of the row' },
  { ...sample('thanks'), id: 'thanks-fmt', title: 'Hi', fmt: { title: { fontSize: 58, color: '#ff0000' } } },
  { ...sample('kpi'), id: 'kpi-note', title: LONG, note: 'a note that takes some of the room' },
  // More rows than a table element holds: its cells become text boxes.
  { ...sample('table'), id: 'table-tall', title: '', rows: Array.from({ length: 21 }, () => ['a', 'b', 'c']) },
  inPart('text'), inPart('thanks'),
];

describe('a slide with its layout unlocked', () => {
  const env = createPaintEnv();
  // `hide` is a box of the slide to leave out of the picture.
  function pixels(slide, dims, context, hide) {
    const ctx = Object.assign(document.createElement('canvas'), { width: dims.w, height: dims.h }).getContext('2d', { willReadFrequently: true });
    paintSlide(ctx, buildScene(slide, dims, context), env);
    if (hide) ctx.fillRect(hide.x - 2, hide.y - 2, hide.w + 4, hide.h + 4);
    return ctx.getImageData(0, 0, dims.w, dims.h).data;
  }

  it.each([1080, 1440].flatMap((h) => SLIDES.map((s) => [s.id, h, s])))('is the same picture: %s, %d high', (_, h, slide) => {
    const dims = { w: 1920, h }, context = { deck: SAMPLE_DECK, sectionName: 'Market', num: 3, total: 14, metrics: envMetrics(env) };
    const unlocked = unlockSlide(slide, { ...context, height: h }, context.metrics);
    const table = unlocked.elements.find((el) => el.type === 'table'); // drawn in a table element's own style
    expect(Boolean(table)).toBe(slide.id === sample('table').id);
    const before = pixels(slide, dims, context, table);
    expect(mismatch(before, pixels({ ...slide, layout: 'blank', bgColor: '#808080' }, dims, context, table)), 'the slide draws nothing').toBeGreaterThan(0.5);
    expect(mismatch(before, pixels(unlocked, dims, {}, table), 0)).toBe(0);
  });
});

// In the editor: Design → Unlock layout, one undo step, and then the title moves like any text box.
const coverDeck = { ...SAMPLE_DECK, sections: [{ id: 'sec', name: 'Main', slides: ['cover'] }], slides: [SAMPLE_DECK.slides.find((s) => s.id === 'cover')] };
const Live = React.forwardRef(function Live({ width, height }, ref) {
  const history = useDeckHistory(coverDeck);
  useImperativeHandle(ref, () => history, [history]);
  return (
    <div style={{ position: 'fixed', left: 0, top: 0, width, height }}>
      <StagecraftEditor deck={history.deck} onDeckChange={history.commit} onUndo={history.undo} onRedo={history.redo}
        canUndo={history.canUndo} canRedo={history.canRedo} keyboardScope="window" style={{ height: '100%' }} />
    </div>
  );
});
function openEditor(width, height) {
  const live = React.createRef();
  const view = render(<Live ref={live} width={width} height={height} />);
  return { ...view, slide: () => live.current.deck.slides[0], history: () => live.current };
}

describe.each(SURFACES)('Unlock layout in the editor, the slide %s', (_, surface) => {
  useSurface(surface);
  useDesktopPage();

  it('turns the slide into Blank with its content as elements, in one undo step', async () => {
    const view = openEditor(1440, 900);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Unlock layout' }));
    await waitFor(() => expect(view.slide().layout).toBe('blank'));
    expect(view.slide().elements.some((el) => el.type === 'text' && el.content === 'Meet Stagecraft')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Unlock layout' })).toBeNull();
    act(() => view.history().undo());
    expect(view.slide()).toEqual(coverDeck.slides[0]);
  });

  it('lets a finger move the title on a phone once the layout is unlocked', async () => {
    const view = openEditor(390, 844);
    const user = userEvent.setup();
    await user.click(within(screen.getByRole('navigation', { name: 'Editor' })).getByRole('button', { name: 'Edit' }));
    await user.click(await screen.findByRole('button', { name: 'Unlock layout' }));
    await waitFor(() => expect(view.slide().layout).toBe('blank'));
    await user.click(screen.getByRole('button', { name: 'Close Edit' }));
    const title = view.slide().elements.find((el) => el.content === 'Meet Stagecraft');
    await settledRect(() => document.querySelector('.slide-frame').getBoundingClientRect());
    const at = await pressableOn(surface, title.id, title.x + 100, title.y + title.h / 2);
    await commands.touchGesture([at, { x: at.x + 20, y: at.y - 10 }, { x: at.x + 40, y: at.y - 30 }]);
    await waitFor(() => expect(view.slide().elements.find((el) => el.id === title.id).y).toBeLessThan(title.y - 50));
  });
});
