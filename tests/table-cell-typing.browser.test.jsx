// TABLE-EL T2: typing in a table's cells on the slide itself, as in PowerPoint, with a mouse and with a finger.
// A press on a cell of the selected table (or a double press on any table) opens a field over that cell; Enter
// goes down a row, Tab to the next cell, Escape gives the typing up, and leaving the field keeps what was typed.
import React, { useImperativeHandle } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { commands } from 'vitest/browser';

import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { useDeckHistory } from '../packages/react/src/hooks/useDeckHistory.js';
import { injectChromeSheets } from './helpers/chromeCss.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import { pressablePoint, settledRect } from './helpers/settled.js';
import { SURFACES, press, pressAt, useSurface } from './helpers/slideSurfaces.js';

beforeAll(() => injectChromeSheets(slidesCss));
useDesktopPage();
afterEach(cleanup);

const table = { id: 't1', type: 'table', x: 320, y: 300, w: 1280, h: 192, columns: ['Name', 'Owner', 'Due'], rows: [['Plan', 'Ana', 'Mon'], ['Ship', 'Bo', 'Fri']] };
const deckWith = (elements) => ({ theme: 'indigo', title: 'Deck', sections: [{ id: 'sec', name: 'Main', slides: ['one'] }], slides: [{ id: 'one', layout: 'blank', elements }] });

const Live = React.forwardRef(function Live({ deck, width, height }, ref) {
  const history = useDeckHistory(deck);
  useImperativeHandle(ref, () => history, [history]);
  return (
    <div style={{ position: 'fixed', left: 0, top: 0, width, height }}>
      <StagecraftEditor deck={history.deck} onDeckChange={history.commit} onUndo={history.undo} onRedo={history.redo}
        canUndo={history.canUndo} canRedo={history.canRedo} keyboardScope="window" style={{ height: '100%' }} />
    </div>
  );
});
let surface;
async function open({ width = 1280, height = 800 } = {}) {
  const live = React.createRef();
  const view = render(<Live ref={live} deck={deckWith([table])} width={width} height={height} />);
  await surface.ready();
  const cells = () => live.current.deck.slides[0].elements[0];
  return { ...view, cells, history: () => live.current, canvas: () => view.container.querySelector('.canvas-area') };
}
// The middle of a cell on screen, from the table's own box on the slide (row 0 is the header).
function cellPoint(view, row, column) {
  const frame = view.canvas().querySelector('.slide-frame').getBoundingClientRect();
  const scale = frame.width / 1920;
  const t = view.cells();
  const rowH = t.h / (t.rows.length + 1), colW = t.w / t.columns.length;
  return { x: frame.left + (t.x + colW * (column + 0.5)) * scale, y: frame.top + (t.y + rowH * (row + 0.5)) * scale };
}
const field = () => screen.queryByRole('textbox', { name: /^Cell, row \d+, column \d+$/ });

describe.each(SURFACES)('%s', (_, given) => {
  useSurface(given);
  beforeAll(() => { surface = given; });

  describe('typing in a table cell on the slide, with a mouse and the keyboard', () => {
    it('opens the field on a press on a cell of the selected table, and Enter keeps the text and goes down a row', async () => {
      const view = await open();
      await pressAt(cellPoint(view, 1, 1));
      expect(field()).toBeNull(); // the first press selects the table
      await pressAt(cellPoint(view, 1, 1));
      const input = await waitFor(() => { const node = field(); expect(node).not.toBeNull(); return node; });
      expect(input).toHaveFocus();
      expect(input).toHaveAccessibleName('Cell, row 2, column 2');
      expect(input).toHaveValue('Ana');
      await userEvent.setup().keyboard('{Control>}a{/Control}Lee{Enter}');
      expect(view.cells().rows[0]).toEqual(['Plan', 'Lee', 'Mon']);
      expect(field()).toHaveAccessibleName('Cell, row 3, column 2');
      expect(field()).toHaveValue('Bo');
      expect(field()).toHaveFocus();
    });

    it('goes cell to cell with Tab and back with Shift+Tab, keeping each, as one undo step per cell', async () => {
      const view = await open();
      await pressAt(cellPoint(view, 0, 0));
      await pressAt(cellPoint(view, 0, 0));
      const keys = userEvent.setup();
      await waitFor(() => expect(field()).toHaveFocus());
      await keys.keyboard('{Control>}a{/Control}Task{Tab}');
      expect(field()).toHaveAccessibleName('Cell, row 1, column 2');
      await keys.keyboard('{Control>}a{/Control}Lead{Shift>}{Tab}{/Shift}');
      expect(field()).toHaveAccessibleName('Cell, row 1, column 1');
      expect(field()).toHaveValue('Task');
      await keys.keyboard('{Escape}');
      expect(field()).toBeNull();
      expect(view.cells().columns).toEqual(['Task', 'Lead', 'Due']);
      act(() => view.history().undo());
      expect(view.cells().columns).toEqual(['Task', 'Owner', 'Due']);
      act(() => view.history().undo());
      expect(view.cells().columns).toEqual(['Name', 'Owner', 'Due']);
    });

    it('gives the typing up on Escape, and keeps the table selected', async () => {
      const view = await open();
      await pressAt(cellPoint(view, 2, 2));
      await pressAt(cellPoint(view, 2, 2));
      await waitFor(() => expect(field()).toHaveFocus());
      await userEvent.setup().keyboard('{Control>}a{/Control}Never{Escape}');
      expect(field()).toBeNull();
      expect(view.cells().rows[1][2]).toBe('Fri');
      expect(surface.handles()).toBeGreaterThan(0);
    });

    it('keeps what was typed when the field is left by a press elsewhere', async () => {
      const view = await open();
      await pressAt(cellPoint(view, 1, 0));
      await pressAt(cellPoint(view, 1, 0));
      await waitFor(() => expect(field()).toHaveFocus());
      await userEvent.setup().keyboard('{Control>}a{/Control}Draft');
      const frame = view.canvas().querySelector('.slide-frame').getBoundingClientRect();
      await pressAt({ x: frame.left + 10, y: frame.top + 10 });
      expect(field()).toBeNull();
      expect(view.cells().rows[0][0]).toBe('Draft');
    });

    it('opens the field on a double press on a table that was not selected', async () => {
      const view = await open();
      const point = cellPoint(view, 2, 0);
      await pressAt(point, 2);
      await waitFor(() => expect(field()).toHaveAccessibleName('Cell, row 3, column 1'));
    });

    it('does not open the field when the selected table is dragged', async () => {
      const view = await open();
      const start = cellPoint(view, 1, 1);
      await pressAt(start);
      const target = document.elementFromPoint(start.x, start.y);
      await userEvent.setup().pointer([
        { keys: '[MouseLeft>]', target, coords: { clientX: start.x, clientY: start.y } },
        { target, coords: { clientX: start.x + 40, clientY: start.y + 20 } },
        { keys: '[/MouseLeft]', target, coords: { clientX: start.x + 40, clientY: start.y + 20 } },
      ]);
      expect(field()).toBeNull();
      expect(view.cells().x).not.toBe(320);
    });
  });

  describe('typing in a table cell as it is drawn', () => {
    const openCell = async (view, row, column) => {
      await pressAt(cellPoint(view, row, column), 2);
      await waitFor(() => expect(field()).toHaveFocus());
      return field();
    };
    const drawnCell = () => document.querySelector('.slide-text-cell').getBoundingClientRect();

    it('puts the caret where the cell is pressed, over the cell alone', async () => {
      const view = await open();
      const input = await openCell(view, 1, 1);
      expect(input.closest('.slide-text-editor')).not.toBeNull();
      expect(input.selectionStart).toBe(3); // pressed in the middle of the cell, past its word
      expect(input.selectionEnd).toBe(3);
      const scale = view.canvas().querySelector('.slide-frame').getBoundingClientRect().width / 1920, box = drawnCell(), at = cellPoint(view, 1, 1);
      expect(box.width).toBeCloseTo((table.w / 3) * scale, 0);
      expect(box.height).toBeCloseTo(64 * scale, 0);
      expect(box.left + box.width / 2).toBeCloseTo(at.x, 0);
      expect(box.top + box.height / 2).toBeCloseTo(at.y, 0);
    });

    it('selects the text of a cell that Tab goes to, and goes to it with one press of Tab', async () => {
      const view = await open();
      await openCell(view, 1, 0);
      await press('{Tab}');
      expect([field().selectionStart, field().selectionEnd]).toEqual([0, 3]);
      await press('Lee{Tab}{Escape}');
      expect(view.cells().rows[0]).toEqual(['Plan', 'Lee', 'Mon']);
    });

    it('formats what is selected in it, keeps that through typing, and takes it back with undo', async () => {
      const view = await open();
      const input = await openCell(view, 1, 0);
      input.setSelectionRange(0, 2);
      await press('{Control>}b{/Control}');
      input.setSelectionRange(4, 4);
      await press(' B{Enter}');
      expect(view.cells().rows[0][0]).toBe('Plan B');
      expect(view.cells().fmt).toEqual({ 'rows.0.0': { runs: [{ text: 'Pl', bold: true }, { text: 'an B' }] } });
      act(() => view.history().undo());
      expect(view.cells()).toEqual(table);
    });

    it('shows the header bold in the format bar, and takes it off', async () => {
      const view = await open();
      await openCell(view, 0, 0);
      await press('{Control>}a{/Control}');
      const bold = await screen.findByRole('button', { name: /^Bold/, pressed: true });
      await userEvent.setup().click(bold);
      await press('{Enter}');
      expect(view.cells().fmt).toEqual({ 'columns.0': { runs: [{ text: 'Name', bold: false }] } });
    });

    it('grows over the cells beside it when the line is longer, and keeps one line of what is pasted', async () => {
      const view = await open();
      const input = await openCell(view, 1, 0);
      const { width, height } = drawnCell();
      await userEvent.setup().paste(' and\nmany more words than a cell of this width has room for');
      expect(input).toHaveValue('Plan and many more words than a cell of this width has room for');
      expect(drawnCell().width).toBeGreaterThan(width + 50);
      expect(drawnCell().height).toBeCloseTo(height, 0);
      await press('{Enter}');
      expect(view.cells().rows[0][0]).toBe('Plan and many more words than a cell of this width has room for');
    });

    it('leaves a cell with a line break as it is when nothing is typed', async () => {
      const view = await open();
      act(() => view.history().commit((deck) => ({ ...deck, slides: [{ ...deck.slides[0], elements: [{ ...table, columns: ['a\nb', 'Owner', 'Due'] }] }] })));
      expect(await openCell(view, 0, 0)).toHaveValue('a b');
      await press('{Enter}');
      expect(view.cells().columns[0]).toBe('a\nb');
    });

    it('goes on in the plain field when text from right to left is typed, with its formatting', async () => {
      const view = await open();
      const input = await openCell(view, 1, 1);
      input.setSelectionRange(0, 3);
      await press('{Control>}i{/Control}');
      input.setSelectionRange(3, 3);
      await userEvent.setup().paste(' א');
      await waitFor(() => expect(field().tagName).toBe('INPUT'));
      expect(field()).toHaveFocus();
      expect(field()).toHaveValue('Ana א');
      await press('{Enter}');
      expect(view.cells().rows[0][1]).toBe('Ana א');
      expect(view.cells().fmt).toEqual({ 'rows.0.1': { italic: true } });
    });

    it('closes, writing nothing, when its row goes', async () => {
      const view = await open();
      await openCell(view, 1, 0);
      await press('X');
      act(() => view.history().commit((deck) => ({ ...deck, slides: [{ ...deck.slides[0], elements: [{ ...table, rows: [table.rows[1]] }] }] })));
      await waitFor(() => expect(field()).toBeNull());
      expect(view.cells().rows).toEqual([table.rows[1]]);
    });
  });

  describe('typing in a table cell on a phone', () => {
    it('keeps the formatting of a cell', async () => {
      const view = await open({ width: 390, height: 844 });
      const fmt = { 'rows.0.1': { runs: [{ text: 'A', bold: true }, { text: 'na' }] } };
      act(() => view.history().commit((deck) => ({ ...deck, slides: [{ ...deck.slides[0], elements: [{ ...table, fmt }] }] })));
      await settledRect(() => view.canvas().querySelector('.slide-frame').getBoundingClientRect());
      const point = await pressablePoint(() => cellPoint(view, 1, 1), () => surface.elementAt(cellPoint(view, 1, 1)) === 't1');
      await commands.touchGesture([point]);
      await waitFor(() => expect(surface.handles()).toBeGreaterThan(0));
      await commands.touchGesture([point]);
      await waitFor(() => expect(field()).toHaveFocus());
      field().setSelectionRange(3, 3);
      await userEvent.setup().keyboard('!');
      await press('{Enter}');
      expect(view.cells().fmt).toEqual({ 'rows.0.1': { runs: [{ text: 'A', bold: true }, { text: 'na!' }] } });
    });


    it('opens the field on a tap on the selected table, 16 px and large enough to type in, with no sheet over it', async () => {
      const view = await open({ width: 390, height: 844 });
      await settledRect(() => view.canvas().querySelector('.slide-frame').getBoundingClientRect());
      const point = await pressablePoint(() => cellPoint(view, 1, 1), () => surface.elementAt(cellPoint(view, 1, 1)) === 't1');
      await commands.touchGesture([point]);
      // The second tap is on the selected table: it is pressed once the first tap's selection is drawn.
      await waitFor(() => expect(surface.handles()).toBeGreaterThan(0));
      await commands.touchGesture([point]);
      const input = await waitFor(() => { const node = field(); expect(node).not.toBeNull(); return node; });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(input).toHaveFocus();
      expect(parseFloat(getComputedStyle(input).fontSize)).toBeGreaterThanOrEqual(16);
      const box = input.getBoundingClientRect();
      expect(box.height).toBeGreaterThanOrEqual(36);
      expect(box.width).toBeGreaterThanOrEqual(120);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(390);
      await userEvent.setup().keyboard('{Control>}a{/Control}Kim{Enter}');
      expect(view.cells().rows[0][1]).toBe('Kim');
    });
  });
});
