// The formatting of a table element's cells: its `fmt`, by the keys a Table layout's cells have (slideFmt.js).
import { describe, expect, it } from 'vitest';
import { cellPath, formattedCell, getTableCell, isTableFmt, openCell, tableCellText, typedCell } from './tableText.js';
import { addTableColumn, addTableRow, deleteTableColumn, deleteTableRow, mergeElementPatch, setTableCell } from './tableElement.js';
import { retireRuns } from './slideFmt.js';
import { isValidElement } from './deckUtils.js';
import { TABLE_STYLE } from './tableData.js';

const BOLD = [{ text: 'one', bold: true }, { text: ' two' }];
const table = (over = {}) => ({
  id: 't', type: 'table', x: 100, y: 50, w: 400, h: 120, columns: ['A', 'B'], rows: [['one two', '2'], ['3', '4']], ...over,
});
const formatted = (over) => table({ fmt: { 'rows.0.0': { runs: BOLD }, 'columns.1': { italic: true } }, ...over });

describe('the gate and the formatting of cells', () => {
  it('accepts records and runs by cell', () => {
    expect(isValidElement(formatted())).toBe(true);
    expect(isTableFmt({})).toBe(true);
  });
  it.each([
    ['a key that is no cell', { title: { bold: true } }],
    ['an unknown prop', { 'columns.0': { shout: true } }],
    ['no map', [1]],
  ])('refuses %s', (_, fmt) => expect(isValidElement(table({ fmt }))).toBe(false));
  it('refuses it on another element', () => {
    expect(isValidElement({ id: 'r', type: 'rect', x: 0, y: 0, w: 1, h: 1, fill: '#000000', fmt: {} })).toBe(false);
  });
});

describe('a cell as text', () => {
  it('is in its padded box, in the type of its row', () => {
    expect(cellPath(0, 1)).toEqual(['columns', 1]);
    expect(cellPath(2, 1)).toEqual(['rows', 1, 1]);
    expect(tableCellText(table(), 0, 1)).toEqual({
      type: 'text', x: 310, y: 50, w: 180, h: 40, content: 'B', color: TABLE_STYLE.ink, fontSize: 16.8, weight: 600, bold: true, valign: 'middle', nowrap: true,
    });
    expect(tableCellText(table(), 1, 0)).toMatchObject({ x: 110, y: 90, content: 'one two', weight: 400, bold: false });
  });
  it('takes its record, and its runs while they spell it', () => {
    expect(tableCellText(formatted(), 0, 1)).toMatchObject({ italic: true, bold: true });
    expect(tableCellText(formatted(), 1, 0).paragraphs).toEqual([{ runs: BOLD }]);
    expect(tableCellText(formatted({ rows: [['else', '2'], ['3', '4']] }), 1, 0).paragraphs).toBeUndefined();
    expect(tableCellText(table({ fmt: { 'rows.0.0': { color: 'red', fontSize: 30, bold: true } } }), 1, 0))
      .toMatchObject({ color: TABLE_STYLE.ink, fontSize: 30, weight: 700, bold: true });
  });
  it('is null as a formatted one, in its row\'s own type', () => {
    expect(formattedCell(formatted(), 1, 0)).toEqual(tableCellText(formatted(), 1, 0));
    expect(formattedCell(formatted(), 2, 0)).toBeNull();
    expect(formattedCell(table(), 1, 0)).toBeNull();
    expect(formattedCell(table({ fmt: { 'rows.0.0': { bold: false, runs: [{ text: 'old' }] } } }), 1, 0)).toBeNull();
  });
  it('is on one line', () => {
    const el = tableCellText(table({ columns: ['a\nb', 'B'], fmt: { 'columns.0': { runs: [{ text: 'a\n', italic: true }, { text: 'b' }] } } }), 0, 0);
    expect(el.content).toBe('a b');
    expect(el.paragraphs[0].runs[0]).toEqual({ text: 'a ', italic: true });
  });
  it('ignores junk in a stored map', () => {
    for (const fmt of [null, 'x', { 'columns.0': 'bold' }, { 'columns.0': { runs: 3 } }]) expect(tableCellText(table({ fmt }), 0, 0).content).toBe('A');
  });
});

describe('typing in a cell', () => {
  const edit = (t, row, column, runs, isFormatted = false) => typedCell(t, { ...openCell(t, row, column), typed: [{ runs }], formatted: isFormatted });

  it('opens with every space of its words, on one line', () => {
    const open = openCell(table({ columns: ['a  b\nc ', 'B'] }), 0, 0);
    expect(open.initial).toBe('a  b c ');
    expect(openCell(table({ columns: ['', 'B'] }), 0, 0)).toMatchObject({ initial: '', paragraphs: [{ runs: [{ text: '' }] }] });
  });
  it('writes the words and what formats part of them', () => {
    const next = edit(table(), 1, 1, [{ text: '2' }, { text: '%', bold: true }], true);
    expect(next.rows[0][1]).toBe('2%');
    expect(next.fmt).toEqual({ 'rows.0.1': { runs: [{ text: '2' }, { text: '%', bold: true }] } });
    expect(isValidElement(next)).toBe(true);
  });
  it('gives the same table back for nothing typed, also in a cell with a line break', () => {
    const t = table({ columns: ['a\nb', 'B'] });
    expect(edit(t, 0, 0, openCell(t, 0, 0).paragraphs[0].runs)).toBe(t);
  });
  it('reads a line break that two runs share as one space, as in a plain cell', () => {
    const t = table({ columns: ['a\r\nb', 'B'], fmt: { 'columns.0': { runs: [{ text: 'a\r', italic: true }, { text: '\nb' }] } } });
    expect(tableCellText(t, 0, 0).content).toBe('a b');
    expect(openCell(t, 0, 0).initial).toBe('a b');
    expect(openCell(t, 0, 0).paragraphs[0].runs).toEqual([{ text: 'a', italic: true }, { text: ' b' }]);
  });
  it('draws and opens a cell formatted in part whose words were cleared, and keeps its type for new ones', () => {
    const t = setTableCell(formatted(), 1, 0, '');
    expect(t.fmt['rows.0.0']).toEqual({ runs: [{ text: '', bold: true }] });
    expect(tableCellText(t, 1, 0).content).toBe('');
    expect(formattedCell(t, 1, 0).content).toBe('');
    expect(openCell(t, 1, 0)).toMatchObject({ initial: '', paragraphs: [{ runs: [{ text: '', bold: true }] }] });
  });
  it('writes a header, or the cell of a table of one column, that somebody else changed meanwhile, but not one that went', () => {
    const one = table({ columns: ['A'], rows: [['1'], ['3']] });
    for (const [t, row] of [[table(), 0], [one, 0], [one, 1]]) {
      const typed = { ...openCell(t, row, 0), typed: [{ runs: [{ text: 'new' }] }] };
      for (const now of ['', 'other']) expect(getTableCell(typedCell(setTableCell(t, row, 0, now), typed), row, 0)).toBe('new');
    }
    const gone = { ...one, rows: [['3']] };
    expect(typedCell(gone, { ...openCell(one, 1, 0), typed: [{ runs: [{ text: 'new' }] }] })).toBe(gone);
  });
  it('writes a cell emptied meanwhile again, words and formatting', () => {
    const t = table(), open = openCell(t, 1, 1);
    const cleared = setTableCell(t, 1, 1, '');
    const next = typedCell(cleared, { ...open, typed: [{ runs: [{ text: '2', bold: true }] }], formatted: true });
    expect(next.rows[0][1]).toBe('2');
    expect(next.fmt).toEqual({ 'rows.0.1': { bold: true } });
  });
  it('gives the table back when its rows are others', () => {
    const t = table();
    expect(typedCell(deleteTableRow(t, 1), { ...openCell(t, 2, 0), typed: [{ runs: [{ text: 'x' }] }], formatted: false })).toEqual(deleteTableRow(t, 1));
  });
  it('takes the last formatting off', () => {
    const t = table({ fmt: { 'rows.0.1': { italic: true } } });
    const next = typedCell(t, { ...openCell(t, 1, 1), typed: [{ runs: [{ text: '2', italic: false }] }], formatted: true });
    expect(mergeElementPatch(t, next)).toEqual(table());
  });
});

describe('table edits and the formatting of cells', () => {
  it('has the runs of a cell follow its words', () => {
    expect(setTableCell(formatted(), 1, 0, 'one! two').fmt['rows.0.0'].runs).toEqual([{ text: 'one!', bold: true }, { text: ' two' }]);
  });
  it('moves it with its rows and columns', () => {
    const t = table({ fmt: { 'rows.0.0': { bold: true }, 'rows.1.1': { italic: true }, 'columns.1': { underline: true } } });
    expect(deleteTableRow(t, 1).fmt).toEqual({ 'rows.0.1': { italic: true }, 'columns.1': { underline: true } });
    expect(deleteTableColumn(t, 0).fmt).toEqual({ 'rows.1.0': { italic: true }, 'columns.0': { underline: true } });
    expect(addTableRow(t).fmt).toEqual(t.fmt);
    expect(addTableColumn(t).fmt).toEqual(t.fmt);
    expect('fmt' in deleteTableRow(table(), 1)).toBe(false);
  });
  it('is kept by a move, and dropped with the last of it', () => {
    expect(mergeElementPatch(formatted(), { x: 200 })).toEqual(formatted({ x: 200 }));
    expect(mergeElementPatch(formatted(), { ...formatted(), fmt: {} })).toEqual(table());
  });
  it('is dropped where new cells do not have its words, or its cell', () => {
    expect(mergeElementPatch(formatted(), { rows: [['new', '2']] }).fmt).toEqual({ 'columns.1': { italic: true } });
    const wide = table({ fmt: { 'rows.1.1': { italic: true } } });
    expect('fmt' in mergeElementPatch(wide, { rows: [['a', 'b']] })).toBe(false);
  });
  it('loses only the bad entries of a stored map to an edit', () => {
    const t = table({ fmt: { title: { bold: true }, 'columns.0': { bold: 'yes' }, 'columns.1': { bold: true } } });
    expect(mergeElementPatch(t, { x: 200 }).fmt).toEqual({ 'columns.1': { bold: true } });
  });
  it('refuses a map that is none', () => {
    const t = table();
    expect(mergeElementPatch(t, { fmt: { title: { bold: true } } })).toBe(t);
  });
});

describe('a slide written without knowing of the formatting', () => {
  const slide = (el) => ({ id: 's', layout: 'blank', elements: [{ id: 'x', type: 'rect' }, el] });
  it('retires the runs of the words it replaced', () => {
    const after = slide(formatted({ rows: [['new', '2'], ['3', '4']] }));
    expect(retireRuns(slide(formatted()), after).elements[1].fmt).toEqual({ 'columns.1': { italic: true } });
  });
  it('is the same slide when none are stale', () => {
    const after = slide(formatted({ x: 5 }));
    expect(retireRuns(slide(formatted()), after)).toBe(after);
    expect(retireRuns({ id: 's' }, after)).toBe(after);
  });
});
