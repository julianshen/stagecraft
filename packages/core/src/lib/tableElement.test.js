import { describe, expect, it } from 'vitest';
import {
  TABLE_MAX_COLUMNS, TABLE_MAX_ROWS, TABLE_MIN_TRACK,
  createTableData, isTableData, tableDisplay, tableLines, tableMetrics, tableMinSize, tableRowCount,
} from './tableData.js';
import {
  addTableColumn, addTableRow, deleteTableColumn, deleteTableRow, mergeElementPatch, setTableCell,
} from './tableElement.js';
import { getTableCell } from './tableText.js';
import { SLIDE_H, SLIDE_W, clampElement, createElement, moveElement, resizeElement, resizeGroup, rotateElement, rotateGroup } from './elements.js';
import { isValidElement } from './deckUtils.js';

const table = (rowCount, columnCount, extra = {}) => createElement('table', { id: 't1', rowCount, columnCount, ...extra });

describe('createTableData', () => {
  it('counts the header in the row count, as the picker shows it', () => {
    expect(createTableData(3, 4)).toEqual({
      columns: ['', '', '', ''],
      rows: [['', '', '', ''], ['', '', '', '']],
    });
  });

  it('makes a header-only table for one row', () => {
    expect(createTableData(1, 1)).toEqual({ columns: [''], rows: [] });
  });

  it('gives every body row its own array', () => {
    const { rows } = createTableData(3, 2);
    expect(rows[0]).not.toBe(rows[1]);
  });

  it.each([
    [0, 0, 1, 1], [-3, 2.5, 1, 1], [NaN, Infinity, 1, 1], ['4', null, 1, 1],
    [1e9, 1e9, TABLE_MAX_ROWS, TABLE_MAX_COLUMNS],
  ])('bounds counts %s x %s before allocating', (rowCount, columnCount, rows, columns) => {
    const data = createTableData(rowCount, columnCount);
    expect(data.columns).toHaveLength(columns);
    expect(data.rows).toHaveLength(rows - 1);
  });
});

// `every` skips holes, so a sparse array has to be rejected on purpose.
const holed = (array) => { delete array[0]; return array; };

describe('isTableData', () => {
  const ok = { columns: ['a', 'b'], rows: [['1', '2']] };
  it('accepts a rectangular table of strings, with or without body rows', () => {
    expect(isTableData(ok)).toBe(true);
    expect(isTableData({ columns: ['a'], rows: [] })).toBe(true);
  });

  it.each([
    ['no columns', { rows: [] }],
    ['no rows', { columns: ['a'] }],
    ['an empty header', { columns: [], rows: [] }],
    ['a ragged row', { columns: ['a', 'b'], rows: [['1']] }],
    ['a row that is not an array', { columns: ['a'], rows: ['1'] }],
    ['a number in a cell', { columns: ['a'], rows: [[1]] }],
    ['null in the header', { columns: [null], rows: [] }],
    ['a hole in the header', { columns: holed(['a', 'b']), rows: [] }],
    ['a hole in a row', { columns: ['a', 'b'], rows: [holed(['1', '2'])] }],
    ['a hole in the rows', { columns: ['a'], rows: holed([['1'], ['2']]) }],
    ['too many columns', { columns: Array(TABLE_MAX_COLUMNS + 1).fill(''), rows: [] }],
    ['too many rows', { columns: ['a'], rows: Array.from({ length: TABLE_MAX_ROWS }, () => ['']) }],
    ['a count stored as rows', { columns: ['a'], rows: 3 }],
  ])('rejects %s', (_, value) => {
    expect(isTableData(value)).toBe(false);
  });

  it('accepts the largest table', () => {
    expect(isTableData(createTableData(TABLE_MAX_ROWS, TABLE_MAX_COLUMNS))).toBe(true);
  });
});

describe('a table element', () => {
  it('is centred, 1280 wide and 64 per row high, with empty cells and no fill', () => {
    expect(table(3, 4)).toEqual({
      id: 't1', type: 'table', x: 320, y: 448, w: 1280, h: 192,
      columns: ['', '', '', ''], rows: [['', '', '', ''], ['', '', '', '']],
    });
  });

  it('is never taller than the slide', () => {
    const tall = createElement('table', { rowCount: TABLE_MAX_ROWS, columnCount: 2 });
    expect(tall.h).toBe(SLIDE_H);
    expect(tall.y).toBe(0);
  });

  it('reports its total rows and its minimum box', () => {
    const t = table(3, 4);
    expect(tableRowCount(t)).toBe(3);
    expect(tableMinSize(t)).toEqual({ w: 4 * TABLE_MIN_TRACK, h: 3 * TABLE_MIN_TRACK });
  });

  it('cannot be clamped below a track per column and row', () => {
    expect(clampElement({ ...table(3, 4), w: 10, h: 10 })).toMatchObject({ w: 96, h: 72 });
  });

  it('stops resizing at its minimum from either side, keeping the opposite edge', () => {
    const t = table(3, 4); // x 320..1600, y 448..640 (the centre, snapped to the 8 px grid)
    expect(resizeElement(t, 'e', -5000, 0, { grid: 1 })).toMatchObject({ x: 320, w: 96 });
    expect(resizeElement(t, 'w', 5000, 0, { grid: 1 })).toMatchObject({ x: 1504, w: 96 });
    expect(resizeElement(t, 's', 0, -5000, { grid: 1 })).toMatchObject({ y: 448, h: 72 });
    expect(resizeElement(t, 'n', 0, 5000, { grid: 1 })).toMatchObject({ y: 568, h: 72 });
  });

  it('holds a group resize at the table minimum', () => {
    const t = { ...table(3, 4), x: 0, y: 0, w: 960, h: 720 };
    const box = { id: 'r', type: 'rect', x: 0, y: 0, w: 960, h: 720, fill: '#000000' };
    const [shrunk] = resizeGroup([t, box], ['t1', 'r'], 'se', -5000, -5000);
    expect(shrunk).toMatchObject({ w: 96, h: 72 });
  });
});

describe('editing a table', () => {
  const t = () => ({ ...table(3, 2), columns: ['A', 'B'], rows: [['1', '2'], ['3', '4']] });

  it('sets a header cell (row 0) or a body cell without touching the original', () => {
    const before = t();
    expect(setTableCell(before, 0, 1, 'Name').columns).toEqual(['A', 'Name']);
    expect(setTableCell(before, 2, 0, 'x').rows).toEqual([['1', '2'], ['x', '4']]);
    expect(before.rows[1][0]).toBe('3');
  });

  it('reads a cell the way setTableCell writes it: row 0 is the header', () => {
    expect(getTableCell(t(), 0, 1)).toBe('B');
    expect(getTableCell(t(), 2, 0)).toBe('3');
    expect(getTableCell(t(), 3, 0)).toBeUndefined();
  });

  it('returns the same element for a cell that is unchanged or out of range', () => {
    const before = t();
    expect(setTableCell(before, 1, 1, '2')).toBe(before);
    expect(setTableCell(before, 9, 0, 'x')).toBe(before);
    expect(setTableCell(before, 0, 9, 'x')).toBe(before);
    expect(setTableCell(before, 0, 0, 5)).toBe(before);
  });

  it('adds an empty row at the end', () => {
    expect(addTableRow(t()).rows).toEqual([['1', '2'], ['3', '4'], ['', '']]);
  });

  it('adds an empty column to the header and every row, and none to a header-only table', () => {
    expect(addTableColumn(t())).toMatchObject({ columns: ['A', 'B', ''], rows: [['1', '2', ''], ['3', '4', '']] });
    expect(addTableColumn(table(1, 1)).rows).toEqual([]);
  });

  it('deletes a body row, down to a header-only table, but never the header', () => {
    expect(deleteTableRow(t(), 1).rows).toEqual([['3', '4']]);
    expect(deleteTableRow(deleteTableRow(t(), 1), 1).rows).toEqual([]);
    const before = t();
    expect(deleteTableRow(before, 0)).toBe(before);
    expect(deleteTableRow(before, 7)).toBe(before);
  });

  it('deletes a column, but never the last one', () => {
    expect(deleteTableColumn(t(), 0)).toMatchObject({ columns: ['B'], rows: [['2'], ['4']] });
    const one = table(2, 1);
    expect(deleteTableColumn(one, 0)).toBe(one);
  });

  it('stops growing at the limits', () => {
    const widest = table(1, TABLE_MAX_COLUMNS);
    expect(addTableColumn(widest)).toBe(widest);
    const tallest = table(TABLE_MAX_ROWS, 1);
    expect(addTableRow(tallest)).toBe(tallest);
  });

  it('grows the box to fit a new track and keeps it on the slide', () => {
    const small = { ...table(3, 4), x: SLIDE_W - 96, y: SLIDE_H - 72, w: 96, h: 72 };
    expect(addTableColumn(small)).toMatchObject({ w: 120, x: SLIDE_W - 120 });
    expect(addTableRow(small)).toMatchObject({ h: 96, y: SLIDE_H - 96 });
  });
});

describe('tableMetrics', () => {
  const sized = (w, h, rowCount = 3, columnCount = 4) => ({ ...table(rowCount, columnCount), w, h });

  it('splits the box into equal tracks', () => {
    expect(tableMetrics(sized(1280, 192))).toMatchObject({ rowH: 64, colW: 320 });
  });

  it('scales the text with the row, between 14 and 28 px', () => {
    expect(tableMetrics(sized(1280, 150)).fontSize).toBeCloseTo(21);
    expect(tableMetrics(sized(1280, 72)).fontSize).toBe(14);
    expect(tableMetrics(sized(1280, 900)).fontSize).toBe(28);
  });

  it('pads a cell by a quarter of the row, between 4 and 16 px, and never more than a quarter of the column', () => {
    expect(tableMetrics(sized(1280, 192)).padX).toBe(16);
    expect(tableMetrics(sized(1280, 72)).padX).toBe(6);
    expect(tableMetrics(sized(1280, 24, 3)).padX).toBe(4);
    expect(tableMetrics(sized(96, 192)).padX).toBe(6);
  });
});

describe('mergeElementPatch', () => {
  it('takes words that come without paragraphs as plain text', () => {
    const el = { id: 't', type: 'text', content: 'old', paragraphs: [{ runs: [{ text: 'old', bold: true }] }] };
    expect(mergeElementPatch(el, { content: 'new' })).toEqual({ id: 't', type: 'text', content: 'new' });
    expect(mergeElementPatch(el, { x: 5 })).toEqual({ ...el, x: 5 });
    expect(mergeElementPatch(el, { ...el, x: 5 })).toEqual({ ...el, x: 5 });
  });

  const t = () => ({ ...table(3, 2), columns: ['A', 'B'], rows: [['1', '2'], ['3', '4']] });
  const rect = { id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#000000' };

  it('merges any patch into an element that is not a table', () => {
    expect(mergeElementPatch(rect, { rot: 30, w: 4 })).toEqual({ ...rect, rot: 30, w: 4 });
  });

  it('moves and resizes a table', () => {
    expect(mergeElementPatch(t(), { x: 10, y: 20, w: 600, h: 300 })).toMatchObject({ x: 10, y: 20, w: 600, h: 300 });
  });

  it('holds a typed size at a track per column and row, and the box on the slide', () => {
    expect(mergeElementPatch(t(), { w: 1, h: 1 })).toMatchObject({ w: 48, h: 72 });
    expect(mergeElementPatch(t(), { x: 5000, y: -40 })).toMatchObject({ x: SLIDE_W - 1280, y: 0 });
  });

  it('takes new cells that are a whole table', () => {
    expect(mergeElementPatch(t(), { columns: ['X', 'Y'], rows: [] })).toMatchObject({ columns: ['X', 'Y'], rows: [] });
  });

  it.each([
    ['a ragged row', { rows: [['1']] }],
    ['a number in a cell', { columns: ['A', 2] }],
    ['a size that is not a number', { w: '600' }],
    ['a position that is not finite', { x: NaN }],
    ['another type', { type: 'rect' }],
  ])('returns the same table for a patch with %s', (_, patch) => {
    const before = t();
    expect(mergeElementPatch(before, patch)).toBe(before);
  });

  it('never stores what a table cannot carry', () => {
    const merged = mergeElementPatch(t(), { x: 8, rot: 30, flipH: true, opacity: 40, fill: '#ff0000', shadow: { color: '#000000', blur: 4, x: 0, y: 2 }, stroke: '#000000' });
    expect(merged).toEqual({ ...t(), x: 8 });
  });

  it('keeps a group tag', () => {
    expect(mergeElementPatch(t(), { groupId: 'g1' }).groupId).toBe('g1');
  });
});

describe('tableLines', () => {
  it('lists the header then the body', () => {
    expect(tableLines({ columns: ['A', 'B'], rows: [['1', '2']] })).toEqual([['A', 'B'], ['1', '2']]);
  });

  it('reads a line break as a space, since a cell shows one line', () => {
    expect(tableLines({ columns: ['line1\nline2', 'x\n\ny'], rows: [['\nz\n', '']] }))
      .toEqual([['line1 line2', 'x  y'], [' z ', '']]);
  });
});

describe('a table whose stored data is malformed', () => {
  const broken = () => ({ ...table(3, 2), rows: 3 });

  it('can still be moved and resized', () => {
    expect(mergeElementPatch(broken(), { x: 104, y: 208, w: 640, h: 320 })).toMatchObject({ x: 104, y: 208, w: 640, h: 320, rows: 3 });
  });

  it('is left alone by every cell edit', () => {
    const before = broken();
    expect(setTableCell(before, 0, 0, 'x')).toBe(before);
    expect(addTableRow(before)).toBe(before);
    expect(addTableColumn(before)).toBe(before);
    expect(deleteTableRow(before, 1)).toBe(before);
    expect(deleteTableColumn(before, 0)).toBe(before);
  });

  it('takes a patch that makes it whole', () => {
    expect(mergeElementPatch(broken(), { rows: [['1', '2']] }).rows).toEqual([['1', '2']]);
  });
});

describe('a table and what it cannot carry', () => {
  const t = () => table(3, 2);

  it('returns the same table for a patch that changes nothing', () => {
    const before = t();
    expect(mergeElementPatch(before, { rot: 30, fill: '#ff0000' })).toBe(before);
    expect(mergeElementPatch(before, { x: before.x })).toBe(before);
    expect(mergeElementPatch(before, {})).toBe(before);
  });

  it('drops a rotation or opacity a stored table carries, on its next edit', () => {
    const stored = { ...t(), rot: 30, opacity: 40 };
    expect(mergeElementPatch(stored, { x: 8 })).toEqual({ ...t(), x: 8 });
  });

  it('is not turned by its rotate handle', () => {
    const before = t();
    expect(rotateElement(before, 0, 0)).toBe(before);
  });

  it('keeps a selection that includes it from being turned as a group', () => {
    const rect = { id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#000000' };
    const elements = [t(), rect];
    expect(rotateGroup(elements, ['t1', 'r'], 45, [500, 500])).toBe(elements);
    expect(rotateGroup(elements, ['r'], 45, [50, 50])[1].rot).toBe(45);
  });
});

describe('a manual edit keeps a table the gate accepts', () => {
  const t = () => ({ ...table(3, 2), columns: ['A', 'B'], rows: [['1', '2'], ['3', '4']] });
  const rect = { id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#000000' };

  it.each([
    ['a group tag that is not a string', { groupId: 42 }],
    ['an empty group tag', { groupId: '' }],
  ])('returns the same table for %s', (_, patch) => {
    const before = t();
    expect(mergeElementPatch(before, patch)).toBe(before);
  });

  it('never changes a table\'s id', () => {
    expect(mergeElementPatch(t(), { id: null, x: 8 })).toMatchObject({ id: 't1', x: 8 });
    expect(mergeElementPatch(t(), { id: 'other', x: 8 }).id).toBe('t1');
  });

  it('does not turn another element into a table', () => {
    expect(mergeElementPatch(rect, { type: 'table', columns: ['A'], rows: [] })).toBe(rect);
  });

  it.each([
    ['a move', (el) => moveElement(el, 8, 0)],
    ['a resize', (el) => resizeElement(el, 'se', 16, 16)],
    ['a cell edit', (el) => setTableCell(el, 1, 1, 'x')],
    ['a new row', (el) => addTableRow(el)],
    ['a group tag', (el) => ({ ...el, groupId: 'g1' })],
  ])('stays valid for the gate after %s', (_, change) => {
    const before = t();
    const after = mergeElementPatch(before, change(before));
    expect(after).not.toBe(before);
    expect(isValidElement(after)).toBe(true);
  });

  it('ignores a size that is not a number when a table is created', () => {
    const made = createElement('table', { id: 'n', rowCount: 2, columnCount: 2, w: NaN, h: '90', x: Infinity });
    expect(made).toMatchObject({ w: 1280, h: 128 });
    expect(isValidElement(made)).toBe(true);
  });
});

describe('dragging a table whose stored data is malformed', () => {
  const broken = () => ({ ...table(3, 2), rows: 3 });

  it('commits the whole moved or resized element a gesture sends', () => {
    const before = broken();
    expect(mergeElementPatch(before, moveElement(before, 8, 0))).toMatchObject({ x: before.x + 8, rows: 3 });
    expect(mergeElementPatch(before, resizeElement(before, 'se', 16, 16))).toMatchObject({ w: before.w + 16, h: before.h + 16 });
  });

  it('still refuses new cells that are not a whole table', () => {
    const before = broken();
    expect(mergeElementPatch(before, { rows: [['only one']] })).toBe(before);
  });
});

describe('tableDisplay (what every surface draws)', () => {
  const t = () => ({ ...table(3, 2), x: 100, y: 50, w: 400, h: 120 });

  it('is the table\'s own box and lines when the table is whole', () => {
    expect(tableDisplay(t())).toEqual({ box: { x: 100, y: 50, w: 400, h: 120 }, lines: [['', ''], ['', ''], ['', '']] });
  });

  it('has no lines for malformed cells, in the table\'s box', () => {
    expect(tableDisplay({ ...t(), rows: 3 })).toEqual({ box: { x: 100, y: 50, w: 400, h: 120 }, lines: null });
  });

  it.each([
    ['a negative width', { w: -96 }],
    ['no width', { w: undefined }],
    ['a zero height', { h: 0 }],
    ['a position that is not a number', { x: 'left' }],
  ])('has no lines for %s, in a visible box on the slide', (_, bad) => {
    const { box, lines } = tableDisplay({ ...t(), ...bad });
    expect(lines).toBeNull();
    expect(box.w).toBeGreaterThan(0);
    expect(box.h).toBeGreaterThan(0);
    expect([box.x, box.y, box.w, box.h].every(Number.isFinite)).toBe(true);
    expect(box.x + box.w).toBeLessThanOrEqual(SLIDE_W);
  });

  it('keeps what it can of a bad box', () => {
    expect(tableDisplay({ ...t(), w: -96 }).box).toMatchObject({ x: 100, y: 50, h: 120 });
  });
});

describe('a cell on one line', () => {
  const cell = (text) => tableLines({ columns: [text], rows: [] })[0][0];
  it('turns each line break into one space and keeps every other character', () => {
    expect(cell('a\nb')).toBe('a b');
    expect(cell('a\r\nb')).toBe('a b');
    expect(cell('a\rb')).toBe('a b');
    expect(cell('a  b')).toBe('a  b');
    expect(cell('a \n b')).toBe('a   b');
    expect(cell('a\u00a0\nb')).toBe('a\u00a0 b');
  });

  it('keeps a long run of spaces as it is', () => {
    const spaces = ' '.repeat(200000);
    expect(cell(spaces)).toBe(spaces);
    expect(cell(`${spaces}\n${spaces}`)).toHaveLength(400001);
  });
});

describe('a table stored with an empty group tag (ungrouped, and valid for the gate)', () => {
  const t = () => ({ ...table(3, 2), groupId: '' });

  it('takes the whole-element edits a gesture and the cell editor send', () => {
    const before = t();
    expect(isValidElement(before)).toBe(true);
    expect(mergeElementPatch(before, moveElement(before, 8, 0)).x).toBe(before.x + 8);
    expect(mergeElementPatch(before, resizeElement(before, 'se', 16, 16))).toMatchObject({ w: before.w + 16, h: before.h + 16 });
    expect(mergeElementPatch(before, setTableCell(before, 0, 0, 'new')).columns[0]).toBe('new');
  });

  it('still refuses an empty tag given to a table that had another', () => {
    const grouped = { ...table(3, 2), groupId: 'g1' };
    expect(mergeElementPatch(grouped, { groupId: '' })).toBe(grouped);
  });
});

describe('a table on a slide of another height', () => {
  const bounds = { w: SLIDE_W, h: 1440 };
  const low = { ...table(3, 3), x: 100, y: 1200, w: 600, h: 200 };

  it('stays where a patch puts it', () => {
    expect(mergeElementPatch({ ...low, y: 100 }, { y: 1200 }, { bounds }).y).toBe(1200);
    expect(mergeElementPatch(low, { y: 1400 }, { bounds }).y).toBe(1240);
  });

  it('is not moved by a new row or column that fits', () => {
    expect(addTableRow(low, { bounds }).y).toBe(1200);
    expect(addTableColumn(low, { bounds }).y).toBe(1200);
  });
});
