// Renders one slide from the sample deck in 1920×1080 coordinates.
// Caller should wrap in <ScaledSlide> if displaying inside a smaller container.
import { memo, useId } from 'react';
import { chartData, renameCategory, renameSeries, chartTypeOf, CHART_TYPE_LABELS } from '@stagecraft/core/lib/chartSpec.js';
import { chartGraphic, roadmapGraphic, sectorPath } from '@stagecraft/core/lib/chartGraphic.js';
import { renameLane, renameMonth, relabelMilestone, ROADMAP_STATES, ROADMAP_LABELS, ROADMAP_OKLCH } from '@stagecraft/core/lib/roadmapSpec.js';
import { SEVERITY_OKLCH } from '@stagecraft/core/lib/riskSpec.js';
import EditableText from '../ui/EditableText.jsx';
import { fmtKey, fmtRuns, fmtStyle, isFormattablePath } from '@stagecraft/core/lib/slideFmt.js';
import { CANVAS_BASELINE_PX } from '@stagecraft/core/lib/fontBaselines.js';
import { headingPx } from '@stagecraft/core/lib/headingScale.js';
import { shapeDef, hasVisibleStroke, clipPoints } from '@stagecraft/core/lib/shapes.js';
import { isHexColor } from '@stagecraft/core/lib/color.js';
import { slideBgClass } from '@stagecraft/core/lib/slideScheme.js';
import TableElement from './TableElement.jsx';
import { elementTransform, dropShadowCss, isRenderableShadow, linearGradientCss, isRenderableGradient, isFinitePoint, dashArray, borderStyle, valignOf, objectFitOf, opacityOf, IMAGE_PLACEHOLDER, INK_CSS, textTypeStyle, textWeightOf, lineSpacingOf } from '@stagecraft/core/lib/elements.js';
import { isRichText, textParagraphs } from '@stagecraft/core/lib/richText.js';

// The deck fields the slide render tree reads (chrome + cover/divider fallbacks,
// plus `headingScale`, which sizes every title via headingPx). This is the memo
// contract for thumbnail re-rendering (ThumbsPane) — a new deck-level read must be
// added here or thumbs go stale (headingScale was: changing it left the rail's H1
// sizes stale until an unrelated edit). Frozen: shared across every thumb
// comparison; no consumer may mutate it.
export const DECK_CHROME_FIELDS = Object.freeze(['title', 'author', 'subtitle', 'headingScale']);

export function SlideChrome({ slide, deck }) {
  return (
    <>
      <div className="slide-chrome">
        <span>{deck.title.toUpperCase()}</span>
        <span>{slide.sectionName || ''}</span>
      </div>
      <div className="slide-foot">
        <span>{deck.author}</span>
        <span>{String(slide.num).padStart(2, '0')} / {String(slide.total).padStart(2, '0')}</span>
      </div>
    </>
  );
}

// ---- Charts and the roadmap ----
// Their geometry is core's (lib/chartGraphic.js): drawing primitives the canvas painter draws too, so the two
// surfaces can't drift. This draws a graphic as SVG, scaled to the width it is given; on the editing canvas each
// label that offers an edit is an inline field, committing through `onEdit(field, value)`.
function GraphicSvg({ graphic, editable = false, onEdit }) {
  const gid = 'g' + useId().replace(/:/g, ''); // unique per instance: a slide is drawn several times in one DOM (thumbs + canvas)
  const gradients = graphic.items.map((it, i) => it.gradient && (
    <linearGradient key={i} id={`${gid}-${i}`} x1="0" y1="0" x2="0" y2="1">
      {it.gradient.stops.map(([offset, opacity]) => <stop key={offset} offset={offset} stopColor={it.gradient.color} stopOpacity={opacity}/>)}
    </linearGradient>
  )).filter(Boolean);
  return (
    <svg viewBox={`0 0 ${graphic.w} ${graphic.h}`} width="100%" style={{ display: 'block' }}>
      {gradients.length > 0 && <defs>{gradients}</defs>}
      {/* A label is keyed by the field it edits: a draft stays with its field when what is drawn before it changes. */}
      {graphic.items.map((it, i) => <GraphicItem key={it.edit ? it.edit.field.join('-') : i} it={it} gradient={`url(#${gid}-${i})`} editable={editable} onEdit={onEdit}/>)}
    </svg>
  );
}

const pointsPath = (points, closed) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join(' ') + (closed ? ' Z' : '');

function GraphicItem({ it, gradient, editable, onEdit }) {
  switch (it.kind) {
    case 'rect':
      return <rect data-bar={it.tag === 'bar' ? '' : undefined} data-legend={it.tag === 'legend' ? '' : undefined}
        x={it.x} y={it.y} width={it.w} height={it.h} rx={it.rx} fill={it.fill} opacity={it.opacity}/>;
    case 'line':
      return <line x1={it.x1} x2={it.x2} y1={it.y1} y2={it.y2} stroke={it.stroke} strokeWidth={it.width} strokeDasharray={it.dash?.join(' ')}/>;
    case 'path':
      return <path d={pointsPath(it.points, it.closed)} fill={it.gradient ? gradient : it.fill ?? 'none'} fillOpacity={it.fillOpacity} stroke={it.stroke} strokeWidth={it.width}/>;
    case 'circle':
      return <circle cx={it.cx} cy={it.cy} r={it.r} fill={it.fill} stroke={it.stroke} strokeWidth={it.width}/>;
    case 'sector':
      return <path d={sectorPath(it)} fill={it.fill}/>;
    default: // text
      return <EdLabel editable={editable && !!it.edit} value={it.edit ? it.edit.value : it.text} text={it.text} tx={it.x} ty={it.y} box={it.edit?.box}
        font={it.font} fill={it.fill} anchor={it.anchor} onCommit={(v) => onEdit?.(it.edit.field, v)}/>;
  }
}

// An SVG label: plain <text> read-only, an inline-editable HTML field (foreignObject + EditableText) on the canvas.
// `box` is the edit-mode rectangle; read-only and edit share the font and fill, so a label can't shift on entering
// or leaving edit mode (`fill` is the SVG attribute, `color` in the field's CSS).
function EdLabel({ editable, value, text, tx, ty, box, font, fill, anchor, onCommit }) {
  if (!editable) {
    return <text x={tx} y={ty} textAnchor={anchor} fontSize={font.fontSize} fontFamily={font.fontFamily} fontWeight={font.fontWeight} fill={fill}>{text}</text>;
  }
  return (
    <foreignObject x={box.x} y={box.y} width={box.w} height={box.h}>
      <EditableText
        editable as="div" value={value}
        style={{ ...font, color: fill, margin: 0, padding: 0, lineHeight: `${box.h}px`, whiteSpace: 'nowrap', textAlign: anchor === 'middle' ? 'center' : undefined, outline: 'none', cursor: 'text' }}
        onCommit={onCommit}
      />
    </foreignObject>
  );
}

// A label edit on a slide's graphic, as the patch its field's model edit makes.
const commitVia = (edits, slide, commit) => ([field, ...at], v) => commit?.(edits[field](slide, ...at, v));
const CHART_EDITS = { category: renameCategory, series: renameSeries };
const ROADMAP_EDITS = { month: renameMonth, lane: renameLane, milestone: relabelMilestone };

// A chart of `type`, drawn from the slide's data through chartData (the export's source too), so a data-less chart
// shows the same default on canvas and in the export. A label edit commits the whole {chart} model (renameCategory,
// renameSeries), so a data-less chart keeps its default series; a donut's legend names are its categories.
export function ChartByType({ type, slide, editable, onCommitPatch }) {
  return <GraphicSvg graphic={chartGraphic({ ...slide, chartType: type })} editable={editable}
    onEdit={commitVia(CHART_EDITS, slide, onCommitPatch)}/>;
}

// One chart from bare data (the default data when there is none), its label edits reported by index.
function chartFrom(chartType, { categories, series, editable, onRenameCat, onRenameSeries }) {
  const edits = { category: onRenameCat, series: onRenameSeries };
  return <GraphicSvg graphic={chartGraphic({ chartType, chart: { categories, series } })} editable={editable}
    onEdit={([field, i], v) => edits[field]?.(i, v)}/>;
}
export const LineChart = (props = {}) => chartFrom('line', props);
export const BarChart = (props = {}) => chartFrom('bar', props);
export const AreaChart = (props = {}) => chartFrom('area', props);
// A slice for every value given: chartData aligns a slide's values to its categories, so here the categories are
// aligned to the values (one without a name is drawn as "Series n").
export function DonutChart({ categories, values, ...props } = {}) {
  const fallback = chartData();
  const slices = values?.length ? values : fallback.series[0].values;
  const names = categories?.length ? categories : fallback.categories;
  return chartFrom('donut', { ...props, categories: slices.map((_, i) => names[i]), series: [{ values: slices }] });
}

export function RoadmapGraphic({ slide, editable, onCommitPatch } = {}) {
  return <GraphicSvg graphic={roadmapGraphic(slide)} editable={editable} onEdit={commitVia(ROADMAP_EDITS, slide, onCommitPatch)}/>;
}

// Free-form element overlay (the canvas-editing layer), rendered on top of the
// layout template in the same 1920×1080 coordinate space.

// A non-scaling SVG stroke over a 0..1 box — an open `polyline` (pen path) or a
// closed `polygon` (clip-shape outline). The width stays slide-px at any box size
// (matching the export line). Callers resolve their own colour/width/points + the
// container `style` (the pen sits on `base`; a clip outline overlays a fill div).
function StrokeSvg({ points, closed = false, style, stroke, strokeWidth, strokeDash }) {
  // Filter to finite point pairs here (callers can pass raw points); a stroke
  // needs at least two to draw anything.
  const valid = (Array.isArray(points) ? points : []).filter(isFinitePoint);
  if (valid.length < 2) return null;
  const Tag = closed ? 'polygon' : 'polyline';
  return (
    <svg style={{ ...style, overflow: 'visible' }} viewBox="0 0 1 1" preserveAspectRatio="none">
      <Tag points={valid.map(([px, py]) => `${px},${py}`).join(' ')} fill="none" stroke={stroke} strokeWidth={strokeWidth}
        strokeDasharray={dashArray(strokeDash, strokeWidth).join(' ') || undefined}
        vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

const FLEX_FOR_VALIGN = { top: 'flex-start', middle: 'center', bottom: 'flex-end' };

// A run on the page: its type, and what only a run has. A raised or lowered one takes no part in its line's height.
const runCss = (run) => ({
  ...textTypeStyle(run), textAlign: undefined, lineHeight: run.raise ? 0 : 'inherit',
  textDecoration: [run.underline && 'underline', run.strike && 'line-through'].filter(Boolean).join(' ') || 'none',
  ...(run.highlight && { background: run.highlight }),
  ...(run.raise && { position: 'relative', top: -run.raise }), // (vertical-align could make the line higher)
});
// A run of a template field formatted in part, in the field's `style`.
const fieldRunCss = (run, fmt, { fontWeight = 400, lineHeight = 'normal' } = {}) => ({
  ...fmtStyle(run), lineHeight,
  textDecoration: run.underline ?? fmt.underline ? 'underline' : undefined,
  ...(run.italic === false && { fontStyle: 'normal' }),
  ...(run.bold != null && { fontWeight: textWeightOf({ weight: fontWeight, bold: run.bold }) }),
});
// Formatted text (core lib/richText.js). A paragraph's own font size is its smallest run's, so that its lines are as
// high as the type on them; its bullet stands in the room before the first line and takes none from it.
function TextParagraphs({ paragraphs }) {
  return (
    <div style={{ width: '100%', minWidth: 0 }}>
      {paragraphs.map((p, i) => (
        <div key={i} style={{ fontSize: p.size, textAlign: p.align ?? 'left', lineHeight: lineSpacingOf(p), paddingLeft: p.left, textIndent: p.firstLine, paddingTop: p.before, paddingBottom: p.after }}>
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

// Memoised: an edit or a drag makes new objects only of the elements it changes.
const ElementView = memo(function ElementView({ el }) {
  // A table has no rotation, opacity or shadow, so it does not take the shared base style below.
  if (el.type === 'table') return <TableElement el={el} />;
  const base = {
    position: 'absolute', left: el.x, top: el.y, width: el.w, height: el.h,
    transform: elementTransform(el), // undefined (no style) when unrotated and unflipped
    ...(el.opacity != null ? { opacity: opacityOf(el) } : {}),
    // A drop shadow applies to any element type and follows the painted shape
    // (clip-path included), so it lives on the shared base style. A malformed
    // shadow (gate-bypassing write) is skipped on the same predicate the export
    // uses, so neither surface renders one toHex would silently recolour.
    ...(isRenderableShadow(el.shadow) ? { filter: dropShadowCss(el.shadow) } : {}),
  };
  if (el.type === 'text') {
    const align = el.align || 'left', rich = isRichText(el);
    return (
      <div style={{
        ...base, display: 'flex',
        alignItems: FLEX_FOR_VALIGN[valignOf(el)],
        justifyContent: align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
        ...textTypeStyle(el),
        ...(rich && { textDecoration: 'none' }), // its runs have their own, which would only add to the box's
        // Preserve newlines/spaces typed into the Properties Content textarea
        // (HTML collapses them by default).
        whiteSpace: 'pre-wrap',
        overflow: 'hidden',
      }}>
        {rich ? <TextParagraphs paragraphs={textParagraphs(el)} /> : el.content}
      </div>
    );
  }
  if (el.type === 'image') {
    // An <img> when a src is set, else a neutral placeholder box so an
    // empty image is still visible/selectable on the canvas. draggable=false
    // keeps the native image drag from hijacking the canvas drag.
    return el.src
      ? <img src={el.src} alt="" draggable={false} style={{ ...base, objectFit: objectFitOf(el) }} />
      : <div style={{ ...base, display: 'grid', placeItems: 'center', background: IMAGE_PLACEHOLDER.fill, color: IMAGE_PLACEHOLDER.ink, fontFamily: 'var(--f-mono)', fontSize: IMAGE_PLACEHOLDER.fontSize }}>{IMAGE_PLACEHOLDER.label}</div>;
  }
  if (el.type === 'path') {
    // A freehand pen stroke: an open SVG polyline of the 0..1 points, riding
    // rot/opacity/shadow via `base` (StrokeSvg filters invalid points).
    return <StrokeSvg points={el.points} style={base} stroke={el.stroke || INK_CSS} strokeWidth={el.strokeWidth ?? 2} strokeDash={el.strokeDash} />;
  }
  // Every shape (incl. the line special case) dispatches off the shared registry
  // so the canvas and the export can't drift (lib/shapes.js).
  const def = shapeDef(el.type);
  // A gradient fill (any shape) overrides the solid `fill` as the background; a
  // malformed one falls back to the solid on both this surface and the export
  // (isRenderableGradient is shared). The export approximates it with a blend.
  const grad = isRenderableGradient(el.gradient) ? linearGradientCss(el.gradient) : null;
  // A line is a sharp-cornered bar (no border-radius, ink-default fill) at its
  // real height (its stroke thickness) — distinct from the rect fallback below,
  // which rounds to an 8px radius and uses the indigo fill. base already sets the height.
  if (def?.line) return <div style={{ ...base, background: grad || el.fill || INK_CSS }} />;
  const fill = { background: grad || el.fill || 'oklch(0.62 0.17 265)' };
  if (def?.clip) {
    if (!hasVisibleStroke(el)) return <div style={{ ...base, ...fill, clipPath: def.clip }} />;
    // A clip polygon's stroke can't be a CSS border (clipped away), so overlay a
    // closed SVG <polygon> tracing the same clip points. The fill div keeps its CSS
    // fill/gradient unchanged; the wrapper carries rot/opacity/shadow from `base`.
    return (
      <div style={base}>
        <div style={{ position: 'absolute', inset: 0, ...fill, clipPath: def.clip }} />
        <StrokeSvg points={clipPoints(def.clip)} closed style={{ position: 'absolute', inset: 0 }}
          stroke={el.stroke} strokeWidth={el.strokeWidth} strokeDash={el.strokeDash} />
      </div>
    );
  }
  // A stroke is a CSS border on the box shapes (it follows the border-radius);
  // box-sizing keeps the element's w/h footprint constant. Clip shapes are
  // excluded (a border would be clipped away) — see isStrokeableShape.
  const stroke = hasVisibleStroke(el)
    ? { border: `${el.strokeWidth}px ${borderStyle(el.strokeDash)} ${el.stroke}`, boxSizing: 'border-box' }
    : null;
  return <div style={{ ...base, ...fill, ...stroke, borderRadius: def?.round ? '50%' : (def?.radius ?? 8) }} />; // rect / unknown → 8
});

export function ElementsLayer({ elements }) {
  // Coerce + drop falsy entries (a malformed deck/MCP write could leave a
  // non-array or a null entry) — matches how the PPTX export filters, so a bad
  // value can't crash the render. `ElementView` then always gets a real element.
  const els = (Array.isArray(elements) ? elements : []).filter(Boolean);
  if (!els.length) return null;
  // pointer-events:none — this is the VISUAL element layer; interaction (select,
  // drag, resize) is handled by CanvasSlide's separate overlay. Without this, the
  // full-bleed layer would sit over the slide text and swallow the double-click
  // that starts an inline text edit on any slide that has elements.
  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      {els.map((el) => <ElementView key={el.id} el={el} />)}
    </div>
  );
}

export function Slide(props) {
  return (
    <>
      <SlideContent {...props} />
      <ElementsLayer elements={props.slide?.elements} />
    </>
  );
}

function SlideContent({ slide, deck, sectionName, num, total, editable = false, onEditField, onApplyPatch }) {
  const s = { ...slide, sectionName, num, total };
  // Inline-edit helper. Read-only (editable=false) renders the plain tag, so the
  // shared renderer (thumbnails, sorter, presenter) is byte-identical. On the
  // canvas a commit emits the field's semantic path + value; the Editor turns
  // that into a validated patch (it owns deck mutation — the renderer stays a
  // pure view that only knows its own field paths).
  // onCommit returns false only when the Editor reports the edit was rejected
  // (an empty applied-keys array), so EditableText can revert the field.
  // `shown` is what the field showed, which may not be its own words (a default title).
  // After it, for a field formatted in part, come its runs as its edits left them.
  const commit = (path, v, ...typed) => {
    const applied = onEditField?.(path, v, ...typed);
    return !Array.isArray(applied) || applied.length > 0;
  };
  // Commit a full multi-field patch (e.g. the roadmap's materialized
  // { months, lanes, todayIndex }) — fieldPatch can only build a single-key
  // patch, so SVG-label edits route through this instead of `commit`. Same
  // reject-on-empty-applied contract for EditableText's revert.
  const commitPatch = (patch) => {
    const applied = onApplyPatch?.(patch);
    return !Array.isArray(applied) || applied.length > 0;
  };
  // Each field carries any per-field formatting (fmt) merged over its template
  // style — applied on BOTH the read-only and editable renders so the canvas,
  // thumbnails, sorter, and presenter stay pixel-identical. (The PPTX export
  // reads fmt through the layout compilers, core lib/slideLayouts.js.) The editable render also tags the field with
  // its fmtKey so the formatting toolbar can find the focused field.
  //
  // Formatting covers the fixed top-level fields AND per-item index paths
  // (['items', i, 't'], ['rows', i, j], …) — `isFormattablePath` is the shared
  // vocabulary (lib/slideFmt.js) the patch gate also validates against. Per-item
  // fmt is index-keyed (stable through inline edits; an AI item rewrite re-applies
  // it by position). The dotted key is built only when it could be needed (the
  // slide has formatting, or we're editable), so the high-volume unformatted
  // read-only render skips the join.
  // `weight` is what the field inherits, if it has none in its style.
  const E = (path, value, { weight, ...props } = {}) => {
    const formattable = isFormattablePath(path);
    const key = formattable && (slide.fmt || editable) ? fmtKey(path) : undefined;
    const fmt = key ? slide.fmt?.[key] : undefined;
    const style = fmt ? { ...props.style, ...fmtStyle(fmt) } : props.style;
    // (A field with no words to show keeps its own line, to be found and typed in.)
    const runs = fmt && /\S/.test(value ?? '') ? fmtRuns(fmt, value) : undefined;
    // The runs alone make a line as high as it is (a line of none but small ones is lower), and are underlined each on its own.
    const type = runs && { style: { ...style, lineHeight: 0, textDecoration: undefined }, runs, runStyle: (run) => fieldRunCss(run, fmt, { fontWeight: weight, ...style }) };
    return (
      <EditableText
        {...props} style={style} {...type} editable={editable} value={value}
        fmtKey={editable ? key : undefined} onCommit={(v, ...runs) => commit(path, v, value, ...runs)}
      />
    );
  };
  // This slide's title px under the deck heading scale (default 1) — single-sourced
  // with the Design panel readout via headingPx, and matching the export. A per-title fmt.fontSize still overrides it (absolute), as on export.
  const h1 = headingPx(slide.layout, deck);
  switch (slide.layout) {
    case 'cover':
      return (
        <div className={`slide ${slideBgClass(slide)}`}>
          <div style={{ position:'absolute', top:60, left:80, right:80, display:'flex', justifyContent:'space-between', fontFamily:'var(--f-mono)', fontSize:18, opacity:0.5 }}>
            <span>{(deck?.title || 'DECK').toUpperCase()}</span>
            {E(['kicker'], slide.kicker || 'CONFIDENTIAL', { as: 'span' })}
          </div>
          <div style={{ position:'absolute', left:80, bottom:160 }}>
            {slide.eyebrow && E(['eyebrow'], slide.eyebrow, { as: 'div', style: { fontFamily:'var(--f-mono)', fontSize:20, letterSpacing:'0.2em', opacity:0.6, marginBottom:28 } })}
            {E(['title'], slide.title || deck?.title || 'Untitled', { as: 'h1', style: { fontSize:h1, fontWeight:600, lineHeight:0.95, letterSpacing:'-0.04em', margin:0, maxWidth:1500 } })}
          </div>
          <div style={{ position:'absolute', left:80, bottom:80, display:'flex', gap:40, fontFamily:'var(--f-mono)', fontSize:CANVAS_BASELINE_PX.cover.subtitle, opacity:0.55 }}>
            {E(['subtitle'], slide.subtitle || deck?.subtitle || deck?.author || '', { as: 'span' })}
          </div>
          <div style={{ position:'absolute', right:100, top:'50%', transform:'translateY(-50%)', width:340, height:340, border:'2px solid rgba(255,255,255,0.15)', borderRadius:'50%' }}/>
          <div style={{ position:'absolute', right:180, top:'50%', transform:'translateY(-50%)', width:180, height:180, background:'oklch(0.62 0.17 265)', borderRadius:'50%', opacity:0.9 }}/>
          <div style={{ position:'absolute', right:240, top:'50%', transform:'translate(0, -20%)', width:80, height:80, background:'oklch(0.72 0.14 75)', borderRadius:'50%' }}/>
        </div>
      );
    case 'agenda':
      return (
        <div className="slide">
          <SlideChrome slide={s} deck={deck}/>
          <div style={{ position:'absolute', top:200, left:80, right:80 }}>
            {E(['eyebrow'], slide.eyebrow || 'Agenda · 4 parts', { as: 'div', className: 'slide-eyebrow' })}
            {E(['title'], slide.title || "What we'll cover", { as: 'h1', style: { fontSize:h1, fontWeight:600, letterSpacing:'-0.03em', margin:'0 0 80px', lineHeight:1 } })}
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'40px 80px', maxWidth:1700 }}>
              {(Array.isArray(slide.items) ? slide.items : []).map((it, i) => it && (
                // Map the ORIGINAL array (not filtered) so `i` is the true index
                // an edit writes back to; falsy items render as nothing. Keyed by
                // index (stable): editing it.n must not remount the row.
                <div key={i} style={{ display:'grid', gridTemplateColumns:'80px 1fr', gap:20, paddingBottom:24, borderBottom:'1px solid #eee' }}>
                  {E(['items', i, 'n'], it.n, { as: 'div', style: { fontFamily:'var(--f-mono)', fontSize:CANVAS_BASELINE_PX.agenda['items.n'], color:'oklch(0.62 0.17 265)', fontWeight:500 } })}
                  <div>
                    {E(['items', i, 't'], it.t, { as: 'div', style: { fontSize:CANVAS_BASELINE_PX.agenda['items.t'], fontWeight:600, letterSpacing:'-0.01em', marginBottom:8 } })}
                    {E(['items', i, 'd'], it.d, { as: 'div', style: { fontSize:CANVAS_BASELINE_PX.agenda['items.d'], color:'#666', lineHeight:1.3 } })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    case 'divider':
      return (
        <div className={`slide ${slideBgClass(slide)}`}>
          <div style={{ position:'absolute', top:60, left:80, right:80, display:'flex', justifyContent:'space-between', fontFamily:'var(--f-mono)', fontSize:18, opacity:0.5 }}>
            <span>CHAPTER {slide.chapter}</span>
            <span>{String(deck?.title || '').toUpperCase()}</span>
          </div>
          <div style={{ position:'absolute', left:80, top:'50%', transform:'translateY(-50%)' }}>
            <div style={{ fontFamily:'var(--f-mono)', fontSize:240, fontWeight:400, opacity:0.15, letterSpacing:'-0.04em', lineHeight:0.8 }}>{slide.chapter}</div>
            {E(['title'], slide.title, { as: 'div', style: { fontSize:h1, fontWeight:600, letterSpacing:'-0.04em', marginTop:-60 } })}
          </div>
          <div style={{ position:'absolute', right:80, bottom:80, fontFamily:'var(--f-mono)', fontSize:16, opacity:0.5, textAlign:'right' }}>
            <div>{String(num).padStart(2,'0')} / {String(total).padStart(2,'0')}</div>
          </div>
        </div>
      );
    case 'kpi': {
      return (
        <div className="slide">
          <SlideChrome slide={s} deck={deck}/>
          <div style={{ position:'absolute', top:140, left:80, right:80 }}>
            {E(['eyebrow'], slide.eyebrow || 'Scorecard', { as: 'div', className: 'slide-eyebrow' })}
            <div style={{ display:'flex', alignItems:'baseline', justifyContent:'space-between', marginBottom:60 }}>
              {E(['title'], slide.title, { as: 'h1', style: { fontSize:h1, fontWeight:600, letterSpacing:'-0.03em', margin:0 } })}
              {E(['note'], slide.note, { as: 'div', style: { fontFamily:'var(--f-mono)', fontSize:20, color:'#888' } })}
            </div>
            <div style={{ display:'grid', gridTemplateColumns:'repeat(3, 1fr)', gap:'24px', maxWidth:1760 }}>
              {(Array.isArray(slide.kpis) ? slide.kpis : []).map((k,i)=> k && (
                <div key={i} style={{ padding:'28px 32px', border:'1px solid #e8e5df', borderRadius:10, background:'white', position:'relative' }}>
                  <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:20 }}>
                    {E(['kpis', i, 'label'], k.label, { as: 'div', style: { fontFamily:'var(--f-mono)', fontSize:CANVAS_BASELINE_PX.kpi['kpis.label'], letterSpacing:'0.08em', textTransform:'uppercase', color:'#888' } })}
                    {E(['kpis', i, 'delta'], k.delta, { as: 'div', style: {
                      fontFamily:'var(--f-mono)', fontSize:CANVAS_BASELINE_PX.kpi['kpis.delta'], padding:'2px 8px', borderRadius:4,
                      background: k.good === true ? 'oklch(0.95 0.04 155)' : k.good === false ? 'oklch(0.95 0.04 25)' : '#f0ede8',
                      color: k.good === true ? 'oklch(0.45 0.14 155)' : k.good === false ? 'oklch(0.5 0.18 25)' : '#666'
                    } })}
                  </div>
                  {E(['kpis', i, 'val'], k.val, { as: 'div', style: { fontSize:CANVAS_BASELINE_PX.kpi['kpis.val'], fontWeight:600, letterSpacing:'-0.03em', lineHeight:1, marginBottom:14 } })}
                  {E(['kpis', i, 'target'], k.target, { as: 'div', style: { fontFamily:'var(--f-mono)', fontSize:16, color:'#888' } })}
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    }
    case 'chart': {
      const chartType = chartTypeOf(slide);
      const typeLabel = CHART_TYPE_LABELS[chartType];
      return (
        <div className="slide">
          <SlideChrome slide={s} deck={deck}/>
          <div style={{ position:'absolute', top:140, left:80, right:80 }}>
            {E(['eyebrow'], slide.eyebrow || 'Scorecard', { as: 'div', className: 'slide-eyebrow' })}
            {E(['title'], slide.title, { as: 'h1', style: { fontSize:h1, fontWeight:600, letterSpacing:'-0.03em', margin:'0 0 8px' } })}
            {E(['sub'], slide.sub || `${typeLabel} chart`, { as: 'div', style: { fontFamily:'var(--f-mono)', fontSize:22, color:'#888', marginBottom:40 } })}
            <div style={{ background:'white', border:'1px solid #eee', borderRadius:10, padding:30 }}>
              <ChartByType type={chartType} slide={slide} editable={editable} onCommitPatch={commitPatch}/>
            </div>
          </div>
        </div>
      );
    }
    case 'split':
      return (
        <div className="slide">
          <SlideChrome slide={s} deck={deck}/>
          <div style={{ position:'absolute', top:160, left:80, right:80, display:'grid', gridTemplateColumns:'1fr 1fr', gap:80 }}>
            <div>
              {E(['eyebrow'], slide.eyebrow || 'Scorecard', { as: 'div', className: 'slide-eyebrow' })}
              {E(['title'], slide.title, { as: 'h1', style: { fontSize:h1, fontWeight:600, letterSpacing:'-0.03em', margin:'0 0 40px', lineHeight:1 } })}
              {E(['body'], slide.body, { as: 'p', style: { fontSize:CANVAS_BASELINE_PX.split.body, lineHeight:1.5, color:'#333', maxWidth:760 } })}
            </div>
            <div style={{ display:'flex', flexDirection:'column', gap:24 }}>
              {(Array.isArray(slide.stats) ? slide.stats : []).map((st,i)=> st && (
                <div key={i} style={{ padding:'36px 40px', background:'oklch(0.97 0.01 85)', borderRadius:10, display:'flex', alignItems:'baseline', justifyContent:'space-between' }}>
                  {E(['stats', i, 'lbl'], st.lbl, { as: 'div', style: { fontFamily:'var(--f-mono)', fontSize:CANVAS_BASELINE_PX.split['stats.lbl'], color:'#555', letterSpacing:'0.05em', textTransform:'uppercase' } })}
                  {E(['stats', i, 'val'], st.val, { as: 'div', style: { fontSize:CANVAS_BASELINE_PX.split['stats.val'], fontWeight:600, letterSpacing:'-0.03em', color: String(st.val ?? '').startsWith('-') ? 'oklch(0.55 0.18 25)' : 'oklch(0.45 0.14 155)' } })}
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    case 'table': {
      const cols = Array.isArray(slide.columns) ? slide.columns : [];
      const rows = Array.isArray(slide.rows) ? slide.rows : [];
      const ncol = cols.length || 1;
      const gridCols = ncol === 6 ? '1.4fr 1fr 0.7fr 0.6fr 0.7fr 0.8fr' : `repeat(${ncol}, 1fr)`;
      return (
        <div className="slide">
          <SlideChrome slide={s} deck={deck}/>
          <div style={{ position:'absolute', top:140, left:80, right:80 }}>
            {E(['eyebrow'], slide.eyebrow || 'Segments', { as: 'div', className: 'slide-eyebrow' })}
            {E(['title'], slide.title, { as: 'h1', style: { fontSize:h1, fontWeight:600, letterSpacing:'-0.03em', margin:'0 0 50px' } })}
            <div data-unlock="table" style={{ border:'1px solid #eee', borderRadius:12, overflow:'hidden', background:'white' }}>
              <div style={{ display:'grid', gridTemplateColumns:gridCols, padding:'22px 30px', background:'oklch(0.97 0.01 85)', fontFamily:'var(--f-mono)', fontSize:CANVAS_BASELINE_PX.table.columns, color:'#666', letterSpacing:'0.05em', textTransform:'uppercase', borderBottom:'1px solid #eee' }}>
                {cols.map((c,ci) => <div key={ci}>{E(['columns', ci], c)}</div>)}
              </div>
              {rows.map((r,i)=>(
                <div key={i} style={{ display:'grid', gridTemplateColumns:gridCols, padding:'28px 30px', fontSize:CANVAS_BASELINE_PX.table.rows, borderBottom: i < rows.length - 1 ? '1px solid #eee' : 'none', alignItems:'center' }}>
                  {r.map((cell, ci) => (
                    <div key={ci} style={{
                      fontWeight: ci === 0 ? 600 : 400,
                      fontFamily: ci === 0 ? 'var(--f-sans)' : 'var(--f-mono)',
                      color: (ci > 0 && String(cell).startsWith('-')) ? 'oklch(0.55 0.18 25)' : (ci > 0 && String(cell).startsWith('+')) ? 'oklch(0.45 0.14 155)' : 'inherit'
                    }}>
                      {ci === ncol - 1 && ncol === 6
                        ? <span style={{ fontSize:18, padding:'4px 12px', borderRadius:4, background:'oklch(0.95 0.02 85)', fontFamily:'var(--f-mono)', color:'#555' }}>{E(['rows', i, ci], cell)}</span>
                        : E(['rows', i, ci], cell, { weight: ci === 0 ? 600 : 400 })}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    }
    case 'text':
      return (
        <div className="slide">
          <SlideChrome slide={s} deck={deck}/>
          <div style={{ position:'absolute', top:200, left:80, right:80, maxWidth:1500 }}>
            <div className="slide-eyebrow">{sectionName}</div>
            {E(['title'], slide.title, { as: 'h1', style: { fontSize:h1, fontWeight:600, letterSpacing:'-0.03em', margin:'0 0 50px', lineHeight:1 } })}
            {E(['body'], slide.body, { as: 'p', style: { fontSize:CANVAS_BASELINE_PX.text.body, lineHeight:1.5, color:'#333' } })}
          </div>
        </div>
      );
    case 'roadmap':
      return (
        <div className="slide">
          <SlideChrome slide={s} deck={deck}/>
          <div style={{ position:'absolute', top:140, left:80, right:80 }}>
            {E(['eyebrow'], slide.eyebrow || 'Product', { as: 'div', className: 'slide-eyebrow' })}
            {E(['title'], slide.title, { as: 'h1', style: { fontSize:h1, fontWeight:600, letterSpacing:'-0.03em', margin:'0 0 50px' } })}
            <RoadmapGraphic slide={slide} editable={editable} onCommitPatch={commitPatch}/>
            <div style={{ display:'flex', gap:28, marginTop:24, fontFamily:'var(--f-mono)', fontSize:18 }}>
              {ROADMAP_STATES.map(st => (
                <span key={st} style={{ display:'flex', alignItems:'center', gap:10 }}>
                  <span style={{ width:14, height:14, background:ROADMAP_OKLCH[st], borderRadius:2 }}/><span>{ROADMAP_LABELS[st]}</span>
                </span>
              ))}
            </div>
          </div>
        </div>
      );
    case 'risks':
      return (
        <div className="slide">
          <SlideChrome slide={s} deck={deck}/>
          <div style={{ position:'absolute', top:160, left:80, right:80 }}>
            {E(['eyebrow'], slide.eyebrow || 'Outlook', { as: 'div', className: 'slide-eyebrow' })}
            {E(['title'], slide.title, { as: 'h1', style: { fontSize:h1, fontWeight:600, letterSpacing:'-0.03em', margin:'0 0 60px' } })}
            <div style={{ display:'flex', flexDirection:'column', gap:28 }}>
              {(Array.isArray(slide.items) ? slide.items : []).map((it,i)=>{
                if (!it) return null; // keep `i` the true index for onEditField
                const sevC = SEVERITY_OKLCH[it.sev] || SEVERITY_OKLCH.fallback;
                return (
                  <div key={i} style={{ display:'grid', gridTemplateColumns:'160px 1fr', gap:40, padding:'32px 36px', border:'1px solid #eee', borderLeft:`6px solid ${sevC}`, borderRadius:6, background:'white' }}>
                    <div style={{ fontFamily:'var(--f-mono)', fontSize:18, letterSpacing:'0.08em', textTransform:'uppercase', color:sevC, fontWeight:600, paddingTop:6 }}>{it.sev} risk</div>
                    <div>
                      {E(['items', i, 't'], it.t, { as: 'div', style: { fontSize:CANVAS_BASELINE_PX.risks['items.t'], fontWeight:600, marginBottom:10 } })}
                      {E(['items', i, 'd'], it.d, { as: 'div', style: { fontSize:CANVAS_BASELINE_PX.risks['items.d'], color:'#555' } })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      );
    case 'list':
      return (
        <div className="slide">
          <SlideChrome slide={s} deck={deck}/>
          <div style={{ position:'absolute', top:160, left:80, right:80 }}>
            {E(['eyebrow'], slide.eyebrow || 'Outlook', { as: 'div', className: 'slide-eyebrow' })}
            {E(['title'], slide.title, { as: 'h1', style: { fontSize:h1, fontWeight:600, letterSpacing:'-0.03em', margin:'0 0 70px' } })}
            <div style={{ display:'flex', flexDirection:'column', gap:28, maxWidth:1500 }}>
              {(Array.isArray(slide.items) ? slide.items : []).map((it,i)=> it != null && (
                <div key={i} style={{ display:'grid', gridTemplateColumns:'100px 1fr', gap:28, alignItems:'baseline', borderBottom:'1px solid #eee', paddingBottom:28 }}>
                  <div style={{ fontFamily:'var(--f-mono)', fontSize:28, color:'oklch(0.62 0.17 265)', fontWeight:500 }}>{String(i+1).padStart(2,'0')}</div>
                  {E(['items', i], typeof it === 'object' && it !== null ? '' : it, { as: 'div', style: { fontSize:CANVAS_BASELINE_PX.list.items, fontWeight:500, letterSpacing:'-0.01em' } })}
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    case 'blank':
      // PowerPoint's Blank layout: no chrome, no template text — the elements
      // overlay is the whole slide. `title` is outline metadata only (sorter,
      // export). A non-hex bgColor (gate-bypassing write) keeps the CSS white,
      // matching the export's fallback.
      return <div className="slide" style={isHexColor(slide.bgColor) ? { background: slide.bgColor } : undefined} />;
    case 'thanks': {
      const formatted = Boolean(slide.fmt?.title);
      return (
        <div className={`slide ${slideBgClass(slide)}`}>
          <div style={{ position:'absolute', left:80, top:'50%', transform:'translateY(-50%)' }}>
            {E(['eyebrow'], slide.eyebrow || 'END OF REVIEW', { as: 'div', style: { fontFamily:'var(--f-mono)', fontSize:20, letterSpacing:'0.2em', opacity:0.5, marginBottom:40 } })}
            {/* A formatted title's lines are as high as the type on them: its own, and the heading's full stop. */}
            <h1 style={{ fontSize:h1, fontWeight:600, letterSpacing:'-0.05em', margin:0, lineHeight: formatted ? 0 : 0.9 }} data-runs={formatted ? '' : undefined}>
              {E(['title'], slide.title || 'Thanks', { as: 'span', style: { fontWeight:600, lineHeight:0.9 } })}{formatted ? <span style={{ lineHeight:0.9 }}>.</span> : '.'}
            </h1>
            {E(['subtitle'], slide.subtitle, { as: 'div', style: { fontSize:CANVAS_BASELINE_PX.thanks.subtitle, opacity:0.7, marginTop:40 } })}
          </div>
          <div style={{ position:'absolute', right:100, top:100, width:320, height:320, border:'2px solid rgba(255,255,255,0.1)', borderRadius:'50%' }}/>
          <div style={{ position:'absolute', right:200, top:200, width:120, height:120, background:'oklch(0.62 0.17 265)', borderRadius:'50%' }}/>
        </div>
      );
    }
    default:
      return (
        <div className="slide">
          <SlideChrome slide={s} deck={deck}/>
          <div style={{ position:'absolute', top:'50%', left:80, right:80, transform:'translateY(-50%)' }}>
            {E(['title'], slide.title || 'Untitled', { as: 'h1', style: { fontSize:96, fontWeight:600 } })}
          </div>
        </div>
      );
  }
}

// Convenience: look up section name for a slide
export function sectionOf(deck, slideId) {
  const s = deck.sections.find(sec => sec.slides.includes(slideId));
  return s ? s.name : '';
}
