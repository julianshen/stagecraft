// A table element's cells as text. A cell is formatted by the element's `fmt`, with the keys and the records that the cells
// of a Table layout have in a slide's (slideFmt.js): a record for the whole cell, and `runs` for part of its words.
import { TABLE_STYLE, isTableData, oneLine, tableMetrics, tableRowStyle } from './tableData.js';
import { drawnFmt, fmtKey, fmtRuns, isFmtMap, isFormattableKey, openField, soundFmt, typedFieldPatch, wordsAt } from './slideFmt.js';
import { withParagraphs } from './richText.js';

/** Where a cell's words are in its table; `row` counts from the header. */
export const cellPath = (row, column) => (row === 0 ? ['columns', column] : ['rows', row - 1, column]);

/** A cell's words, as they are stored. */
export const getTableCell = (table, row, column) => wordsAt(table, fmtKey(cellPath(row, column)));

/** Whether a key of a `fmt` is a cell's. */
export const isCellKey = (key) => /^(columns|rows)\./.test(key) && isFormattableKey(key);

/** Whether `v` is a table element's `fmt`. */
export const isTableFmt = (v) => isFmtMap(v, isCellKey);

/** The formatting of the cells there are in `table`, or a slide with its cells, as an element's: { fmt }, or {} with none. */
export function cellsFmt(table) {
  const whole = isTableData(table);
  const kept = Object.entries(soundFmt(table)).filter(([key]) => isCellKey(key) && (!whole || wordsAt(table, key) !== undefined));
  return kept.length ? { fmt: Object.fromEntries(kept) } : {};
}

/** The text element that draws a cell, in the cell inside its side padding: one line (`nowrap`), to be cut to its width. */
export function tableCellText(table, row, column) {
  const { rowH, colW, fontSize, padX } = tableMetrics(table);
  const words = getTableCell(table, row, column), record = table.fmt?.[fmtKey(cellPath(row, column))];
  const own = drawnFmt(record), weight = own.bold ? 700 : tableRowStyle(row).weight;
  const el = {
    type: 'text', x: table.x + column * colW + padX, y: table.y + row * rowH, w: colW - 2 * padX, h: rowH,
    content: oneLine(words), color: TABLE_STYLE.ink, fontSize, valign: 'middle', nowrap: true, ...own, weight, bold: weight >= 600,
  };
  const runs = fmtRuns(record, words);
  return runs ? withParagraphs(el, [{ runs: runs.map((r) => ({ ...r, text: oneLine(r.text) })) }]) : el;
}

/** The same for a cell that is formatted; null for one in its row's own type, which a surface draws in its own way. */
export function formattedCell(table, row, column) {
  const record = table.fmt?.[fmtKey(cellPath(row, column))];
  if (!record || !(Object.keys(drawnFmt(record)).length || fmtRuns(record, getTableCell(table, row, column)))) return null;
  return tableCellText(table, row, column);
}

/** What typing in a cell starts from (openField). */
export function openCell(table, row, column) {
  return openField(table, { path: cellPath(row, column), words: oneLine(getTableCell(table, row, column)), exact: true });
}

/** The table with what was typed in a cell: `edit` is typedFieldPatch's. The same one if nothing was, or the cell is gone. */
export function typedCell(table, edit) {
  const patch = typedFieldPatch(table, edit);
  return patch && Object.keys(patch).length ? { ...table, ...patch } : table;
}
