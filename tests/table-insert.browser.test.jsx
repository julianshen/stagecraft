// TABLE-EL acceptance, in a real browser: picking a size in the toolbar's table grid puts a table on the slide
// being edited, with a mouse, the keyboard and a finger, and the table is then edited and resized there.
import React, { useImperativeHandle } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { commands } from 'vitest/browser';

import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { useDeckHistory } from '../packages/react/src/hooks/useDeckHistory.js';
import { isValidElement } from '@stagecraft/core/lib/deckUtils.js';
import { injectChromeSheets, parkPointer } from './helpers/chromeCss.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import { settledRect } from './helpers/settled.js';
import { SURFACES, pressAt, useSurface } from './helpers/slideSurfaces.js';

beforeAll(() => injectChromeSheets(slidesCss));
// A desktop-sized page: the whole toolbar is on screen, as it is for a user.
useDesktopPage();
beforeEach(parkPointer);
afterEach(() => { cleanup(); vi.useRealTimers(); });

const slide = (id) => ({ id, layout: 'text', title: `Slide ${id}`, body: 'Body' });
const deckOf = (ids) => ({ theme: 'indigo', title: 'Deck', sections: [{ id: 'sec', name: 'Main', slides: ids }], slides: ids.map(slide) });

const Live = React.forwardRef(function Live({ deck }, ref) {
  const history = useDeckHistory(deck);
  useImperativeHandle(ref, () => history, [history]);
  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      <StagecraftEditor deck={history.deck} onDeckChange={history.commit} onUndo={history.undo} onRedo={history.redo}
        canUndo={history.canUndo} canRedo={history.canRedo} keyboardScope="window" style={{ height: '100%' }} />
    </div>
  );
});
function open(ids = ['one', 'two', 'three']) {
  const live = React.createRef();
  const view = render(<Live ref={live} deck={deckOf(ids)} />);
  const deck = () => live.current.deck;
  return {
    ...view, deck,
    slide: (id) => deck().slides.find((s) => s.id === id),
    tables: (id) => (deck().slides.find((s) => s.id === id).elements || []).filter((el) => el.type === 'table'),
    undo: () => act(() => live.current.undo()),
    thumb: (id) => view.container.querySelector(`button.thumb[data-sid="${id}"]`),
    canvas: () => view.container.querySelector('.canvas-area'),
  };
}
// What a drawing of the slide says: its text as HTML, its label on canvas.
const shown = (part) => part.textContent + [...part.querySelectorAll('[role="img"]')].map((node) => node.getAttribute('aria-label')).join();
const user = () => userEvent.setup();
const cellName = (columns, rows) => `${columns} column${columns === 1 ? '' : 's'} by ${rows} row${rows === 1 ? '' : 's'}`;
const centre = (node) => { const box = node.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; };
const expectInserted = (view, id, columns, rows) => {
  expect(view.deck().slides.map((s) => s.id)).toEqual(['one', 'two', 'three']);
  const [table, ...more] = view.tables(id);
  expect(more).toEqual([]);
  expect(table.columns).toHaveLength(columns);
  expect(table.rows).toHaveLength(rows - 1);
  expect(isValidElement(table)).toBe(true);
  expect(table.x).toBeGreaterThanOrEqual(0);
  expect(table.x + table.w).toBeLessThanOrEqual(1920);
  expect(table.y + table.h).toBeLessThanOrEqual(1080);
  for (const other of ['one', 'two', 'three'].filter((s) => s !== id)) expect(view.tables(other)).toEqual([]);
  return table;
};

describe.each(SURFACES)('inserting a table from the toolbar, the slide %s', (_, surface) => {
  useSurface(surface);

  it('with a mouse, on the second slide, while the pen tool is on', async () => {
    const view = open();
    const pointer = user();
    await pointer.click(view.thumb('two'));
    await pointer.click(screen.getByTitle(/^Pen/));
    await pointer.click(screen.getByTitle('Add table'));
    await pointer.click(await screen.findByRole('gridcell', { name: cellName(4, 3) }));

    expectInserted(view, 'two', 4, 3);
    expect(view.thumb('two').className).toContain('active');
    // Back on the Select tool: the table is selected, with resize handles and no rotate knob.
    await surface.ready();
    await waitFor(() => expect(surface.handles()).toBe(8));
    if (!surface.canvas) {
      // Drawn on the slide and in its thumbnail, and nowhere else.
      expect(within(view.canvas()).getAllByRole('columnheader')).toHaveLength(4);
      expect(within(view.thumb('two')).getAllByRole('columnheader')).toHaveLength(4);
      expect(within(view.thumb('one')).queryByRole('table')).toBeNull();
    }
    expect(screen.getByRole('tab', { name: 'Properties' })).toHaveAttribute('aria-selected', 'true');
  });

  it('with the keyboard', async () => {
    const view = open();
    const keys = user();
    await keys.click(view.thumb('three'));
    screen.getByTitle('Add table').focus();
    await keys.keyboard('{Enter}');
    await screen.findByRole('gridcell', { name: cellName(1, 1) });
    await keys.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}{ArrowDown}{ArrowDown}{Enter}');
    await waitFor(() => expectInserted(view, 'three', 4, 3));
  });

  it('with a finger dragged across the grid', async () => {
    const view = open();
    await user().click(view.thumb('two'));
    await user().click(screen.getByTitle('Add table'));
    await screen.findByRole('gridcell', { name: cellName(1, 1) });
    const at = (columns, rows) => centre(screen.getByRole('gridcell', { name: cellName(columns, rows) }));
    await commands.touchGesture([at(1, 1), at(2, 2), at(4, 3)]);
    await waitFor(() => expectInserted(view, 'two', 4, 3));
    expect(screen.queryByRole('grid', { name: 'Insert table size' })).toBeNull();
  });

  it('adds a second table without touching the first', async () => {
    const view = open();
    const pointer = user();
    for (const size of [[2, 2], [3, 1]]) {
      await pointer.click(screen.getByTitle('Add table'));
      await pointer.click(await screen.findByRole('gridcell', { name: cellName(...size) }));
    }
    const tables = view.tables('one');
    expect(tables.map((t) => [t.columns.length, t.rows.length])).toEqual([[2, 1], [3, 0]]);
    expect(new Set(tables.map((t) => t.id)).size).toBe(2);
    view.undo();
    expect(view.tables('one')).toHaveLength(1);
    view.undo();
    expect(view.tables('one')).toHaveLength(0);
  });
});

describe.each(SURFACES)('a table on the slide %s', (_, surface) => {
  useSurface(surface);

  async function inserted(columns = 3, rows = 2) {
    const view = open();
    await surface.ready();
    const pointer = user();
    await pointer.click(screen.getByTitle('Add table'));
    await pointer.click(await screen.findByRole('gridcell', { name: cellName(columns, rows) }));
    return { view, pointer };
  }

  it('shows what is typed into a Properties cell on the canvas and in the thumbnail', async () => {
    const { view, pointer } = await inserted();
    await pointer.click(screen.getByRole('textbox', { name: 'Row 1, column 1' }));
    await pointer.keyboard('Region{Tab}North');
    await pointer.tab();
    const [table] = view.tables('one');
    expect(table.columns[0]).toBe('Region');
    expect(table.columns[1]).toBe('North');
    expect(shown(view.canvas())).toMatch(/Region\W*North/);
    expect(shown(view.thumb('one'))).toMatch(/Region\W*North/);
  });

  it('keeps what was being typed in a cell when the empty slide is clicked', async () => {
    const { view, pointer } = await inserted();
    await pointer.click(screen.getByRole('textbox', { name: 'Row 2, column 2' }));
    await pointer.keyboard('typed');
    expect(view.tables('one')[0].rows[0][1]).toBe('');
    const box = view.canvas().querySelector('.slide-frame').getBoundingClientRect();
    await pressAt({ x: box.left + 6, y: box.top + 6 });
    await waitFor(() => expect(surface.handles()).toBe(0));
    expect(view.tables('one')[0].rows[0][1]).toBe('typed');
    await waitFor(() => expect(shown(view.canvas())).toContain('typed'));
  });

  it('cannot be dragged smaller than a track per column and row', async () => {
    const { view } = await inserted(3, 2);
    const before = view.tables('one')[0];
    const frame = await settledRect(() => view.canvas().querySelector('.slide-frame').getBoundingClientRect());
    const k = frame.width / 1920;
    const from = { x: frame.left + (before.x + before.w) * k, y: frame.top + (before.y + before.h) * k };
    await waitFor(() => expect(surface.handles()).toBe(8));
    fireEvent.pointerDown(document.elementFromPoint(from.x, from.y), { clientX: from.x, clientY: from.y, pointerId: 1, button: 0 });
    fireEvent.pointerMove(window, { clientX: from.x - 4000, clientY: from.y - 4000, pointerId: 1 });
    fireEvent.pointerUp(window, { clientX: from.x - 4000, clientY: from.y - 4000, pointerId: 1 });
    const after = view.tables('one')[0];
    expect([after.w, after.h]).toEqual([72, 48]);
    expect([after.x, after.y]).toEqual([before.x, before.y]);
    expect(isValidElement(after)).toBe(true);
  });

  it('moves with the arrow keys and is deleted with Delete; undo brings back the table as it was inserted', async () => {
    // A nudge and a delete in the same instant are one burst, so one undo step; the insert is always its own.
    vi.useFakeTimers({ toFake: ['Date'] });
    const { view } = await inserted();
    const before = view.tables('one')[0];
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    expect(view.tables('one')[0].x).toBeGreaterThan(before.x);
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(view.tables('one')).toEqual([]);
    expect(view.slide('one')).toMatchObject({ title: 'Slide one', body: 'Body' });
    view.undo();
    expect(view.tables('one')).toEqual([before]);
    view.undo();
    expect(view.tables('one')).toEqual([]);
  });
});
