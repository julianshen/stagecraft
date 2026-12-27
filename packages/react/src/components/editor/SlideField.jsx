import { textTypeStyle } from '@stagecraft/core/lib/elements.js';
import { TABLE_STYLE, tableMetrics } from '@stagecraft/core/lib/tableData.js';
import { useLayoutSize } from '../../ui/layoutSize.jsx';
import { SELECTION, rotStyle } from './slideChrome.js';

// The lift of a field typing on the slide off what it covers.
const FIELD_SHADOW = '0 4px 12px rgba(0,0,0,0.18)';

/**
 * The field that types in `edited`, a text box or a table's cell (`field`, from useSlideTyping), over the slide in
 * `frame`, at `scale` screen px per slide px.
 */
export default function SlideField({ edited, field: { draft, props }, scale, frame }) {
  const layoutSize = useLayoutSize();
  // With a mouse the field sits exactly on the box or the cell, at its own type, scaled: the text is typed
  // where it shows. On a phone layout or a touch screen that type is too small to read or type in, so the
  // field is a 16 px card over it (below 16 px a phone zooms the page), big enough to type in and kept
  // inside the slide.
  const coarse = layoutSize.size === 'compact' || layoutSize.short
    || (typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches));
  const frameW = frame?.clientWidth ?? 0;
  const frameH = frame?.clientHeight ?? 0;
  const insideFrame = (left, top, width, height) => {
    const w = Math.min(frameW, width);
    const h = Math.min(frameH, height);
    return { left: Math.max(0, Math.min(left, frameW - w)), top: Math.max(0, Math.min(top, frameH - h)), width: w, height: h };
  };
  const chrome = { position: 'absolute', border: 'none', outline: `2px solid ${SELECTION}`, borderRadius: 2, zIndex: 3 };
  if (draft.kind === 'text') {
    const t = textTypeStyle(edited);
    const style = coarse
      ? {
        ...insideFrame(edited.x * scale, edited.y * scale, Math.max(edited.w * scale, 160), Math.max(edited.h * scale, 64)),
        fontFamily: t.fontFamily, fontSize: 16, color: TABLE_STYLE.ink, background: 'white', padding: 8, boxShadow: FIELD_SHADOW,
      }
      : {
        left: edited.x * scale, top: edited.y * scale, width: edited.w * scale, height: edited.h * scale,
        ...rotStyle(edited.rot), ...t, fontSize: t.fontSize * scale,
        ...(t.letterSpacing != null && { letterSpacing: t.letterSpacing * scale }), background: 'transparent', padding: 0,
      };
    return <textarea {...props} className="text-box-field" aria-label="Text box" style={{ ...chrome, resize: 'none', overflow: 'hidden', ...style }} />;
  }
  const { rowH, colW, fontSize, padX } = tableMetrics(edited);
  const { row, column } = draft;
  return (
    <input
      {...props}
      className="table-cell-field"
      aria-label={`Cell, row ${row + 1}, column ${column + 1}`}
      style={{
        ...chrome,
        ...insideFrame((edited.x + column * colW) * scale, (edited.y + row * rowH) * scale, Math.max(colW * scale, coarse ? 140 : 0), Math.max(rowH * scale, coarse ? 40 : 0)),
        padding: `0 ${Math.max(4, padX * scale)}px`,
        fontSize: Math.max(fontSize * scale, coarse ? 16 : 0),
        fontWeight: row === 0 ? TABLE_STYLE.headerWeight : TABLE_STYLE.bodyWeight,
        fontFamily: 'inherit',
        color: TABLE_STYLE.ink,
        background: row === 0 ? TABLE_STYLE.headerFill : TABLE_STYLE.bodyFill,
        boxShadow: FIELD_SHADOW,
      }}
    />
  );
}
