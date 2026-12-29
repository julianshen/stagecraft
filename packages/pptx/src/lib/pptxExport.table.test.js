// A table element through the real pptxgenjs writer: what the file says, read back from its XML.
import { describe, expect, it } from 'vitest';
import { createElement } from '@stagecraft/core/lib/elements.js';
import { TABLE_MAX_COLUMNS, TABLE_MAX_ROWS, TABLE_PLACEHOLDER, TABLE_STYLE } from '@stagecraft/core/lib/tableData.js';
import { A, P, EMU_PER_PX, all, exportedSlides } from '../../../../tests/helpers/pptxXml.js';

const table = (over = {}) => ({
  ...createElement('table', { id: 'sales', rowCount: 3, columnCount: 4 }),
  columns: ['Region', 'Q1', 'Q2', 'Q3'],
  rows: [['North', '10', '12', '15'], ['South', '8', '9', '']],
  ...over,
});
const blank = (elements) => ({ id: 's1', layout: 'blank', elements });

const exported = (slides) => exportedSlides({ title: 'Tables', sections: [{ id: 'sec', name: 'Main', slides: slides.map((s) => s.id) }], slides });
const attr = (node, name) => Number(node.getAttribute(name));
function readFrame(frame) {
  const xfrm = all(frame, P, 'xfrm')[0];
  const off = all(xfrm, A, 'off')[0], ext = all(xfrm, A, 'ext')[0];
  const rows = all(frame, A, 'tr');
  return {
    name: all(frame, P, 'cNvPr')[0].getAttribute('name'),
    box: { x: attr(off, 'x'), y: attr(off, 'y'), cx: attr(ext, 'cx'), cy: attr(ext, 'cy') },
    turned: xfrm.hasAttribute('rot') || xfrm.hasAttribute('flipH') || xfrm.hasAttribute('flipV'),
    columns: all(frame, A, 'gridCol').map((col) => attr(col, 'w')),
    rowHeights: rows.map((row) => attr(row, 'h')),
    text: rows.map((row) => all(row, A, 'tc').map((cell) => all(cell, A, 't').map((t) => t.textContent).join(''))),
    cells: rows.map((row) => all(row, A, 'tc')),
  };
}
const framesOf = (doc) => all(doc, P, 'graphicFrame');

describe('a table element in the exported file', () => {
  it('is one native table at the element\'s box with equal columns and rows', async () => {
    const [doc] = await exported([blank([table()])]); // x 320, y 448, w 1280, h 192
    expect(framesOf(doc)).toHaveLength(1);
    const frame = readFrame(framesOf(doc)[0]);
    expect(frame.box).toEqual({ x: 320 * EMU_PER_PX, y: 448 * EMU_PER_PX, cx: 1280 * EMU_PER_PX, cy: 192 * EMU_PER_PX });
    expect(frame.turned).toBe(false);
    expect(frame.columns).toEqual([1524000, 1524000, 1524000, 1524000]);
    expect(frame.rowHeights).toEqual([304800, 304800, 304800]);
    expect(frame.text).toEqual([['Region', 'Q1', 'Q2', 'Q3'], ['North', '10', '12', '15'], ['South', '8', '9', '']]);
  });

  it('keeps the element\'s name on the frame', async () => {
    const [doc] = await exported([blank([table()])]);
    expect(readFrame(framesOf(doc)[0]).name).toContain('sales');
  });

  it('writes a header-only table as one row', async () => {
    const [doc] = await exported([blank([table({ columns: ['Only'], rows: [], w: 240, h: 64 })])]);
    const frame = readFrame(framesOf(doc)[0]);
    expect(frame.text).toEqual([['Only']]);
    expect(frame.columns).toEqual([240 * EMU_PER_PX]);
    expect(frame.rowHeights).toEqual([64 * EMU_PER_PX]);
  });

  it('keeps tracks within one EMU of an even split when the box does not divide evenly', async () => {
    const [doc] = await exported([blank([table({ x: 101, y: 53, w: 1001, h: 301, columns: ['a', 'b', 'c'], rows: [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9']] })])]);
    const frame = readFrame(framesOf(doc)[0]);
    expect(frame.box.x).toBeCloseTo(101 * EMU_PER_PX, -1);
    expect(frame.box.cx).toBeCloseTo(1001 * EMU_PER_PX, -1);
    for (const w of frame.columns) expect(Math.abs(w - (1001 * EMU_PER_PX) / 3)).toBeLessThanOrEqual(1);
    for (const h of frame.rowHeights) expect(Math.abs(h - (301 * EMU_PER_PX) / 4)).toBeLessThanOrEqual(1);
    expect(Math.abs(frame.columns.reduce((a, b) => a + b) - frame.box.cx)).toBeLessThanOrEqual(3);
  });

  it('paints the header and the body as the canvas does', async () => {
    const [doc] = await exported([blank([table()])]);
    const { cells } = readFrame(framesOf(doc)[0]);
    const fillOf = (cell) => all(all(cell, A, 'tcPr')[0], A, 'solidFill').at(-1)?.getElementsByTagNameNS(A, 'srgbClr')[0]?.getAttribute('val');
    const runOf = (cell) => all(cell, A, 'rPr')[0];
    expect(fillOf(cells[0][0])).toBe(TABLE_STYLE.headerFill.slice(1).toUpperCase());
    expect(fillOf(cells[1][0])).toBe(TABLE_STYLE.bodyFill.slice(1).toUpperCase());
    expect(runOf(cells[0][0]).getAttribute('b')).toBe('1');
    expect(runOf(cells[1][0]).getAttribute('b')).not.toBe('1');
    // rowH 64 px → text 26.88 px → 10.08 pt, written in hundredths of a point.
    expect(runOf(cells[1][0]).getAttribute('sz')).toBe('1008');
    expect(all(all(cells[1][0], A, 'tcPr')[0], A, 'lnB')[0].getElementsByTagNameNS(A, 'srgbClr')[0].getAttribute('val')).toBe(TABLE_STYLE.rule.slice(1).toUpperCase());
    expect(all(cells[1][0], A, 'tcPr')[0].getAttribute('anchor')).toBe('ctr');
    // Side padding 16 px, none above or below.
    expect(all(cells[1][0], A, 'tcPr')[0].getAttribute('marL')).toBe(String(16 * EMU_PER_PX));
    expect(all(cells[1][0], A, 'tcPr')[0].getAttribute('marT')).toBe('0');
  });

  it('writes a line break in a cell as a space in one paragraph', async () => {
    const [doc] = await exported([blank([table({ columns: ['line1\nline2', 'Q1', 'Q2', 'Q3'] })])]);
    const { cells, text } = readFrame(framesOf(doc)[0]);
    expect(all(cells[0][0], A, 'p')).toHaveLength(1);
    expect(text[0][0]).toBe('line1 line2');
  });

  it('stays out of a PowerPoint group, which cannot hold a table, while the rest of its group is kept', async () => {
    const member = (id, x) => ({ id, type: 'rect', x, y: 0, w: 100, h: 100, fill: '#ff0000', groupId: 'g1' });
    const [doc] = await exported([blank([member('a', 0), member('b', 200), table({ groupId: 'g1' })])]);
    const group = all(doc, P, 'grpSp')[0];
    expect(group).toBeTruthy();
    expect(all(group, P, 'sp')).toHaveLength(2);
    expect(all(group, P, 'graphicFrame')).toHaveLength(0);
    expect(framesOf(doc)).toHaveLength(1);
  });

  it('leaves its group apart when it sits between the members, since gathering them would restack the slide', async () => {
    const member = (id, x) => ({ id, type: 'rect', x, y: 0, w: 100, h: 100, fill: '#ff0000', groupId: 'g1' });
    const [doc] = await exported([blank([member('a', 0), table({ groupId: 'g1' }), member('b', 200)])]);
    expect(all(doc, P, 'grpSp')).toHaveLength(0);
    expect(framesOf(doc)).toHaveLength(1);
  });

  it('never spills onto another slide, even at the largest size with long text', async () => {
    const big = createElement('table', { id: 'big', rowCount: TABLE_MAX_ROWS, columnCount: TABLE_MAX_COLUMNS });
    const filled = { ...big, columns: big.columns.map(() => 'word '.repeat(60)), rows: big.rows.map((row) => row.map(() => 'word '.repeat(60))) };
    const docs = await exported([blank([filled])]);
    expect(docs).toHaveLength(1);
    const frame = readFrame(framesOf(docs[0])[0]);
    expect(frame.rowHeights).toHaveLength(TABLE_MAX_ROWS);
    expect(frame.columns).toHaveLength(TABLE_MAX_COLUMNS);
  });

  it('keeps its place in the stack between other elements', async () => {
    const under = { id: 'under', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#ff0000' };
    const over = { id: 'over', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#00ff00' };
    const [doc] = await exported([blank([under, table(), over])]);
    const tree = all(doc, P, 'spTree')[0];
    const order = [...tree.children].filter((node) => ['sp', 'graphicFrame'].includes(node.localName)).map((node) => node.localName);
    expect(order).toEqual(['sp', 'graphicFrame', 'sp']);
  });

  it('sits on a table-layout slide beside that slide\'s own table', async () => {
    const slide = { id: 's1', layout: 'table', title: 'Both', columns: ['A', 'B'], rows: [['1', '2']], elements: [table()] };
    const [doc] = await exported([slide]);
    expect(framesOf(doc)).toHaveLength(2);
    expect(readFrame(framesOf(doc)[1]).text[0]).toEqual(['Region', 'Q1', 'Q2', 'Q3']);
  });

  it('writes a labelled box, not a table, for stored data that is malformed', async () => {
    const [doc] = await exported([blank([table({ rows: [['ragged']] })])]);
    expect(framesOf(doc)).toHaveLength(0);
    const shape = all(doc, P, 'sp').find((sp) => all(sp, A, 't').some((t) => t.textContent === TABLE_PLACEHOLDER.label));
    expect(shape).toBeTruthy();
    const off = all(shape, A, 'off')[0];
    expect([attr(off, 'x'), attr(off, 'y')]).toEqual([320 * EMU_PER_PX, 448 * EMU_PER_PX]);
  });

  it.each([
    ['a negative width', { w: -96 }],
    ['no width', { w: undefined }],
    ['a height of zero', { h: 0 }],
  ])('writes the labelled box, never a native table, for a stored table with %s', async (_, bad) => {
    const [doc] = await exported([blank([table(bad)])]);
    expect(framesOf(doc)).toHaveLength(0);
    const shape = all(doc, P, 'sp').find((sp) => all(sp, A, 't').some((t) => t.textContent === TABLE_PLACEHOLDER.label));
    const ext = all(shape, A, 'ext')[0];
    expect(attr(ext, 'cx')).toBeGreaterThan(0);
    expect(attr(ext, 'cy')).toBeGreaterThan(0);
  });

  it('writes the formatting of a cell and of part of one', async () => {
    const [doc] = await exported([blank([table({ fmt: {
      'columns.1': { runs: [{ text: 'Q', bold: false }, { text: '1', color: '#ff0000', underline: true }] },
      'rows.0.0': { italic: true, fontSize: 40, color: '#0000ff' },
      'rows.0.1': { runs: [{ text: 'stale', bold: true }] },
    } })])]);
    const { cells, text } = readFrame(framesOf(doc)[0]);
    const runs = (cell) => all(cell, A, 'r').map((r) => {
      const rPr = all(r, A, 'rPr')[0];
      return [all(r, A, 't')[0].textContent, rPr.getAttribute('b') === '1', rPr.getAttribute('i') === '1', rPr.getAttribute('u') === 'sng', attr(rPr, 'sz') / 100, all(rPr, A, 'srgbClr')[0].getAttribute('val')];
    });
    const size = attr(all(cells[0][0], A, 'rPr')[0], 'sz') / 100, ink = TABLE_STYLE.ink.slice(1);
    expect(runs(cells[0][1])).toEqual([['Q', false, false, false, size, ink], ['1', true, false, true, size, 'FF0000']]);
    expect(runs(cells[1][0])).toEqual([['North', false, true, false, 15, '0000FF']]);
    expect(runs(cells[1][1])).toEqual([['10', false, false, false, size, ink]]);
    expect(all(cells[0][1], A, 'p')).toHaveLength(1);
    // A paragraph has its properties once, before its runs: PowerPoint may refuse a file with more.
    for (const p of all(doc, A, 'p')) expect([...p.children].map((c) => c.localName).lastIndexOf('pPr')).toBeLessThanOrEqual(0);
    expect(text[2]).toEqual(['South', '8', '9', '']);
  });

  it('writes an empty cell for one formatted in part whose words were cleared', async () => {
    const [doc] = await exported([blank([table({ rows: [['', '10', '12', '15'], ['South', '8', '9', '']], fmt: { 'rows.0.0': { runs: [{ text: '', bold: true }] } } })])]);
    expect(readFrame(framesOf(doc)[0]).text[1]).toEqual(['', '10', '12', '15']);
  });

  it('keeps repeated spaces in a cell', async () => {
    const [doc] = await exported([blank([table({ columns: ['c  d', 'Q1', 'Q2', 'Q3'] })])]);
    expect(readFrame(framesOf(doc)[0]).text[0][0]).toBe('c  d');
  });

  it('ignores a rotation, flip or opacity that a stored table should not carry', async () => {
    const [doc] = await exported([blank([table({ rot: 30, flipH: true, opacity: 40 })])]);
    expect(readFrame(framesOf(doc)[0]).turned).toBe(false);
    expect(all(framesOf(doc)[0], A, 'alpha')).toHaveLength(0);
  });
});
