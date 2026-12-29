// MOBILE P: on a phone, Edit is a panel docked by the slide; on a tablet it is a drawer. When the editor crosses
// between the two with Edit open, typing still in a Properties field is kept: it is committed once, as leaving
// the field would, before the field's host goes.
import React, { useImperativeHandle } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { useDeckHistory } from '../packages/react/src/hooks/useDeckHistory.js';
import { injectChromeSheets } from './helpers/chromeCss.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import { settledRect } from './helpers/settled.js';
import { SURFACES, pressAt, useSurface } from './helpers/slideSurfaces.js';

beforeAll(() => injectChromeSheets(slidesCss));
useDesktopPage();
afterEach(cleanup);

const table = { id: 't1', type: 'table', x: 320, y: 300, w: 1280, h: 192, columns: ['Name', 'Owner'], rows: [['Plan', 'Ana']] };
const deck = { theme: 'indigo', title: 'Deck', sections: [{ id: 'sec', name: 'Main', slides: ['one'] }], slides: [{ id: 'one', layout: 'blank', elements: [table] }] };

const Live = React.forwardRef(function Live({ width, height }, ref) {
  const history = useDeckHistory(deck);
  useImperativeHandle(ref, () => history, [history]);
  return (
    <div style={{ position: 'fixed', left: 0, top: 0, width, height }}>
      <StagecraftEditor deck={history.deck} onDeckChange={history.commit} onUndo={history.undo} onRedo={history.redo}
        canUndo={history.canUndo} canRedo={history.canRedo} keyboardScope="window" style={{ height: '100%' }} />
    </div>
  );
});
function open(width, height) {
  const live = React.createRef();
  const view = render(<Live ref={live} width={width} height={height} />);
  return {
    resize: (w, h) => view.rerender(<Live ref={live} width={w} height={h} />),
    root: () => view.container.querySelector('.stagecraft-editor'),
    header: () => live.current.deck.slides[0].elements[0].columns[0],
    elements: () => live.current.deck.slides[0].elements,
    history: () => live.current,
  };
}
async function selectTable(surface, view) {
  await surface.ready();
  const { left, top, width } = await settledRect(() => view.root().querySelector('.slide-frame').getBoundingClientRect());
  const middle = { x: left + width / 2, y: top + (396 * width) / 1920 };
  await waitFor(() => expect(surface.elementAt(middle)).toBe('t1'));
  await pressAt(middle);
}
const editSurface = () => screen.queryByRole('region', { name: 'Edit' }) ?? screen.queryByRole('dialog', { name: 'Edit' });

describe.each(SURFACES)('typing in Properties while the editor changes between phone and tablet, the slide %s', (_, surface) => {
  useSurface(surface);

  it.each([
    ['phone to tablet', [390, 844], [800, 900], 'medium', () => within(screen.getByRole('navigation', { name: 'Editor' })).getByRole('button', { name: 'Edit' })],
    ['tablet to phone', [800, 900], [390, 844], 'compact', () => screen.getByRole('button', { name: 'Properties' })],
  ])('keeps it from %s, as one undo step', async (_name, from, to, size, opener) => {
    const view = open(...from);
    const user = userEvent.setup();
    await selectTable(surface, view);
    await user.click(opener());
    await waitFor(() => expect(editSurface()).not.toBeNull());
    await user.click(within(editSurface()).getByRole('tab', { name: 'Properties' }));
    const cell = within(editSurface()).getByRole('textbox', { name: 'Row 1, column 1' });
    await user.clear(cell);
    await user.type(cell, 'Kept');
    expect(view.header()).toBe('Name');
    view.resize(...to);
    await waitFor(() => expect(view.root().getAttribute('data-sc-layout-size')).toBe(size));
    await waitFor(() => expect(view.header()).toBe('Kept'));
    expect(within(editSurface()).getByRole('textbox', { name: 'Row 1, column 1' })).toHaveValue('Kept');
    act(() => view.history().undo());
    expect(view.header()).toBe('Name');
  });
});

// Turning a phone (or a phone's keyboard taking height) changes the size class but not the host: the Edit panel
// and its fields stay, so typing carries on in the same field, uncommitted, and keys still go to it, not to the
// slide.
describe.each(SURFACES)('typing in Properties while a phone turns, the slide %s', (_, surface) => {
  useSurface(surface);

  it.each([
    ['to landscape', [844, 390]],
    ['to a shorter portrait', [390, 460]],
  ])('keeps the same field focused and its typing uncommitted %s', async (_name, to) => {
    const view = open(390, 844);
    const user = userEvent.setup();
    await selectTable(surface, view);
    await user.click(within(screen.getByRole('navigation', { name: 'Editor' })).getByRole('button', { name: 'Edit' }));
    await user.click(within(editSurface()).getByRole('tab', { name: 'Properties' }));
    const cell = within(editSurface()).getByRole('textbox', { name: 'Row 1, column 1' });
    await user.clear(cell);
    await user.type(cell, 'draft');
    const before = view.root().getAttribute('data-sc-layout-short');
    view.resize(...to);
    await waitFor(() => expect(view.root().getAttribute('data-sc-layout-short')).not.toBe(before));
    expect(document.activeElement).toBe(cell);
    expect(view.header()).toBe('Name');
    await user.keyboard('{Backspace}');
    expect(cell).toHaveValue('draf');
    expect(view.elements()).toHaveLength(1);
  });
});
