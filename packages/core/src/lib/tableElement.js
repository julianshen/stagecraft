// Edits to a table element. Each returns a new element, or the SAME element when the edit does not apply (an
// unchanged cell, a target that is not there, a limit reached), so a caller can skip the history entry.
import { clampElement } from './elements.js';
import { TABLE_KEYS, TABLE_MAX_COLUMNS, TABLE_MAX_ROWS, isTableData, tableRowCount } from './tableData.js';

export * from './tableData.js';

const replaceAt = (array, index, value) => array.map((item, i) => (i === index ? value : item));
const removeAt = (array, index) => array.filter((_, i) => i !== index);
const has = (array, index) => Number.isInteger(index) && index >= 0 && index < array.length;

// `row` counts from the header: row 0 is `columns`, row n is `rows[n - 1]`.
export function setTableCell(table, row, column, text) {
  if (typeof text !== 'string' || !has(table.columns, column)) return table;
  if (row === 0) {
    return table.columns[column] === text ? table : { ...table, columns: replaceAt(table.columns, column, text) };
  }
  const body = row - 1;
  if (!has(table.rows, body) || table.rows[body][column] === text) return table;
  return { ...table, rows: replaceAt(table.rows, body, replaceAt(table.rows[body], column, text)) };
}

// A table that gains a track grows to keep every track at its minimum, then moves back inside the slide.
export function addTableRow(table) {
  if (tableRowCount(table) >= TABLE_MAX_ROWS) return table;
  return clampElement({ ...table, rows: [...table.rows, table.columns.map(() => '')] });
}

export function addTableColumn(table) {
  if (table.columns.length >= TABLE_MAX_COLUMNS) return table;
  return clampElement({ ...table, columns: [...table.columns, ''], rows: table.rows.map((row) => [...row, '']) });
}

export function deleteTableRow(table, row) {
  const body = row - 1;
  return has(table.rows, body) ? { ...table, rows: removeAt(table.rows, body) } : table;
}

export function deleteTableColumn(table, column) {
  if (table.columns.length <= 1 || !has(table.columns, column)) return table;
  return { ...table, columns: removeAt(table.columns, column), rows: table.rows.map((row) => removeAt(row, column)) };
}

// A manual edit (a drag, a typed size, the cell editor) does not pass the patch gate, so a table checks its own:
// only what a table carries is taken from `patch`, the result must still be a whole table with a finite box, and
// the box keeps its minimum and stays on the slide. A patch that would break the table returns the SAME element.
// Any other element merges the patch as it always has.
export function mergeElementPatch(el, patch) {
  if (el.type !== 'table') return { ...el, ...patch };
  if (patch.type !== undefined && patch.type !== 'table') return el;
  const merged = { ...el };
  for (const key of TABLE_KEYS) if (patch[key] !== undefined) merged[key] = patch[key];
  const finiteBox = ['x', 'y', 'w', 'h'].every((key) => Number.isFinite(merged[key]));
  return finiteBox && isTableData(merged) ? clampElement(merged) : el;
}
