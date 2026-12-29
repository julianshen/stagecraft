// The edges of typing on the slide (review round 1): the slide changing under a draft, a draft nobody typed in,
// presses inside the field, input methods, the keyboard way in and out, and fields near the slide's edge.
import React, { useImperativeHandle } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { commands } from 'vitest/browser';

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

const table = (y = 300) => ({ id: 't', type: 'table', x: 320, y, w: 1280, h: 192, columns: ['Name', 'Owner', 'Due'], rows: [['Plan', 'Ana', 'Mon'], ['Ship', 'Bo', 'Fri']] });
const text = (y = 400) => ({ id: 'x', type: 'text', x: 400, y, w: 800, h: 200, content: 'Hello', color: '#15171C', fontSize: 48 });
const deckOf = (slides) => ({ theme: 'indigo', title: 'Deck', sections: [{ id: 'sec', name: 'Main', slides: slides.map((s) => s.id) }], slides });

const Live = React.forwardRef(function Live({ deck, width, height }, ref) {
  const history = useDeckHistory(deck);
  useImperativeHandle(ref, () => history, [history]);
  return (
    <div style={{ position: 'fixed', left: 0, top: 0, width, height }}>
      <StagecraftEditor deck={history.deck} onDeckChange={history.commit} onUndo={history.undo} onRedo={history.redo}
        canUndo={history.canUndo} canRedo={history.canRedo} style={{ height: '100%' }} />
    </div>
  );
});
let surface;
async function open(deck, { width = 1280, height = 800 } = {}) {
  const live = React.createRef();
  const view = render(<Live ref={live} deck={deck} width={width} height={height} />);
  await surface.ready();
  const frame = () => view.container.querySelector('.slide-frame').getBoundingClientRect();
  const at = (sx, sy) => { const f = frame(); const s = f.width / 1920; return { x: f.left + sx * s, y: f.top + sy * s }; };
  return { ...view, live: () => live.current, frame, at, root: () => view.container.querySelector('.stagecraft-editor') };
}
const el = (view, slide, id) => view.live().deck.slides.find((s) => s.id === slide).elements.find((e) => e.id === id);
const cellField = () => screen.queryByRole('textbox', { name: /^Cell, row/ });
const textField = () => screen.queryByRole('textbox', { name: 'Text box' });
const tableCell = (view, row, column, t = table()) => view.at(t.x + (t.w / 3) * (column + 0.5), t.y + (t.h / 3) * (row + 0.5));
const textMiddle = (view, x = text()) => view.at(x.x + x.w / 2, x.y + x.h / 2);
async function openCell(view, row, column, t) {
  // A press on a cell of the selected table opens it; the first press selects a table that was not.
  await pressAt(tableCell(view, row, column, t));
  if (!cellField()) await pressAt(tableCell(view, row, column, t));
  await waitFor(() => expect(cellField()).toHaveFocus());
}
const cover = { id: 'one', layout: 'cover', title: 'Annual plan', elements: [] };
// (On the stage a title is typed in as it is drawn, as a text box is.)
const titleField = () => screen.queryByRole('textbox', { name: 'Title' }) ?? document.querySelector('.slide-frame h1[contenteditable="true"]');
async function openTitle(view) { await pressAt(view.at(200, 860), 2); await waitFor(() => expect(titleField()).toHaveFocus()); }
async function openText(view, x) { await pressAt(textMiddle(view, x)); await pressAt(textMiddle(view, x)); await waitFor(() => expect(textField()).toHaveFocus()); }

describe.each(SURFACES)('%s', (_, given) => {
  useSurface(given);
  beforeAll(() => { surface = given; });


  it('leaves a title formatted in part when Enter writes it', async () => {
    const runs = [{ text: 'Big ' }, { text: 'news', color: '#ff0000' }];
    const view = await open(deckOf([{ ...cover, title: 'Big news', fmt: { title: { runs } } }]));
    await openTitle(view);
    await userEvent.keyboard('!{Enter}');
    await waitFor(() => expect(view.live().deck.slides[0].title).not.toBe('Big news'));
    expect(document.activeElement?.closest('.slide-frame h1') ?? null).toBeNull(); // (the stage takes the field away)
    expect(view.live().deck.slides[0].fmt.title.runs.some((r) => r.color === '#ff0000')).toBe(true);
  });
  describe('the slide changing under a draft', () => {
    it.each([
      ['a table cell', async (view) => { await openCell(view, 2, 1); }],
      ['a text box', async (view) => { await openText(view, text(600)); }],
    ])('drops %s draft instead of writing it on the slide that took its place', async (_, openField) => {
      const both = [table(), text(600)];
      const view = await open(deckOf([{ id: 'one', layout: 'blank', elements: both }, { id: 'two', layout: 'blank', elements: both }]));
      await openField(view);
      await userEvent.setup().keyboard('{Control>}a{/Control}draftA');
      const before = view.live().canUndo;
      act(() => view.live().commit((deck) => ({ ...deck, sections: [{ ...deck.sections[0], slides: ['two'] }], slides: deck.slides.filter((s) => s.id !== 'one') })));
      await waitFor(() => expect(cellField() ?? textField()).toBeNull());
      expect(el(view, 'two', 't').rows[1][1]).toBe('Bo');
      expect(el(view, 'two', 'x').content).toBe('Hello');
      // The one undo step is the slide's removal: the draft added none.
      expect(before).toBe(false);
      act(() => view.live().undo());
      expect(view.live().canUndo).toBe(false);
      expect(el(view, 'one', 't').rows[1][1]).toBe('Bo');
      expect(el(view, 'one', 'x').content).toBe('Hello');
    });
  });

  describe('a draft nobody typed in', () => {
    it('keeps a text box changed elsewhere meanwhile', async () => {
      const view = await open(deckOf([{ id: 'one', layout: 'blank', elements: [text()] }]));
      await openText(view);
      act(() => view.live().commit((deck) => ({ ...deck, slides: deck.slides.map((s) => ({ ...s, elements: s.elements.map((e) => ({ ...e, content: 'external' })) })) })));
      await pressAt(view.at(20, 20));
      expect(el(view, 'one', 'x').content).toBe('external');
    });

    it('keeps a cell changed elsewhere meanwhile', async () => {
      const view = await open(deckOf([{ id: 'one', layout: 'blank', elements: [table()] }]));
      await openCell(view, 1, 1);
      act(() => view.live().commit((deck) => ({ ...deck, slides: deck.slides.map((s) => ({ ...s, elements: s.elements.map((e) => ({ ...e, rows: [['Plan', 'Remote', 'Mon'], e.rows[1]] })) })) })));
      await pressAt(view.at(20, 20));
      expect(el(view, 'one', 't').rows[0][1]).toBe('Remote');
    });

    it('drops typing whose cell moved because a row was added above it meanwhile', async () => {
      const view = await open(deckOf([{ id: 'one', layout: 'blank', elements: [table()] }]));
      await openCell(view, 1, 1);
      await userEvent.setup().keyboard('{Control>}a{/Control}Typed');
      act(() => view.live().commit((deck) => ({ ...deck, slides: deck.slides.map((s) => ({ ...s, elements: s.elements.map((e) => ({ ...e, h: 256, rows: [['New', 'Nia', 'Tue'], ...e.rows] })) })) })));
      await pressAt(view.at(20, 20));
      expect(el(view, 'one', 't').rows).toEqual([['New', 'Nia', 'Tue'], ['Plan', 'Ana', 'Mon'], ['Ship', 'Bo', 'Fri']]);
    });
  });

  describe('presses inside the field', () => {
    it.each([
      ['a table cell', cellField, (view) => openCell(view, 1, 1)],
      ['a text box', textField, (view) => openText(view, text(600))],
    ])('leave %s field open, focused and its element selected', async (_, field, openField) => {
      const view = await open(deckOf([{ id: 'one', layout: 'blank', elements: [table(), text(600)] }]));
      await openField(view);
      const input = field();
      const box = input.getBoundingClientRect();
      await pressAt({ x: box.left + 4, y: box.top + box.height / 2 });
      expect(field()).toBe(input);
      expect(input).toHaveFocus();
      expect(surface.handles()).toBeGreaterThan(0);
    });
  });

  describe('an input method composing', () => {
    it.each([
      ['a table cell', (view) => openCell(view, 1, 1), cellField, (view) => el(view, 'one', 't').rows[0][1]],
      ['a text box', (view) => openText(view, text(600)), textField, (view) => el(view, 'one', 'x').content],
    ])('keeps %s draft until the composition ends, then the final text once', async (_, openField, field, read) => {
      const view = await open(deckOf([{ id: 'one', layout: 'blank', elements: [table(), text(600)] }]));
      await openField(view);
      const input = field();
      fireEvent.compositionStart(input);
      fireEvent.change(input, { target: { value: 'work' } });
      await pressAt(view.at(20, 20));
      expect(read(view)).not.toBe('work');
      fireEvent.change(input, { target: { value: 'worked' } });
      fireEvent.compositionEnd(input, { data: 'worked' });
      await waitFor(() => expect(read(view)).toBe('worked'));
      expect(field()).toBeNull();
    });
  });

  describe('an input method composing, and a press elsewhere', () => {
    it('holds a press on another cell until the composition ends, then writes only the cell being composed', async () => {
      const view = await open(deckOf([{ id: 'one', layout: 'blank', elements: [table()] }]));
      await openCell(view, 1, 1);
      const input = cellField();
      fireEvent.compositionStart(input);
      fireEvent.change(input, { target: { value: 'work' } });
      await pressAt(tableCell(view, 0, 0));
      expect(cellField()).toHaveAccessibleName('Cell, row 2, column 2');
      fireEvent.change(input, { target: { value: 'final' } });
      fireEvent.compositionEnd(input, { data: 'final' });
      await waitFor(() => expect(el(view, 'one', 't').rows[0][1]).toBe('final'));
      expect(el(view, 'one', 't').columns).toEqual(['Name', 'Owner', 'Due']);
    });

    it('holds a double press on another cell, too, until the composition ends', async () => {
      const view = await open(deckOf([{ id: 'one', layout: 'blank', elements: [table()] }]));
      await openCell(view, 1, 1);
      const input = cellField();
      fireEvent.compositionStart(input);
      fireEvent.change(input, { target: { value: 'work' } });
      const header = tableCell(view, 0, 0);
      await pressAt(header, 2);
      fireEvent.doubleClick(document.elementFromPoint(header.x, header.y), { clientX: header.x, clientY: header.y });
      expect(cellField()).toHaveAccessibleName('Cell, row 2, column 2');
      fireEvent.change(input, { target: { value: 'final' } });
      fireEvent.compositionEnd(input, { data: 'final' });
      await waitFor(() => expect(el(view, 'one', 't').rows[0][1]).toBe('final'));
      expect(el(view, 'one', 't').columns).toEqual(['Name', 'Owner', 'Due']);
    });

    it('forgets a composition whose field went away, so the next field writes as usual', async () => {
      const view = await open(deckOf([{ id: 'one', layout: 'blank', elements: [table(), text(600)] }]));
      await openCell(view, 1, 1);
      fireEvent.compositionStart(cellField());
      fireEvent.change(cellField(), { target: { value: 'work' } });
      act(() => view.live().commit((deck) => ({ ...deck, slides: deck.slides.map((s) => ({ ...s, elements: s.elements.filter((e) => e.id !== 't') })) })));
      await waitFor(() => expect(cellField()).toBeNull());
      await openText(view, text(600));
      await userEvent.setup().keyboard('{Control>}a{/Control}next');
      await pressAt(view.at(20, 20));
      expect(textField()).toBeNull();
      expect(el(view, 'one', 'x').content).toBe('next');
    });
  });

  describe('the keyboard way in and out', () => {
    it.each([['Enter'], ['F2']])('opens the first cell of the selected table with %s, and Escape gives focus back to the editor', async (key) => {
      const view = await open(deckOf([{ id: 'one', layout: 'blank', elements: [table()] }]));
      await pressAt(tableCell(view, 1, 1));
      await userEvent.setup().keyboard(`{${key}}`);
      await waitFor(() => expect(cellField()).toHaveFocus());
      expect(cellField()).toHaveAccessibleName('Cell, row 1, column 1');
      await userEvent.setup().keyboard('{Escape}');
      expect(document.activeElement).toBe(view.root());
      await userEvent.setup().keyboard('{Enter}');
      await waitFor(() => expect(cellField()).toHaveFocus());
    });

    it('opens the selected text box with Enter', async () => {
      const view = await open(deckOf([{ id: 'one', layout: 'blank', elements: [text()] }]));
      await pressAt(textMiddle(view));
      await userEvent.setup().keyboard('{Enter}');
      await waitFor(() => expect(textField()).toHaveFocus());
      await userEvent.setup().keyboard('{Escape}');
      expect(document.activeElement).toBe(view.root());
    });

    it('gives focus back to the editor when Tab goes past the last cell', async () => {
      const view = await open(deckOf([{ id: 'one', layout: 'blank', elements: [table()] }]));
      await openCell(view, 2, 2);
      await userEvent.setup().keyboard('{Tab}');
      expect(cellField()).toBeNull();
      expect(document.activeElement).toBe(view.root());
    });
  });

  describe('fields near the edge of the slide on a phone', () => {
    const low = table(888);
    const lowText = { ...text(880), x: 1620, w: 300 };
    it.each([
      ['the bottom-right cell', 360, 640], ['the bottom-right cell', 844, 390],
      ['a low text box', 360, 640], ['a low text box', 844, 390],
    ])('keeps %s inside the slide (%i × %i)', async (what, width, height) => {
      const view = await open(deckOf([{ id: 'one', layout: 'blank', elements: [low, lowText] }]), { width, height });
      await settledRect(() => view.frame());
      const cell = what === 'the bottom-right cell';
      // …and its element is pressable there (the hit areas follow the fitted size a moment later).
      const point = cell ? tableCell(view, 2, 2, low) : textMiddle(view, lowText);
      await waitFor(() => expect(surface.elementAt(point)).toBe(cell ? 't' : 'x'));
      if (cell) await openCell(view, 2, 2, low); else await openText(view, lowText);
      const field = cell ? cellField() : textField();
      const box = field.getBoundingClientRect();
      const frame = view.frame();
      expect(box.bottom).toBeLessThanOrEqual(frame.bottom + 0.5);
      expect(box.right).toBeLessThanOrEqual(frame.right + 0.5);
      expect(box.top).toBeGreaterThanOrEqual(frame.top - 0.5);
      expect(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)).toBe(field);
    });
  });

  describe('review: what the field is given and what it is asked', () => {
    it('leaves a cell with a line break as it was when it is opened and left without typing', async () => {
      const lined = { ...table(), rows: [['Plan', 'Q1\nTarget', 'Mon'], ['Ship', 'Bo', 'Fri']] };
      const view = await open(deckOf([{ id: 'one', layout: 'blank', elements: [lined] }]));
      await openCell(view, 1, 1, lined);
      await pressAt(view.at(20, 20));
      await waitFor(() => expect(cellField()).toBeNull());
      expect(el(view, 'one', 't').rows[0][1]).toBe('Q1\nTarget');
      expect(view.live().canUndo).toBe(false);
    });

    // Safari ends a composition before the keydown that confirms it, and that keydown is not marked composing; its
    // keyCode, 229, says the input method had it.
    it.each([['Enter'], ['Escape'], ['Tab']])('leaves %s that confirms an input method candidate to the input method', async (key) => {
      const view = await open(deckOf([{ id: 'one', layout: 'blank', elements: [table()] }]));
      await openCell(view, 1, 1);
      const input = cellField();
      fireEvent.compositionStart(input);
      fireEvent.change(input, { target: { value: '你' } });
      fireEvent.compositionEnd(input, { data: '你' });
      fireEvent.keyDown(input, { key, keyCode: 229 });
      expect(cellField()).toHaveAccessibleName('Cell, row 2, column 2');
      expect(cellField()).toHaveValue('你');
    });

    it('keeps a title open for the Enter that confirms a candidate, and commits it on the next', async () => {
      const view = await open(deckOf([cover]));
      await openTitle(view);
      const field = titleField();
      fireEvent.compositionStart(field);
      if ('value' in field) { field.value = '年度計畫'; fireEvent.input(field); } else field.textContent = '年度計畫';
      fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
      fireEvent.compositionEnd(field, { data: '年度計畫' });
      expect(titleField()).toHaveFocus();
      expect(view.live().canUndo).toBe(false);
      fireEvent.keyDown(field, { key: 'Enter' });
      await waitFor(() => expect(view.live().deck.slides[0].title).toBe('年度計畫'));
    });

    it('keeps the field open when Edit text is run from the command palette', async () => {
      const view = await open(deckOf([{ id: 'one', layout: 'blank', elements: [text()] }]));
      await pressAt(textMiddle(view));
      const user = userEvent.setup();
      await user.keyboard('{Control>}k{/Control}');
      await screen.findByRole('dialog');
      await user.keyboard('Edit text');
      await user.keyboard('{Enter}');
      await waitFor(() => expect(textField()).toHaveFocus());
      // The palette gives focus back a moment after it closes.
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(textField()).toHaveFocus();
    });
  });

  describe('a right-click or a long press in the field', () => {
    // The field's own menu (Cut, Copy, Paste, spelling) is the browser's: the editor's canvas menu stays shut and the
    // field stays open.
    it.each([
      ['a table cell', (view) => openCell(view, 1, 1), cellField],
      ['a text box', (view) => openText(view, text(600)), textField],
      ['a title', openTitle, titleField],
    ])('in %s leaves the browser its menu and keeps the field', async (_, openField, field) => {
      const view = await open(deckOf([{ ...cover, elements: [table(), text(600)] }]));
      await openField(view);
      const input = field();
      const shown = fireEvent.contextMenu(input);
      expect(shown).toBe(true);
      expect(screen.queryByRole('menu')).toBeNull();
      expect(field()).toHaveFocus();
    });
  });
});
