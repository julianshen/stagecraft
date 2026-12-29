// The data of a table element: `columns` is the first row (the header, by convention) and `rows` the others,
// every cell a string and every row as long as the header. Counts here are TOTAL rows, header included, as the
// size picker and PowerPoint show them. No imports, so the element geometry, the patch gate and the editors can
// all share these rules.
export const TABLE_MAX_COLUMNS = 10;
export const TABLE_MAX_ROWS = 21;
// The smallest a column or a row may be drawn, in slide px.
export const TABLE_MIN_TRACK = 24;
export const TABLE_DEFAULT_W = 1280;
export const TABLE_DEFAULT_ROW_H = 64;

// A table carries its cells, their formatting (`fmt`: tableText.js) and its box, nothing else: rotation, flips, opacity, shadow, fill and stroke have no
// counterpart in the exported PowerPoint table, so they are never stored on one.
export const TABLE_KEYS = Object.freeze(['id', 'type', 'x', 'y', 'w', 'h', 'groupId', 'columns', 'rows', 'fmt']);

const boundedCount = (value, max) => (Number.isInteger(value) ? Math.min(Math.max(value, 1), max) : 1);
const emptyRow = (columnCount) => Array.from({ length: columnCount }, () => '');

export function createTableData(rowCount, columnCount) {
  const columns = emptyRow(boundedCount(columnCount, TABLE_MAX_COLUMNS));
  const bodyRows = boundedCount(rowCount, TABLE_MAX_ROWS) - 1;
  return { columns, rows: Array.from({ length: bodyRows }, () => emptyRow(columns.length)) };
}

// Array.from turns a hole into undefined, which `every` would otherwise skip.
const isStringRow = (row, length) => Array.isArray(row) && row.length === length
  && Array.from(row).every((cell) => typeof cell === 'string');

export function isTableData(value) {
  const { columns, rows } = value ?? {};
  return Array.isArray(columns) && columns.length >= 1 && columns.length <= TABLE_MAX_COLUMNS
    && isStringRow(columns, columns.length)
    && Array.isArray(rows) && rows.length < TABLE_MAX_ROWS
    && Array.from(rows).every((row) => isStringRow(row, columns.length));
}

export const tableRowCount = (table) => table.rows.length + 1;

// The header then the body, as each cell is shown: on one line, so each line break reads as a space. Every other
// character is kept, repeated spaces included, and every surface draws these strings as they are. The stored
// string keeps its line breaks.
export const oneLine = (text) => text.replace(/\r\n?|\n/g, ' ');
/** Runs of a cell's words the same way; a line break that two of them share is one. */
export const oneLineRuns = (runs) => runs.map((run, i) => ({
  ...run, text: oneLine(run.text.endsWith('\r') && runs[i + 1]?.text.startsWith('\n') ? run.text.slice(0, -1) : run.text),
})).filter((run, i) => run.text || !runs[i].text); // (an emptied cell has an empty run, which holds its type)
export const tableLines = (table) => [table.columns, ...table.rows].map((line) => line.map(oneLine));

const PLACEHOLDER_BOX = Object.freeze({ w: 320, h: 120 });
const positive = (value) => Number.isFinite(value) && value > 0;

// What every surface draws for a table: its box and its lines. A deck loaded from storage skips the gate, so a
// stored table may have malformed cells or a box that cannot be drawn (a negative, zero or missing size, a
// position that is not a number). It then has no lines, which each surface shows as a labelled placeholder, in
// the table's own box where that is usable and a default-sized one where it is not. Storage is never changed.
export function tableDisplay(table) {
  const boxOk = Number.isFinite(table.x) && Number.isFinite(table.y) && positive(table.w) && positive(table.h);
  const box = {
    x: Number.isFinite(table.x) ? table.x : 0,
    y: Number.isFinite(table.y) ? table.y : 0,
    w: positive(table.w) ? table.w : PLACEHOLDER_BOX.w,
    h: positive(table.h) ? table.h : PLACEHOLDER_BOX.h,
  };
  return { box, lines: boxOk && isTableData(table) ? tableLines(table) : null };
}

export const tableMinSize = (table) => ({
  w: table.columns.length * TABLE_MIN_TRACK,
  h: tableRowCount(table) * TABLE_MIN_TRACK,
});

// A table paints its own cells, so it reads the same on a light, dark or coloured slide, and the canvas, the
// thumbnails and the exported PowerPoint table all use these values.
export const TABLE_STYLE = Object.freeze({
  headerFill: '#F1EFEA', bodyFill: '#FFFFFF', ink: '#15171C', rule: '#D5D2CA', headerWeight: 600, bodyWeight: 400,
});
/** What a cell's row gives it: its fill, and the weight of its text. */
export const tableRowStyle = (row) => (row === 0
  ? { fill: TABLE_STYLE.headerFill, weight: TABLE_STYLE.headerWeight } : { fill: TABLE_STYLE.bodyFill, weight: TABLE_STYLE.bodyWeight });
// What a stored table with malformed data shows in its box: visible, never repaired silently.
export const TABLE_PLACEHOLDER = Object.freeze({ fill: '#eceae4', ink: '#9a978f', label: 'Invalid table', fontSize: 18 });

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

// The equal tracks of a table's box and the text that fits them, in slide px: text is 42 % of the row height
// within 14–28 px, and a cell's side padding a quarter of the row within 4–16 px but at most a quarter of the
// column.
export function tableMetrics(table) {
  const rowH = table.h / tableRowCount(table);
  const colW = table.w / table.columns.length;
  return {
    rowH, colW,
    fontSize: clamp(rowH * 0.42, 14, 28),
    padX: Math.min(clamp(rowH * 0.25, 4, 16), colW / 4),
  };
}
