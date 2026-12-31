// A table cell being typed in, on a host whose document is revision-checked (EditorProvider + EditorSurface):
// a change sent against an old revision is refused, so a cell must never be saved after its table is gone.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createEditor } from '@stagecraft/core';
import { EditorProvider, EditorSurface } from './EditorProvider.jsx';

vi.mock('./components/editor/SlideSurface.jsx', () => import('../../../tests/helpers/domSurface.jsx')); // jsdom has no canvas to edit on

const origRO = globalThis.ResizeObserver;
beforeAll(() => { globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }; });
afterAll(() => { globalThis.ResizeObserver = origRO; });

const deck = (elements = []) => ({
  theme: 'indigo', title: 'D', sections: [{ id: 's', name: 'S', slides: ['one'] }],
  slides: [{ id: 'one', layout: 'text', title: 'one', body: '', elements }],
});
function open(elements) {
  const editor = createEditor({ document: deck(elements) });
  const onError = vi.fn();
  const view = render(<EditorProvider editor={editor}><EditorSurface onError={onError} keyboardScope="window" /></EditorProvider>);
  const snapshot = () => editor.getSnapshot();
  return { ...view, editor, onError, snapshot, tables: () => (snapshot().document.slides[0].elements || []).filter((el) => el.type === 'table') };
}
const insert = () => {
  fireEvent.click(screen.getByTitle('Add table'));
  fireEvent.click(screen.getByRole('gridcell', { name: '2 columns by 2 rows' }));
};
const cell = (row, column) => screen.getByRole('textbox', { name: `Row ${row}, column ${column}` });
const type = (input, value) => { fireEvent.focus(input); fireEvent.change(input, { target: { value } }); };
const press = (node) => { fireEvent.pointerDown(node, { clientX: 1, clientY: 1 }); fireEvent.pointerUp(window, { clientX: 1, clientY: 1 }); };

describe('a cell being typed in on a revision-checked host', () => {
  it('is dropped, with no error, when undo removes its table; redo brings the table back as inserted', () => {
    const view = open();
    insert();
    type(cell(1, 1), 'new');
    act(() => view.editor.undo());
    expect(view.tables()).toEqual([]);
    expect(view.onError).not.toHaveBeenCalled();
    expect(view.container.querySelector('.stagecraft-editor')).toBeTruthy();
    act(() => view.editor.redo());
    expect(view.tables()[0].columns).toEqual(['', '']);
    expect(view.onError).not.toHaveBeenCalled();
  });

  it('is dropped, with no error, when its table is deleted', () => {
    const view = open();
    insert();
    type(cell(1, 1), 'new');
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(view.tables()).toEqual([]);
    expect(view.onError).not.toHaveBeenCalled();
    expect(view.container.querySelector('.stagecraft-editor')).toBeTruthy();
  });

  it('is saved exactly once when the slide is pressed outside the table', () => {
    const view = open();
    insert();
    type(cell(1, 1), 'new');
    const before = view.snapshot().revision;
    press(view.container.querySelector('.elements-overlay'));
    expect(view.tables()[0].columns[0]).toBe('new');
    expect(view.snapshot().revision).toBe(before + 1);
    expect(view.onError).not.toHaveBeenCalled();
  });

  it('is saved exactly once when another element is pressed', () => {
    const rect = { id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#aabbcc' };
    const view = open([rect]);
    insert();
    type(cell(1, 2), 'new');
    const before = view.snapshot().revision;
    press(view.container.querySelectorAll('.el-hit')[0]);
    expect(view.tables()[0].columns[1]).toBe('new');
    expect(view.snapshot().revision).toBe(before + 1);
    expect(view.onError).not.toHaveBeenCalled();
  });

  it.each([
    ['dragged', () => document.querySelector('.el-hit'), { x: 32 }],
    ['resized from a corner', () => document.querySelector('.sel-handle[data-handle="se"]'), { w: 32 }],
  ])('is kept when the table is %s in the same press, and the move is a change of its own', (_, target, grew) => {
    const view = open();
    insert();
    type(cell(1, 1), 'new');
    const before = view.tables()[0];
    fireEvent(target(), new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 10, clientY: 10, button: 0 }));
    fireEvent(window, new MouseEvent('pointermove', { bubbles: true, clientX: 42, clientY: 10 }));
    fireEvent(window, new MouseEvent('pointerup', { bubbles: true, clientX: 42, clientY: 10 }));
    const after = view.tables()[0];
    expect(view.onError).not.toHaveBeenCalled();
    expect(after.columns[0]).toBe('new');
    const [key] = Object.keys(grew);
    expect(after[key]).toBeGreaterThan(before[key]);
    act(() => view.editor.undo());
    expect(view.tables()[0]).toEqual({ ...before, columns: ['new', ''] });
  });

  it('goes with a new row as one change', () => {
    const view = open();
    insert();
    type(cell(2, 1), 'North');
    const before = view.snapshot().revision;
    fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
    expect(view.tables()[0].rows).toEqual([['North', ''], ['', '']]);
    expect(view.snapshot().revision).toBe(before + 1);
    expect(view.onError).not.toHaveBeenCalled();
  });
});
