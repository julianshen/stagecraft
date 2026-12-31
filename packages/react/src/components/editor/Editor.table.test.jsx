// The table size picker inserts a table onto the current slide (TABLE-EL), and its cells are edited in Properties.
import React, { useImperativeHandle } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import Editor from './Editor.jsx';
import { useDeckHistory } from '../../hooks/useDeckHistory.js';
import { isValidElement } from '@stagecraft/core/lib/deckUtils.js';

vi.mock('./SlideSurface.jsx', () => import('../../../../../tests/helpers/domSurface.jsx')); // jsdom has no canvas to edit on

const origRO = globalThis.ResizeObserver;
beforeAll(() => { globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }; });
afterAll(() => { globalThis.ResizeObserver = origRO; });
// Every edit in a test lands in the same instant, so only isolated commits make separate undo steps.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(0); });
afterEach(() => vi.useRealTimers());

const deckOf = (slides) => ({ theme: 'indigo', title: 'D', sections: [{ id: 's', name: 'S', slides: slides.map((slide) => slide.id) }], slides });
const textSlide = (id, elements = []) => ({ id, layout: 'text', title: id, body: '', elements });

const Live = React.forwardRef(function Live({ deck, layoutVariant = 'standard' }, ref) {
  const history = useDeckHistory(deck);
  useImperativeHandle(ref, () => history, [history]);
  return (
    <Editor deck={history.deck} onDeckChange={history.commit} accent="indigo" layoutVariant={layoutVariant}
      density="comfortable" onPresent={() => {}} onOpenExport={() => {}} onUndo={history.undo} onRedo={history.redo}
      canUndo={history.canUndo} canRedo={history.canRedo} />
  );
});
function open(deck, props) {
  const live = React.createRef();
  const view = render(<Live ref={live} deck={deck} {...props} />);
  return { ...view, deck: () => live.current.deck, undo: () => act(() => live.current.undo()), canUndo: () => live.current.canUndo };
}
const pick = (columns, rows) => {
  fireEvent.click(screen.getByTitle('Add table'));
  fireEvent.click(screen.getByRole('gridcell', { name: `${columns} column${columns === 1 ? '' : 's'} by ${rows} row${rows === 1 ? '' : 's'}` }));
};
const tablesOn = (slide) => (slide.elements || []).filter((el) => el.type === 'table');
const cell = (row, column) => screen.getByRole('textbox', { name: `Row ${row}, column ${column}` });
const type = (input, value) => { fireEvent.focus(input); fireEvent.change(input, { target: { value } }); };

describe('picking a table size', () => {
  it('puts a table of that size on the current slide and adds no slide', () => {
    const view = open(deckOf([textSlide('one'), textSlide('two')]));
    pick(4, 3);
    const { slides } = view.deck();
    expect(slides.map((slide) => slide.id)).toEqual(['one', 'two']);
    const [table] = tablesOn(slides[0]);
    expect(table.columns).toEqual(['', '', '', '']);
    expect(table.rows).toEqual([['', '', '', ''], ['', '', '', '']]);
    expect(isValidElement(table)).toBe(true);
    expect(tablesOn(slides[1])).toEqual([]);
  });

  it('keeps the slide\'s own content and elements, with the table on top', () => {
    const rect = { id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#aabbcc' };
    const view = open(deckOf([{ ...textSlide('one', [rect]), body: 'Kept' }]));
    pick(2, 2);
    const [slide] = view.deck().slides;
    expect(slide).toMatchObject({ layout: 'text', title: 'one', body: 'Kept' });
    expect(slide.elements.map((el) => el.type)).toEqual(['rect', 'table']);
    expect(slide.elements[0]).toEqual(rect);
  });

  it('selects the new table and shows its Properties', () => {
    const { container } = open(deckOf([textSlide('one')]));
    pick(2, 2);
    expect(container.querySelectorAll('.sel-handle').length).toBeGreaterThan(0);
    expect(screen.getByRole('tab', { name: 'Properties' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Table element' })).toBeTruthy();
    expect(cell(1, 1)).toBeTruthy();
  });

  it('returns to the Select tool when a shape tool was active, so the table can be moved at once', () => {
    const { container } = open(deckOf([textSlide('one')]));
    fireEvent.click(screen.getByTitle('Shapes'));
    fireEvent.click(screen.getAllByRole('menuitemradio')[0]);
    // A draw tool is on: elements take no presses and show no selection frame.
    expect(container.querySelector('.elements-overlay').style.cursor).toBe('crosshair');
    pick(2, 2);
    expect(container.querySelector('.elements-overlay').style.cursor).toBe('');
    expect(container.querySelectorAll('.el-hit')).toHaveLength(1);
    expect(container.querySelectorAll('.sel-handle').length).toBeGreaterThan(0);
  });

  it('is one undo step of its own, even right after another edit', () => {
    const view = open(deckOf([textSlide('one')]));
    fireEvent.click(screen.getByTitle('Text box'));
    pick(2, 2);
    expect(view.deck().slides[0].elements.map((el) => el.type)).toEqual(['text', 'table']);
    view.undo();
    expect(view.deck().slides[0].elements.map((el) => el.type)).toEqual(['text']);
  });

  it('cannot be opened when the deck has no slide', () => {
    open(deckOf([]));
    expect(screen.getByTitle('Add table').disabled).toBe(true);
  });

  it('shows Properties for the table in the left-only layout, which has no inspector of its own', () => {
    open(deckOf([textSlide('one')]), { layoutVariant: 'left-only' });
    expect(screen.queryByRole('tab', { name: 'Props' })).toBeNull();
    pick(2, 2);
    expect(screen.getByRole('tab', { name: 'Props' }).getAttribute('aria-selected')).toBe('true');
    expect(cell(1, 1)).toBeTruthy();
  });

  it('shows Properties, not Design, when a table already on the slide is selected in the left-only layout', () => {
    const stored = { id: 't', type: 'table', x: 104, y: 104, w: 480, h: 192, columns: ['A', 'B'], rows: [['1', '2']] };
    const { container } = open(deckOf([textSlide('one', [stored])]), { layoutVariant: 'left-only' });
    fireEvent(container.querySelector('.el-hit'), new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 0, clientY: 0 }));
    fireEvent(window, new MouseEvent('pointerup', { bubbles: true }));
    expect(screen.getByRole('tab', { name: 'Props' }).getAttribute('aria-selected')).toBe('true');
    expect(cell(1, 1).value).toBe('A');
  });

  it('switches the floating inspector to Properties', () => {
    open(deckOf([textSlide('one')]), { layoutVariant: 'floating' });
    pick(2, 2);
    expect(screen.getByRole('tab', { name: 'Props' }).getAttribute('aria-selected')).toBe('true');
  });
});

describe('a selected table', () => {
  const start = () => { const view = open(deckOf([textSlide('one')])); pick(3, 3); return view; };
  const table = (view) => tablesOn(view.deck().slides[0])[0];

  it('offers no rotation, opacity, fill, stroke or shadow', () => {
    const { container } = start();
    const props = screen.getByRole('tabpanel');
    for (const label of ['ANGLE', 'OPACITY']) expect(within(props).queryByText(label)).toBeNull();
    for (const title of ['Fill', 'Stroke', 'Shadow', 'Gradient']) expect(within(props).queryByRole('heading', { name: title })).toBeNull();
    expect(container.querySelector('.rotate-handle')).toBeNull();
    expect(within(props).getByText('POS')).toBeTruthy();
    expect(within(props).getByText('SIZE')).toBeTruthy();
  });

  it('names every cell field by its row and column', () => {
    start();
    expect(screen.getAllByRole('textbox', { name: /^Row \d+, column \d+$/ })).toHaveLength(9);
    expect(cell(1, 1)).not.toBe(cell(2, 1));
  });

  it('commits a cell when it loses focus, as one undo step per cell', () => {
    const view = start();
    type(cell(1, 1), 'Region');
    expect(table(view).columns[0]).toBe('');
    fireEvent.blur(cell(1, 1));
    type(cell(2, 3), '12');
    fireEvent.blur(cell(2, 3));
    expect(table(view).columns[0]).toBe('Region');
    expect(table(view).rows[0][2]).toBe('12');
    view.undo();
    expect(table(view).rows[0][2]).toBe('');
    expect(table(view).columns[0]).toBe('Region');
    view.undo();
    expect(table(view).columns[0]).toBe('');
    view.undo();
    expect(tablesOn(view.deck().slides[0])).toEqual([]);
  });

  it('commits on Enter and gives the draft up on Escape', () => {
    const view = start();
    type(cell(1, 1), 'Kept');
    fireEvent.keyDown(cell(1, 1), { key: 'Enter' });
    expect(table(view).columns[0]).toBe('Kept');
    type(cell(1, 2), 'Dropped');
    fireEvent.keyDown(cell(1, 2), { key: 'Escape' });
    fireEvent.blur(cell(1, 2));
    expect(table(view).columns[1]).toBe('');
    expect(cell(1, 2).value).toBe('');
  });

  it('does not commit Enter while an input method is composing', () => {
    const view = start();
    type(cell(1, 1), 'に');
    fireEvent.keyDown(cell(1, 1), { key: 'Enter', isComposing: true });
    expect(table(view).columns[0]).toBe('');
  });

  it('records nothing for a cell typed in and put back as it was', () => {
    const view = start();
    type(cell(1, 1), 'x');
    type(cell(1, 1), '');
    fireEvent.blur(cell(1, 1));
    view.undo();
    expect(tablesOn(view.deck().slides[0])).toEqual([]);
  });

  describe('while an input method is composing', () => {
    const compose = (input, preedit) => { fireEvent.focus(input); fireEvent.compositionStart(input); fireEvent.change(input, { target: { value: preedit } }); };
    const finish = (input, text) => { fireEvent.change(input, { target: { value: text } }); fireEvent.compositionEnd(input); };

    it('saves nothing when the field loses focus, then the finished text once', () => {
      const view = start();
      compose(cell(1, 1), 'に');
      fireEvent.blur(cell(1, 1));
      expect(table(view).columns[0]).toBe('');
      finish(cell(1, 1), '日本');
      expect(table(view).columns[0]).toBe('日本');
      view.undo();
      expect(table(view).columns[0]).toBe('');
      view.undo();
      expect(tablesOn(view.deck().slides[0])).toEqual([]);
    });

    it('saves nothing for a press outside until the composition ends', () => {
      const view = start();
      compose(cell(1, 1), 'に');
      fireEvent.pointerDown(document.body);
      expect(table(view).columns[0]).toBe('');
      finish(cell(1, 1), '日本');
      expect(table(view).columns[0]).toBe('日本');
    });

    it('keeps the table selected through a press on the slide, so the finished text has a field to arrive in', () => {
      const view = start();
      cell(1, 1).focus();
      compose(cell(1, 1), 'に');
      const overlay = view.container.querySelector('.elements-overlay');
      fireEvent(overlay, new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 1, clientY: 1 }));
      fireEvent(window, new MouseEvent('pointerup', { bubbles: true, clientX: 1, clientY: 1 }));
      expect(table(view).columns[0]).toBe('');
      finish(cell(1, 1), '日本');
      expect(table(view).columns[0]).toBe('日本');
      view.undo();
      expect(table(view).columns[0]).toBe('');
      // With the composition over, the next press deselects as usual.
      fireEvent(overlay, new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 1, clientY: 1 }));
      fireEvent(window, new MouseEvent('pointerup', { bubbles: true, clientX: 1, clientY: 1 }));
      expect(view.container.querySelectorAll('.sel-handle')).toHaveLength(0);
    });

    it('keeps the field through a click on an inspector tab, then lets the next click through', () => {
      const view = start();
      cell(1, 1).focus();
      compose(cell(1, 1), 'に');
      const design = screen.getByRole('tab', { name: 'Design' });
      // A click made with a pointer carries a click count; one made with the keyboard carries none.
      const pointerClick = () => { fireEvent.pointerDown(design); fireEvent.pointerUp(design); return fireEvent.click(design, { detail: 1 }); };
      expect(pointerClick()).toBe(false);
      expect(screen.getByRole('tab', { name: 'Properties' }).getAttribute('aria-selected')).toBe('true');
      expect(table(view).columns[0]).toBe('');
      finish(cell(1, 1), '日本');
      expect(table(view).columns[0]).toBe('日本');
      expect(pointerClick()).toBe(true);
      expect(design.getAttribute('aria-selected')).toBe('true');
    });

    it('lets a keyboard activation through after a press that was cancelled and never became a click', () => {
      const view = start();
      cell(1, 1).focus();
      compose(cell(1, 1), 'に');
      const design = screen.getByRole('tab', { name: 'Design' });
      fireEvent.pointerDown(design, { pointerId: 7 });
      fireEvent.pointerCancel(design, { pointerId: 7 });
      finish(cell(1, 1), '日本');
      expect(table(view).columns[0]).toBe('日本');
      design.focus();
      expect(fireEvent.click(design, { detail: 0 })).toBe(true);
      expect(design.getAttribute('aria-selected')).toBe('true');
    });

    it('never holds back a keyboard activation, even straight after the press that ended a composition', () => {
      start();
      cell(1, 1).focus();
      compose(cell(1, 1), 'に');
      const design = screen.getByRole('tab', { name: 'Design' });
      fireEvent.pointerDown(design);
      fireEvent.pointerUp(design);
      expect(fireEvent.click(design, { detail: 0 })).toBe(true);
      // The guard is spent: a pointer click after it is an ordinary one.
      expect(fireEvent.click(screen.getByRole('tab', { name: 'Notes' }), { detail: 1 })).toBe(true);
    });

    it('does not hold back a click that no press preceded', () => {
      start();
      compose(cell(1, 1), 'に');
      fireEvent.pointerDown(document.body);
      fireEvent.pointerDown(cell(1, 2));
      fireEvent.click(screen.getByRole('tab', { name: 'Design' }));
      expect(screen.getByRole('tab', { name: 'Design' }).getAttribute('aria-selected')).toBe('true');
    });

    it('leaves Escape to the input method', () => {
      const view = start();
      compose(cell(1, 1), 'に');
      fireEvent.keyDown(cell(1, 1), { key: 'Escape' });
      expect(cell(1, 1).value).toBe('に');
      finish(cell(1, 1), '日本');
      fireEvent.blur(cell(1, 1));
      expect(table(view).columns[0]).toBe('日本');
    });

    it('holds row and column edits until the composition ends', () => {
      start();
      compose(cell(1, 1), 'に');
      for (const name of ['Add row', 'Add column', 'Delete column 1', 'Delete row 2']) {
        expect(screen.getByRole('button', { name }).disabled).toBe(true);
      }
      finish(cell(1, 1), '日本');
      expect(screen.getByRole('button', { name: 'Add row' }).disabled).toBe(false);
    });
  });

  it.each([
    ['dragged', (container) => container.querySelector('.el-hit'), 'x'],
    ['resized from a corner', (container) => container.querySelector('.sel-handle[data-handle="se"]'), 'w'],
  ])('keeps the cell being typed in when the table is %s in the same press; undoing the move keeps the text', (_, target, key) => {
    const view = start();
    type(cell(1, 1), 'new');
    const before = table(view);
    fireEvent(target(view.container), new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 10, clientY: 10, button: 0 }));
    fireEvent(window, new MouseEvent('pointermove', { bubbles: true, clientX: 42, clientY: 10 }));
    fireEvent(window, new MouseEvent('pointerup', { bubbles: true, clientX: 42, clientY: 10 }));
    expect(table(view).columns[0]).toBe('new');
    expect(table(view)[key]).toBeGreaterThan(before[key]);
    vi.setSystemTime(Date.now() + 1000);
    view.undo();
    expect(table(view)).toEqual({ ...before, columns: ['new', '', ''] });
  });

  it('has no rotate knob on a selection of a table and another element', () => {
    const rect = { id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#aabbcc' };
    const { container } = open(deckOf([textSlide('one', [rect])]));
    const shift = (node) => { fireEvent(node, new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 0, clientY: 0, shiftKey: true })); fireEvent(window, new MouseEvent('pointerup', { bubbles: true })); };
    fireEvent(container.querySelector('.el-hit'), new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 0, clientY: 0 }));
    fireEvent(window, new MouseEvent('pointerup', { bubbles: true }));
    expect(container.querySelector('.rotate-handle')).toBeTruthy();
    pick(2, 2);
    shift(container.querySelectorAll('.el-hit')[0]);
    expect(screen.getByText(/2 elements selected/)).toBeTruthy();
    expect(container.querySelectorAll('.sel-handle').length).toBeGreaterThan(0);
    expect(container.querySelector('.rotate-handle')).toBeNull();
  });

  it('adds and deletes rows and columns, keeping the table a rectangle', () => {
    const view = start();
    fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add column' }));
    expect(table(view)).toMatchObject({ columns: ['', '', '', ''], rows: [['', '', '', ''], ['', '', '', ''], ['', '', '', '']] });
    fireEvent.click(screen.getByRole('button', { name: 'Delete column 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete row 2' }));
    expect(table(view)).toMatchObject({ columns: ['', '', ''], rows: [['', '', ''], ['', '', '']] });
    expect(isValidElement(table(view))).toBe(true);
  });

  it('keeps the cell being typed in when a row is added, as one change', () => {
    const view = start();
    type(cell(2, 1), 'North');
    const before = view.deck();
    fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
    expect(table(view).rows).toEqual([['North', '', ''], ['', '', ''], ['', '', '']]);
    expect(cell(2, 1).value).toBe('North');
    view.undo();
    expect(view.deck()).toBe(before);
  });

  it('commits the cell being typed in when another element is pressed on the canvas', () => {
    const rect = { id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#aabbcc' };
    const view = open(deckOf([textSlide('one', [rect])]));
    pick(3, 3);
    type(cell(1, 1), 'Region');
    const [rectHit] = view.container.querySelectorAll('.el-hit');
    fireEvent(rectHit, new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 0, clientY: 0 }));
    fireEvent(window, new MouseEvent('pointerup', { bubbles: true }));
    expect(screen.queryByRole('textbox', { name: 'Row 1, column 1' })).toBeNull();
    expect(table(view).columns[0]).toBe('Region');
  });

  it('commits the cell being typed in when the table is deselected', () => {
    const view = start();
    type(cell(2, 2), 'kept');
    const overlay = view.container.querySelector('.elements-overlay');
    fireEvent(overlay, new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 1, clientY: 1 }));
    fireEvent(window, new MouseEvent('pointerup', { bubbles: true, clientX: 1, clientY: 1 }));
    expect(view.container.querySelectorAll('.sel-handle')).toHaveLength(0);
    expect(table(view).rows[0][1]).toBe('kept');
  });

  it('drops a draft whose table is deleted', () => {
    const view = start();
    type(cell(1, 1), 'gone');
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(tablesOn(view.deck().slides[0])).toEqual([]);
    view.undo();
    expect(table(view).columns[0]).toBe('');
  });

  it('can lose every body row but not the header or its last column', () => {
    const view = open(deckOf([textSlide('one')]));
    pick(1, 2);
    expect(screen.queryByRole('button', { name: 'Delete row 1' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Delete column 1' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete row 2' }));
    expect(table(view)).toMatchObject({ columns: [''], rows: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Add column' }));
    expect(table(view)).toMatchObject({ columns: ['', ''], rows: [] });
  });

  it('stops adding at ten columns and twenty-one rows', () => {
    // One short of both limits, so each add reaches one.
    const header = Array.from({ length: 9 }, (_, i) => `H${i + 1}`);
    const near = { id: 'big', type: 'table', x: 100, y: 100, w: 1600, h: 840, columns: header, rows: Array.from({ length: 19 }, () => header.map(() => '')) };
    const view = open(deckOf([textSlide('one', [near])]));
    fireEvent(view.container.querySelector('.el-hit'), new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 0, clientY: 0 }));
    fireEvent(window, new MouseEvent('pointerup', { bubbles: true }));
    fireEvent.click(screen.getByRole('tab', { name: 'Properties' }));
    expect(screen.getByRole('button', { name: 'Add column' }).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Add column' }));
    expect(table(view).columns).toHaveLength(10);
    expect(screen.getByRole('button', { name: 'Add column' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Add row' }).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
    expect(table(view).rows).toHaveLength(20);
    expect(screen.getByRole('button', { name: 'Add row' }).disabled).toBe(true);
  });

  it('holds a typed size at its minimum', () => {
    const view = start();
    const width = within(screen.getByRole('tabpanel')).getAllByRole('textbox').find((input) => input.value === '1280');
    fireEvent.change(width, { target: { value: '10' } });
    fireEvent.blur(width);
    expect(table(view).w).toBe(72);
  });

  it('is still editable after Properties was left and the table selected again', () => {
    const { container } = start();
    fireEvent.click(screen.getByRole('tab', { name: 'Design' }));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    const hit = container.querySelector('.el-hit');
    fireEvent(hit, new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 0, clientY: 0 }));
    fireEvent(window, new MouseEvent('pointerup', { bubbles: true }));
    fireEvent.click(screen.getByRole('tab', { name: 'Properties' }));
    expect(cell(1, 1)).toBeTruthy();
  });
});

describe('a gesture and a change of slide', () => {
  const stored = (x, header) => ({ id: 't1', type: 'table', x, y: 104, w: 1280, h: 64, columns: [header], rows: [] });
  const twoSlides = () => deckOf([textSlide('a', [stored(320, 'A')]), textSlide('b', [stored(560, 'B')])]);
  const at = (view, id) => view.deck().slides.find((slide) => slide.id === id).elements[0];
  const pointer = (node, type, clientX) => fireEvent(node, new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY: 10, button: 0 }));

  it('never writes the slide it was not started on, even when both hold an element with the same id', () => {
    const view = open(twoSlides());
    pointer(view.container.querySelector('.el-hit'), 'pointerdown', 10);
    pointer(window, 'pointermove', 42);
    fireEvent.keyDown(document.body, { key: 'PageDown' });
    expect(view.container.querySelector('button.thumb.active').dataset.sid).toBe('b');
    pointer(window, 'pointerup', 42);
    expect(at(view, 'b')).toEqual(stored(560, 'B'));
    expect(at(view, 'a')).toEqual(stored(320, 'A'));
    expect(view.canUndo()).toBe(false);
  });

  it('leaves the next slide ready for a gesture of its own', () => {
    const view = open(twoSlides());
    pointer(view.container.querySelector('.el-hit'), 'pointerdown', 10);
    pointer(window, 'pointermove', 42);
    fireEvent.keyDown(document.body, { key: 'PageDown' });
    pointer(window, 'pointerup', 42);
    pointer(view.container.querySelector('.el-hit'), 'pointerdown', 10);
    pointer(window, 'pointermove', 42);
    pointer(window, 'pointerup', 42);
    expect(at(view, 'b').x).toBeGreaterThan(560);
    expect(at(view, 'b').columns).toEqual(['B']);
    expect(at(view, 'a')).toEqual(stored(320, 'A'));
  });
});
