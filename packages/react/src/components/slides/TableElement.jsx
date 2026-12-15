import React from 'react';
import { TABLE_PLACEHOLDER, TABLE_STYLE, isTableData, tableMetrics, tableRowCount } from '@stagecraft/core/lib/tableData.js';

const RULE = `1px solid ${TABLE_STYLE.rule}`;

// A table element: a grid of equal tracks filling the element's box. A cell shows one line and cuts the rest
// off with an ellipsis, so text can never change the table's size; the whole string stays in the deck.
export default function TableElement({ el }) {
  const box = { position: 'absolute', left: el.x, top: el.y, width: el.w, height: el.h, boxSizing: 'border-box' };
  if (!isTableData(el)) {
    return (
      <div style={{ ...box, display: 'grid', placeItems: 'center', background: TABLE_PLACEHOLDER.fill, color: TABLE_PLACEHOLDER.ink, fontFamily: 'var(--f-mono)', fontSize: TABLE_PLACEHOLDER.fontSize }}>
        {TABLE_PLACEHOLDER.label}
      </div>
    );
  }
  const { rowH, fontSize, padX } = tableMetrics(el);
  const lines = [el.columns, ...el.rows];
  const lastRow = lines.length - 1;
  const lastColumn = el.columns.length - 1;
  return (
    <div role="table" style={{
      ...box, display: 'grid', overflow: 'hidden',
      gridTemplateColumns: `repeat(${el.columns.length}, minmax(0, 1fr))`,
      gridTemplateRows: `repeat(${tableRowCount(el)}, minmax(0, 1fr))`,
      border: RULE, fontSize, fontFamily: 'var(--f-sans)', color: TABLE_STYLE.ink,
    }}>
      {lines.map((line, row) => (
        <div role="row" key={row} style={{ display: 'contents' }}>
          {line.map((text, column) => (
            <div role={row === 0 ? 'columnheader' : 'cell'} key={column} style={{
              display: 'flex', alignItems: 'center', minWidth: 0, minHeight: 0, boxSizing: 'border-box',
              padding: `0 ${padX}px`, overflow: 'hidden',
              background: row === 0 ? TABLE_STYLE.headerFill : TABLE_STYLE.bodyFill,
              color: TABLE_STYLE.ink,
              fontWeight: row === 0 ? TABLE_STYLE.headerWeight : TABLE_STYLE.bodyWeight,
              borderRight: column < lastColumn ? RULE : undefined,
              borderBottom: row < lastRow ? RULE : undefined,
            }}>
              {/* The ellipsis needs a block of its own: text placed straight in a flex container is not cut. */}
              <span style={{ flex: 1, minWidth: 0, lineHeight: `${Math.min(rowH, fontSize * 1.3)}px`, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
                {text}
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
