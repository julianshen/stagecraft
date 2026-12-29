import React from 'react';
import { textParagraphs } from '@stagecraft/core/lib/richText.js';
import { isCellFormatted, tableCellText } from '@stagecraft/core/lib/tableText.js';
import { TABLE_PLACEHOLDER, TABLE_STYLE, tableDisplay, tableMetrics } from '@stagecraft/core/lib/tableData.js';
import TextParagraphs from './TextParagraphs.jsx';

// One slide pixel, or one device pixel where the slide is scaled down so far that a slide pixel would come out
// thinner (a phone): Safari leaves out rules thinner than a device pixel. ScaledSlide sets the variable.
const RULE_WIDTH = 'max(1px, var(--sc-device-px, 1px))';
// One line, every space of it, cut at the cell's edge.
const ONE_LINE = { overflow: 'hidden', whiteSpace: 'pre', textOverflow: 'ellipsis' };
const RULE = `${RULE_WIDTH} solid ${TABLE_STYLE.rule}`;

// A table element: a grid of equal tracks filling the element's box. A cell shows one line and cuts the rest
// off with an ellipsis, so text can never change the table's size; the whole string stays in the deck.
export default function TableElement({ el }) {
  const { box, lines } = tableDisplay(el);
  const frame = { position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, boxSizing: 'border-box' };
  if (!lines) {
    return (
      <div style={{ ...frame, display: 'grid', placeItems: 'center', background: TABLE_PLACEHOLDER.fill, color: TABLE_PLACEHOLDER.ink, fontFamily: 'var(--f-mono)', fontSize: TABLE_PLACEHOLDER.fontSize }}>
        {TABLE_PLACEHOLDER.label}
      </div>
    );
  }
  const { rowH, fontSize, padX } = tableMetrics(el);
  const columns = `repeat(${lines[0].length}, minmax(0, 1fr))`;
  const lastRow = lines.length - 1;
  const lastColumn = lines[0].length - 1;
  return (
    // The outside rule is an outline inside the box: a border would take its width from the tracks, which the
    // canvas and the exported table do not.
    <div role="table" style={{
      ...frame, display: 'grid', overflow: 'hidden',
      gridTemplateRows: `repeat(${lines.length}, minmax(0, 1fr))`,
      outline: RULE, outlineOffset: `calc(-1 * ${RULE_WIDTH})`, fontSize, fontFamily: 'var(--f-sans)', color: TABLE_STYLE.ink,
    }}>
      {lines.map((line, row) => (
        <div role="row" key={row} style={{ display: 'grid', gridTemplateColumns: columns }}>
          {line.map((text, column) => (
            <div role={row === 0 ? 'columnheader' : 'cell'} key={column} style={{
              display: 'flex', alignItems: 'center', boxSizing: 'border-box',
              padding: `0 ${padX}px`, overflow: 'hidden',
              background: row === 0 ? TABLE_STYLE.headerFill : TABLE_STYLE.bodyFill,
              fontWeight: row === 0 ? TABLE_STYLE.headerWeight : TABLE_STYLE.bodyWeight,
              borderRight: column < lastColumn ? RULE : undefined,
              borderBottom: row < lastRow ? RULE : undefined,
            }}>
              {/* The ellipsis needs a block of its own: text placed straight in a flex container is not cut.
                  `pre` keeps repeated spaces, as the canvas and the export do; the lines hold no line breaks. */}
              {isCellFormatted(el, row, column)
                ? <TextParagraphs paragraphs={textParagraphs(tableCellText(el, row, column))} line={ONE_LINE} />
                : <span style={{ flex: 1, lineHeight: `${Math.min(rowH, fontSize * 1.3)}px`, ...ONE_LINE }}>{text}</span>}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
