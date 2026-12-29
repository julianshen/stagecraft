// Edits to a table element. Each returns a new element, or the SAME element when the edit does not apply (an
// unchanged cell, a target that is not there, a limit reached, a table whose stored data is malformed), so a
// caller can skip the history entry.
import { clampElement } from './elements.js';
import { TABLE_KEYS, TABLE_MAX_COLUMNS, TABLE_MAX_ROWS, isTableData, tableRowCount } from './tableData.js';
import { fieldPatch } from './fieldPatch.js';
import { remapTableFmt, retireRuns, retypeFmt, soundFmt, wordsAt } from './slideFmt.js';
import { cellPath, isCellKey, isTableFmt } from './tableText.js';
import { jsonEqual } from './jsonEqual.js';

const removeAt = (array, index) => array.filter((_, i) => i !== index);
const has = (array, index) => Number.isInteger(index) && index >= 0 && index < array.length;

// `row` counts from the header: row 0 is `columns`, row n is `rows[n - 1]`.
export const getTableCell = (table, row, column) => (row === 0 ? table.columns[column] : table.rows[row - 1]?.[column]);

// The formatting of the cell takes the new words, as someone types them.
export function setTableCell(table, row, column, text) {
  if (!isTableData(table) || typeof text !== 'string' || !has(table.columns, column) || !(row === 0 || has(table.rows, row - 1))) return table;
  return getTableCell(table, row, column) === text ? table : { ...table, ...retypeFmt(table, fieldPatch(table, cellPath(row, column), text)) };
}

// A table that gains a track grows to keep every track at its minimum, then moves back inside the slide
// (`bounds`, its size: slideDims; 1920 × 1080 when absent).
export function addTableRow(table, { bounds } = {}) {
  if (!isTableData(table) || tableRowCount(table) >= TABLE_MAX_ROWS) return table;
  return clampElement({ ...table, rows: [...table.rows, table.columns.map(() => '')] }, { bounds });
}

export function addTableColumn(table, { bounds } = {}) {
  if (!isTableData(table) || table.columns.length >= TABLE_MAX_COLUMNS) return table;
  return clampElement({ ...table, columns: [...table.columns, ''], rows: table.rows.map((row) => [...row, '']) }, { bounds });
}

// The formatting of the cells left when a body row or a column goes.
function fmtWithout(table, body, column) {
  const left = (list, gone) => [...list.keys()].filter((i) => i !== gone);
  return table.fmt && { fmt: remapTableFmt(table.fmt, left(table.rows, body), left(table.columns, column)) };
}

export function deleteTableRow(table, row) {
  const body = row - 1;
  return isTableData(table) && has(table.rows, body) ? { ...table, rows: removeAt(table.rows, body), ...fmtWithout(table, body) } : table;
}

export function deleteTableColumn(table, column) {
  if (!isTableData(table) || table.columns.length <= 1 || !has(table.columns, column)) return table;
  return { ...table, columns: removeAt(table.columns, column), rows: table.rows.map((row) => removeAt(row, column)), ...fmtWithout(table, null, column) };
}

// A manual edit (a drag, a typed size, the cell editor) does not pass the patch gate, so a table checks its own,
// and what it returns is a table the gate accepts:
//  - only what a table carries is kept, from the element and from `patch`; its id and type never change;
//  - the box must be finite, keeps its minimum and stays on the slide;
//  - a NEW group tag must be a non-empty string (a stored empty tag means ungrouped and is left as it is);
//  - cells are taken only when they differ from the table's own and make a whole table. A gesture sends the whole
//    moved element, so cells that have not changed are not an edit: a table whose stored data is malformed can
//    still be moved and resized;
//  - the formatting of cells (`fmt`) goes with its cell, and a cell's runs with the words they spell; {} takes off all of it.
// A patch that would break the table, or that changes nothing, returns the SAME element. No patch turns another
// element into a table; any other patch to another element merges, and a field it gives as undefined goes. Words that
// come without `paragraphs` are plain text: the formatted ones they replace go.
export function mergeElementPatch(el, patch, { bounds } = {}) {
  if (el.type !== 'table') {
    if (patch.type === 'table') return el;
    const plain = 'content' in patch && !('paragraphs' in patch) && { paragraphs: undefined };
    return Object.fromEntries(Object.entries({ ...el, ...plain, ...patch }).filter(([, value]) => value !== undefined));
  }
  if (patch.type !== undefined && patch.type !== 'table') return el;
  const changed = (key) => patch[key] !== undefined && !jsonEqual(patch[key], el[key]);
  if (changed('groupId') && !(typeof patch.groupId === 'string' && patch.groupId)) return el;
  if (changed('fmt') && !isTableFmt(patch.fmt)) return el;
  const merged = {};
  for (const key of TABLE_KEYS) {
    const value = key !== 'id' && key !== 'type' && changed(key) ? patch[key] : el[key];
    if (value !== undefined) merged[key] = value;
  }
  const finiteBox = ['x', 'y', 'w', 'h'].every((key) => Number.isFinite(merged[key]));
  const cellsChange = changed('columns') || changed('rows');
  if (!finiteBox || (cellsChange && !isTableData(merged))) return el;
  if (cellsChange || 'fmt' in merged) {
    const { fmt, ...bare } = retireRuns(el, merged);
    const kept = Object.entries(soundFmt({ fmt })).filter(([key]) => isCellKey(key) && (!isTableData(bare) || wordsAt(bare, key) !== undefined));
    Object.assign(merged, { fmt: Object.fromEntries(kept) });
    if (!kept.length) delete merged.fmt;
  }
  const next = clampElement(merged, { bounds });
  return jsonEqual(next, el) ? el : next;
}
