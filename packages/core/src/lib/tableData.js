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

// A table carries its cells and its box, nothing else: rotation, flips, opacity, shadow, fill and stroke have no
// counterpart in the exported PowerPoint table, so they are never stored on one.
export const TABLE_KEYS = Object.freeze(['id', 'type', 'x', 'y', 'w', 'h', 'groupId', 'columns', 'rows']);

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

// The header then the body, as each cell is shown: on one line, so a line break and the space round it read as
// one space (what `white-space: nowrap` does in the DOM). The stored string keeps its line breaks.
const oneLine = (text) => text.replace(/[^\S\r\n]*[\r\n]+\s*/g, ' ');
export const tableLines = (table) => [table.columns, ...table.rows].map((line) => line.map(oneLine));

export const tableMinSize = (table) => ({
  w: table.columns.length * TABLE_MIN_TRACK,
  h: tableRowCount(table) * TABLE_MIN_TRACK,
});

// A table paints its own cells, so it reads the same on a light, dark or coloured slide, and the canvas, the
// thumbnails and the exported PowerPoint table all use these values.
export const TABLE_STYLE = Object.freeze({
  headerFill: '#F1EFEA', bodyFill: '#FFFFFF', ink: '#15171C', rule: '#D5D2CA', headerWeight: 600, bodyWeight: 400,
});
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
