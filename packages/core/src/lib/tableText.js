// A table element's cells as text. A cell is formatted by the element's `fmt`, with the keys and the records that the cells
// of a Table layout have in a slide's (slideFmt.js): a record for the whole cell, and `runs` for part of its words.
import { TABLE_STYLE, isTableData, oneLine, tableMetrics } from './tableData.js';
import { drawnFmt, fmtKey, fmtRuns, isFmtRecord, isFormattableKey, openField, soundFmt, typedFieldPatch, wordsAt } from './slideFmt.js';
import { withParagraphs } from './richText.js';

/** Where a cell's words are in its table; `row` counts from the header. */
export const cellPath = (row, column) => (row === 0 ? ['columns', column] : ['rows', row - 1, column]);

/** Whether a key of a `fmt` is a cell's. */
export const isCellKey = (key) => /^(columns|rows)\./.test(key) && isFormattableKey(key);

/** Whether `v` is a table element's `fmt`. */
export const isTableFmt = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
  && Object.entries(v).every(([key, record]) => isCellKey(key) && isFmtRecord(record));

/** The formatting of the cells there are in `table`, or a slide with its cells, as an element's: { fmt }, or {} with none. */
export function cellsFmt(table) {
  const kept = Object.entries(soundFmt(table)).filter(([key]) => isCellKey(key) && (!isTableData(table) || wordsAt(table, key) !== undefined));
  return kept.length ? { fmt: Object.fromEntries(kept) } : {};
}

/** The text element that draws a cell, in the cell inside its side padding: one line, to be cut to its width. */
export function tableCellText(table, row, column) {
  const { rowH, colW, fontSize, padX } = tableMetrics(table);
  const key = fmtKey(cellPath(row, column)), words = wordsAt(table, key), record = table.fmt?.[key];
  const own = drawnFmt(record), weight = own.bold ? 700 : row === 0 ? TABLE_STYLE.headerWeight : TABLE_STYLE.bodyWeight;
  const el = {
    type: 'text', x: table.x + column * colW + padX, y: table.y + row * rowH, w: colW - 2 * padX, h: rowH,
    content: oneLine(words), color: TABLE_STYLE.ink, fontSize, valign: 'middle', ...own, weight, bold: weight >= 600,
  };
  const runs = fmtRuns(record, words);
  return runs ? withParagraphs(el, [{ runs: runs.map((r) => ({ ...r, text: oneLine(r.text) })) }]) : el;
}

/** Whether a cell is drawn in any other type than its row's. */
export function isCellFormatted(table, row, column) {
  const key = fmtKey(cellPath(row, column)), record = table.fmt?.[key];
  return Object.keys(drawnFmt(record)).length > 0 || fmtRuns(record, wordsAt(table, key)) !== undefined;
}

/** What typing in a cell starts from (openField). */
export function openCell(table, row, column) {
  const path = cellPath(row, column);
  return openField(table, { path, words: oneLine(wordsAt(table, fmtKey(path))), exact: true });
}

/** The table with what was typed in a cell: `edit` is typedFieldPatch's. The same one if nothing was, or the cell is gone. */
export function typedCell(table, edit) {
  const patch = typedFieldPatch(table, edit);
  return patch && Object.keys(patch).length ? { ...table, ...patch } : table;
}
