// The browser's own drawing of what core lays out, for the parity suites: a graphic as SVG, and a text box and a table as
// HTML. The canvas painter's picture is held to it.
import React, { useId } from 'react';
import { sectorPath } from '../../packages/core/src/lib/chartGraphic.js';
import { lineSpacingOf, textTypeStyle, valignOf } from '../../packages/core/src/lib/elements.js';
import { textParagraphs } from '../../packages/core/src/lib/richText.js';
import { TABLE_STYLE, tableDisplay, tableMetrics, tableRowStyle } from '../../packages/core/src/lib/tableData.js';
import { formattedCell } from '../../packages/core/src/lib/tableText.js';

/** A chart's or a roadmap's graphic (core lib/chartGraphic.js) as SVG, scaled to the width it is given. */
export function GraphicSvg({ graphic }) {
  const gid = 'g' + useId().replace(/:/g, '');
  const gradients = graphic.items.map((it, i) => it.gradient && (
    <linearGradient key={i} id={`${gid}-${i}`} x1="0" y1="0" x2="0" y2="1">
      {it.gradient.stops.map(([offset, opacity]) => <stop key={offset} offset={offset} stopColor={it.gradient.color} stopOpacity={opacity}/>)}
    </linearGradient>
  )).filter(Boolean);
  return (
    <svg viewBox={`0 0 ${graphic.w} ${graphic.h}`} width="100%" style={{ display: 'block' }}>
      {gradients.length > 0 && <defs>{gradients}</defs>}
      {graphic.items.map((it, i) => <GraphicItem key={i} it={it} gradient={`url(#${gid}-${i})`}/>)}
    </svg>
  );
}

const pointsPath = (points, closed) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join(' ') + (closed ? ' Z' : '');

function GraphicItem({ it, gradient }) {
  switch (it.kind) {
    case 'rect':
      return <rect x={it.x} y={it.y} width={it.w} height={it.h} rx={it.rx} fill={it.fill} opacity={it.opacity}/>;
    case 'line':
      return <line x1={it.x1} x2={it.x2} y1={it.y1} y2={it.y2} stroke={it.stroke} strokeWidth={it.width} strokeDasharray={it.dash?.join(' ')}/>;
    case 'path':
      return <path d={pointsPath(it.points, it.closed)} fill={it.gradient ? gradient : it.fill ?? 'none'} fillOpacity={it.fillOpacity} stroke={it.stroke} strokeWidth={it.width}/>;
    case 'circle':
      return <circle cx={it.cx} cy={it.cy} r={it.r} fill={it.fill} stroke={it.stroke} strokeWidth={it.width}/>;
    case 'sector':
      return <path d={sectorPath(it)} fill={it.fill}/>;
    default: // text
      return <text x={it.x} y={it.y} textAnchor={it.anchor} fontSize={it.font.fontSize} fontFamily={it.font.fontFamily} fontWeight={it.font.fontWeight} fill={it.fill}>{it.text}</text>;
  }
}

// A run on the page: its type, and what only a run has. A raised or lowered one takes no part in its line's height.
const runCss = (run) => ({
  ...textTypeStyle(run), textAlign: undefined, lineHeight: run.raise ? 0 : 'inherit',
  textDecoration: [run.underline && 'underline', run.strike && 'line-through'].filter(Boolean).join(' ') || 'none',
  ...(run.highlight && { background: run.highlight }),
  ...(run.raise && { position: 'relative', top: -run.raise }), // (vertical-align could make the line higher)
});
// Formatted text (core lib/richText.js). A paragraph's own font size is its smallest run's, so that its lines are as
// high as the type on them; its bullet stands in the room before the first line and takes none from it.
// `line` is more style for each paragraph.
function TextParagraphs({ paragraphs, line }) {
  return (
    <div style={{ width: '100%', minWidth: 0 }}>
      {paragraphs.map((p, i) => (
        <div key={i} style={{ fontSize: p.size, textAlign: p.align ?? 'left', lineHeight: lineSpacingOf(p), paddingLeft: p.left, textIndent: p.firstLine, paddingTop: p.before, paddingBottom: p.after, ...line }}>
          {p.label && (
            <span style={{ ...textTypeStyle(p.runs[0]), textDecoration: 'none', lineHeight: 'inherit', textAlign: 'left', whiteSpace: 'nowrap', display: 'inline-block', boxSizing: 'border-box', minWidth: p.hanging, paddingRight: p.gap, marginLeft: -p.hanging }}>
              {p.label}
            </span>
          )}
          {p.runs.map((run, k) => <span key={k} style={runCss(run)}>{run.text || <br />}</span>)}
          {p.runs.at(-1).text.endsWith('\n') && <br />}{/* the line after it, which a page leaves out at the end of a block */}
        </div>
      ))}
    </div>
  );
}

// One line, every space of it, cut at the cell's edge.
const ONE_LINE = { overflow: 'hidden', whiteSpace: 'pre', textOverflow: 'ellipsis' };
const RULE = `1px solid ${TABLE_STYLE.rule}`;

// A table element: a grid of equal tracks filling the element's box. A cell shows one line and cuts the rest
// off with an ellipsis, so text can never change the table's size; the whole string stays in the deck.
function HtmlTable({ el }) {
  const { box, lines } = tableDisplay(el);
  const frame = { position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, boxSizing: 'border-box' };
  const { rowH, fontSize, padX } = tableMetrics(el);
  const columns = `repeat(${lines[0].length}, minmax(0, 1fr))`;
  const lastRow = lines.length - 1;
  const lastColumn = lines[0].length - 1;
  const drawn = (text, row, column) => {
    const cell = formattedCell(el, row, column);
    return cell ? <TextParagraphs paragraphs={textParagraphs(cell)} line={ONE_LINE} />
      : <span style={{ flex: 1, lineHeight: `${Math.min(rowH, fontSize * 1.3)}px`, ...ONE_LINE }}>{text}</span>;
  };
  return (
    // The outside rule is an outline inside the box: a border would take its width from the tracks, which the
    // canvas and the exported table do not.
    <div style={{
      ...frame, display: 'grid', overflow: 'hidden',
      gridTemplateRows: `repeat(${lines.length}, minmax(0, 1fr))`,
      outline: RULE, outlineOffset: -1, fontSize, fontFamily: 'var(--f-sans)', color: TABLE_STYLE.ink,
    }}>
      {lines.map((line, row) => (
        <div key={row} style={{ display: 'grid', gridTemplateColumns: columns }}>
          {line.map((text, column) => (
            <div key={column} style={{
              display: 'flex', alignItems: 'center', boxSizing: 'border-box',
              padding: `0 ${padX}px`, overflow: 'hidden',
              background: tableRowStyle(row).fill,
              fontWeight: tableRowStyle(row).weight,
              borderRight: column < lastColumn ? RULE : undefined,
              borderBottom: row < lastRow ? RULE : undefined,
            }}>
              {/* The ellipsis needs a block of its own: text placed straight in a flex container is not cut.
                  `pre` keeps repeated spaces, as the canvas and the export do; the lines hold no line breaks. */}
              {drawn(text, row, column)}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

const FLEX_FOR_VALIGN = { top: 'flex-start', middle: 'center', bottom: 'flex-end' };

/** A text box with formatted text, or a table, where it stands on the slide. */
export function HtmlElement({ el }) {
  if (el.type === 'table') return <HtmlTable el={el} />;
  return (
    <div style={{ position: 'absolute', left: el.x, top: el.y, width: el.w, height: el.h, display: 'flex', alignItems: FLEX_FOR_VALIGN[valignOf(el)], ...textTypeStyle(el), textDecoration: 'none', whiteSpace: 'pre-wrap', overflow: 'hidden' }}>
      <TextParagraphs paragraphs={textParagraphs(el)} />
    </div>
  );
}
