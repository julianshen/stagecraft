import { textTypeStyle } from '@stagecraft/core/lib/elements.js';
import { styleAll, styleOfAll } from '@stagecraft/core/lib/richText.js';
import { TABLE_STYLE } from '@stagecraft/core/lib/tableData.js';
import FieldFormatBar from './FieldFormatBar.jsx';
import { SELECTION, rotStyle } from './slideChrome.js';
import SlideTextEditor from './SlideTextEditor.jsx';

// The lift of a field typing on the slide off what it covers.
const FIELD_SHADOW = '0 4px 12px rgba(0,0,0,0.18)';
const CHROME = { position: 'absolute', border: 'none', outline: `2px solid ${SELECTION}`, borderRadius: 2, zIndex: 3 };

// A box of screen px kept inside the slide's frame.
function insideFrame(frame, left, top, width, height) {
  const frameW = frame?.clientWidth ?? 0, frameH = frame?.clientHeight ?? 0;
  const w = Math.min(frameW, width), h = Math.min(frameH, height);
  return { left: Math.max(0, Math.min(left, frameW - w)), top: Math.max(0, Math.min(top, frameH - h)), width: w, height: h };
}
const definedOf = (style) => Object.fromEntries(Object.entries(style).filter(([, v]) => v !== undefined));

/**
 * The field that types in `edited`, a text box, a table's cell or the element that draws a template's field (`field`, from useSlideTyping), over the slide in
 * `frame`, at `scale` screen px per slide px. `inset` is how far into it a template's field has its first line. `themed` says
 * that the slide draws text with no colour in the app theme's ink.
 */
export default function SlideField(props) {
  const { draft, cell } = props.field;
  // Text typed in as it is drawn: a new editor each time it opens.
  if (draft.drawn) return <SlideTextEditor key={draft.opened} {...props} />;
  return cell ? <CellField {...props} /> : <TextField {...props} />;
}

// With a mouse a field sits exactly on the box or the cell, at its own type, scaled: the text is typed
// where it shows. By touch that type is too small to read or type in, so the field is a 16 px card over it
// (below 16 px a phone zooms the page), big enough to type in and kept inside the slide.
function TextField({ edited, inset = 0, field, scale, frame }) {
  const { draft, props, touch, typed, setTyped } = field;
  // A template's field is formatted as a whole here: what all of its words have is what they are typed in.
  const inTemplate = draft.kind === 'field', has = inTemplate ? styleOfAll(edited, typed) : {};
  const t = textTypeStyle({ ...edited, ...definedOf(has) });
  const style = touch
    ? {
      ...insideFrame(frame, edited.x * scale, edited.y * scale, Math.max(edited.w * scale, 160), Math.max(edited.h * scale, edited.nowrap ? 40 : 64)),
      fontFamily: t.fontFamily, fontSize: 16, color: TABLE_STYLE.ink, background: 'white', padding: 8, boxShadow: FIELD_SHADOW,
      ...(inTemplate && { fontWeight: t.fontWeight, fontStyle: t.fontStyle, textDecoration: t.textDecoration }),
    }
    : {
      left: edited.x * scale, top: edited.y * scale, width: edited.w * scale, height: edited.h * scale,
      ...rotStyle(edited.rot), ...t, fontSize: t.fontSize * scale,
      ...(t.letterSpacing != null && { letterSpacing: t.letterSpacing * scale }), background: 'transparent', padding: `${inset * scale}px 0 0`,
    };
  return (
    <>
      <textarea {...props} className="text-box-field" aria-label={draft.label}
        style={{ ...CHROME, resize: 'none', overflow: 'hidden', ...(edited.nowrap && { whiteSpace: 'pre' }), ...style }} />
      {inTemplate && <FieldFormatBar field={field} anchor={props.ref} style={has} format={(_, change) => setTyped(styleAll(edited, typed, change), true)} onDone={() => props.ref.current.focus({ preventScroll: true })} />}
    </>
  );
}

function CellField({ edited, field: { draft, cell: { padX, fill }, props, touch }, scale, frame }) {
  const t = textTypeStyle(edited);
  return (
    <input
      {...props}
      className="table-cell-field"
      aria-label={draft.label}
      style={{
        ...CHROME,
        ...insideFrame(frame, (edited.x - padX) * scale, edited.y * scale, Math.max((edited.w + 2 * padX) * scale, touch ? 140 : 0), Math.max(edited.h * scale, touch ? 40 : 0)),
        padding: `0 ${Math.max(4, padX * scale)}px`,
        fontSize: Math.max(t.fontSize * scale, touch ? 16 : 0),
        fontWeight: t.fontWeight,
        fontStyle: t.fontStyle,
        textDecoration: t.textDecoration,
        fontFamily: 'inherit',
        color: t.color,
        background: fill,
        boxShadow: FIELD_SHADOW,
      }}
    />
  );
}
