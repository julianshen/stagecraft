import pptxgen from 'pptxgenjs';
import { throwIfAborted } from '@stagecraft/io';
import { chartSpec, CHART_SERIES_HEX } from '@stagecraft/core/lib/chartSpec.js';
import { CHART_FONTS } from '@stagecraft/core/lib/chartGraphic.js';
import { layoutElements, layoutBackground, COMPILED_LAYOUTS } from '@stagecraft/core/lib/slideLayouts.js';
import { estimatedMetrics } from '@stagecraft/core/lib/estimatedMetrics.js';
import { resolveNotes } from '@stagecraft/core/data/deck.js';
import { flattenDeck } from '@stagecraft/core/lib/deckOrder.js';
import { resolveHeadingScale } from '@stagecraft/core/lib/headingScale.js';
import { pptxHex, cssHex, isHexColor, mixHex } from '@stagecraft/core/lib/color.js';
import { SLIDE_W, SHADOW_OPACITY, isRenderableShadow, isRenderableGradient, isFinitePoint, dashType, lineSpacingOf, SINGLE_LINE, valignOf, INK as DEFAULT_INK, fitOf, shadowAngle } from '@stagecraft/core/lib/elements.js';
import { dataImageSize } from '@stagecraft/core/lib/imageSize.js';
import { formattedCell } from '@stagecraft/core/lib/tableText.js';
import { TABLE_PLACEHOLDER, TABLE_STYLE, tableDisplay, tableMetrics, tableRowStyle } from '@stagecraft/core/lib/tableData.js';
import { shapeDef, hasVisibleStroke } from '@stagecraft/core/lib/shapes.js';
import { SCHEME_COLORS } from '@stagecraft/core/lib/slideScheme.js';
import { uprightSlides } from '@stagecraft/core/lib/imageOrientation.js';
import { PX_PER_IN, PT } from './units.js';
import { writable } from './ooxml.js';
import { postProcess, planFor, slideObjectNames } from './pptxPost.js';
import { isRichText, textParagraphs } from '@stagecraft/core/lib/richText.js';

// ---- deck theme accent (fallback to indigo) ----
// The deck theme only tints a layout's accents (eyebrows, dots, an accent background); its other colours are the
// canvas's own, from the compiled layout.
const THEME_ACCENT = Object.freeze({
  indigo: '#7C5FDC', amber: '#D4A830', emerald: '#2ECC71', magenta: '#CC2E88', coral: '#E05C3A', slate: '#6E7A90',
});
const accentOf = (deck) => (Object.hasOwn(THEME_ACCENT, deck.theme) ? THEME_ACCENT[deck.theme] : THEME_ACCENT.indigo);

// ---- free-form elements overlay (slide.elements) ----
// The slide is authored in an `SLIDE_W`-wide px space; LAYOUT_16x9 is 10 in
// wide, so both axes scale by the same px/in (derive it from SLIDE_W rather than
// hardcode, so a change to the authoring width rescales the export too). Fonts:
// 72 pt/in.
const IN = (px) => +(px / PX_PER_IN).toFixed(4);
const inches = (px) => px / PX_PER_IN; // unrounded, for a table: its tracks must add up to its frame
const cssToPptx = (css) => pptxHex(cssHex(css)); // the slide graphics' colours, oklch included
const clampPct = (v) => Math.max(0, Math.min(100, v));
// pptxgenjs 3.12 coalesces a falsy shadow field to its OWN default (blur||8,
// offset||4, angle||270, opacity||0.75), so a genuine 0 — a centred glow, a
// rightward shadow, a sharp shadow, a faint element — would export as pptx's
// upward 4pt default. A sub-unit epsilon survives the `||` but rounds back to 0
// in the EMU / 60000ths / 100000ths pptx serialises to, preserving the 0.
const keepZero = (v) => (v === 0 ? 1e-6 : v);
// Coerce to a finite number (default `d`) — the export is a serialization
// boundary: the deck is disk-persisted and may be agent/MCP-authored, so a
// non-finite coord/size would otherwise write NaN into the .pptx and corrupt it.
const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);

// The generic builder's per-field formatting (slide.fmt) as pptx text options: only set props override. (A compiled
// layout's text carries its formatting already.) Its fmt.fontSize, in canvas px, does not translate to that builder's
// own pt sizes, so it is left out.
function fmtOpts(fmt) {
  if (!fmt || typeof fmt !== 'object') return undefined;
  const o = {};
  if (fmt.bold) o.bold = true;
  if (fmt.italic) o.italic = true;
  if (fmt.underline) o.underline = true;
  // Only a #hex colour exports faithfully. The patch gate allows any string for
  // fmt.color and the toolbar emits #rrggbb, but an AI patch could set a named/
  // oklch colour toHex can't convert (it would fall back to indigo) — leave the
  // field's own colour rather than export a wrong one.
  if (isHexColor(fmt.color)) o.color = pptxHex(fmt.color);
  return o;
}
function elementGeo(el, objectName) {
  const g = { x: IN(num(el.x)), y: IN(num(el.y)), w: IN(num(el.w)), h: IN(num(el.h)) };
  const rot = num(el.rot);
  if (rot) g.rotate = rot; // pptx rotates about the shape centre, like the canvas
  if (objectName) g.objectName = objectName; // shared with the post-processor's patch plan
  // Flips are native xfrm attributes (PowerPoint handles flipped text itself).
  if (el.flipH) g.flipH = true;
  if (el.flipV) g.flipV = true;
  return g;
}

// A cover/contain picture (the canvas object-fit) → pptx `sizing`, which crops
// or letterboxes the image's NATURAL aspect into the box — so pptxgen needs
// that aspect as the image's own w/h, with the box in `sizing`. A stretch
// image, or one whose size can't be read from its header, stretches to the box.
// Only the ratio matters, so it's passed scaled to a 1-inch long side: pptxgen
// reads any number ≥ 100 as EMU, which would wreck a very tall/wide picture.
const PPTX_SIZING = { cover: 'cover', contain: 'contain' };
function imageSizing(el, geo) {
  const type = PPTX_SIZING[fitOf(el)];
  const size = type && dataImageSize(el.src);
  if (!size) return {};
  const long = Math.max(size.w, size.h);
  return { w: size.w / long, h: size.h / long, sizing: { type, w: geo.w, h: geo.h } };
}

// A table element → one native PowerPoint table at the element's box: equal columns and rows, the header
// band, rules and text size the canvas draws (TABLE_STYLE, tableMetrics). A table has no rotation, flip, opacity or shadow, so none is written
// even if a stored one carries them.
function addTableElement(sld, el, objectName) {
  const display = tableDisplay(el);
  const { x, y, w, h } = display.box;
  const box = { x: inches(x), y: inches(y), w: inches(w), h: inches(h), ...(objectName && { objectName }) };
  if (!display.lines) {
    // Malformed stored cells or box: the same labelled box the canvas shows, never a repaired table.
    sld.addText(TABLE_PLACEHOLDER.label, {
      ...box, fill: { color: pptxHex(TABLE_PLACEHOLDER.fill) }, color: pptxHex(TABLE_PLACEHOLDER.ink),
      fontFace: 'Courier New', fontSize: PT(TABLE_PLACEHOLDER.fontSize), align: 'center', valign: 'middle',
    });
    return;
  }
  const { rowH, colW, fontSize, padX } = tableMetrics(el);
  const border = Array(4).fill({ type: 'solid', color: pptxHex(TABLE_STYLE.rule), pt: PT(1) });
  const cell = (text, row, formatted) => ({
    text: formatted ? cellText(formatted) : text,
    options: {
      bold: row === 0, color: pptxHex(TABLE_STYLE.ink), fontFace: 'Inter', fontSize: PT(fontSize),
      ...(formatted && cellFace(formatted)),
      fill: { color: pptxHex(tableRowStyle(row).fill) },
      align: 'left', valign: 'middle', margin: [0, inches(padX), 0, inches(padX)], border,
    },
  });
  const { lines } = display; // on one line each: a line break would be a second paragraph, and a taller row
  sld.addTable(lines.map((line, row) => line.map((text, column) => (
    cell(text, row, formattedCell(el, row, column))))), {
    ...box,
    colW: lines[0].map(() => inches(colW)),
    rowH: lines.map(() => inches(rowH)),
  });
}

// A text element's type as pptx options: size, weight, colour, face, tracking and opacity.
const textStyle = (el) => ({
  fontSize: PT(num(el.fontSize, 48)), bold: !!el.bold, italic: !!el.italic,
  // Match ElementView's DEFAULT_INK text default (not the deck theme's white
  // ink) so a colour-less text element isn't invisible.
  color: pptxHex(el.color || DEFAULT_INK), fontFace: el.fontFamily || 'Inter',
  // Letter spacing (slide px, from an unlocked layout) as PowerPoint's character spacing in points.
  ...(Number.isFinite(el.letterSpacing) && el.letterSpacing !== 0 && { charSpacing: PT(el.letterSpacing) }),
});

// Draw a slide's free-form elements over whatever the layout builder produced,
// so anything placed on the canvas survives export. Geometry/rotation/opacity
// map 1:1; image objectFit and text auto-fit aren't reproduced exactly.
// Each element keeps its encoded id as the visible name; only duplicate ids receive a suffix.
function addElements(pptx, sld, slide, objectNames) {
  // The deck is persisted/agent-authorable, so tolerate a non-array or null entries.
  const elements = Array.isArray(slide.elements) ? slide.elements : [];
  for (const [index, el] of elements.entries()) {
    if (el) addElement(pptx, sld, el, objectNames.get(index));
  }
}

function addElement(pptx, sld, el, objectName) {
  const ST = pptx.ShapeType;
  if (el.type === 'table') { addTableElement(sld, el, objectName); return; }
  const geo = elementGeo(el, objectName);
  const transparency = Number.isFinite(el.opacity) ? clampPct(100 - el.opacity) : undefined;
  const withOpacity = transparency != null ? { transparency } : {};
  // A drop shadow (any element type) → a pptx outer shadow. x/y px offset →
  // polar offset/angle; blur px → pt. Its opacity is the shared soft alpha
  // dimmed by the element opacity, since the canvas opacity dims the whole
  // element (shadow included) — matching the fill/line transparency. pptxgen
  // 3.12 emits the shape shadow with a hardcoded rotWithShape="0" (an ABSOLUTE
  // angle; the `rotateWithShape` option is ignored), so el.rot is baked into
  // the angle — on the canvas the drop-shadow filter and the rotate transform
  // share one node, so the offset turns with the shape.
  const op = clampPct(Number.isFinite(el.opacity) ? el.opacity : 100) / 100;
  const withShadow = isRenderableShadow(el.shadow) ? { shadow: {
    type: 'outer',
    color: pptxHex(el.shadow.color),
    opacity: keepZero(Math.round(SHADOW_OPACITY * op * 100) / 100), // round half-up (toFixed has a float artifact at .175)
    blur: keepZero(PT(el.shadow.blur)),
    offset: keepZero(PT(Math.hypot(el.shadow.x, el.shadow.y))),
    // The direction the canvas draws it (offset turned and mirrored with the
    // element), baked in because pptxgen 3.12 emits rotWithShape="0" — an
    // absolute angle.
    angle: keepZero(Math.round(shadowAngle(el))),
  } } : {};
  if (el.type === 'text') {
    const rich = el.asRuns && isRichText(el);
    sld.addText(rich ? runsOf(el) : writable(el.content || ''), {
      ...geo, ...(rich ? boxOfRuns(el) : { ...textStyle(el), underline: !!el.underline }), align: el.align || 'left', valign: valignOf(el),
      // The canvas sets text to the box's edges, and PowerPoint's single line (100 %) is the canvas's 1.2 em.
      margin: 0, lineSpacingMultiple: lineSpacingOf(el) / SINGLE_LINE,
      ...(el.nowrap && { wrap: false }), // a compiled box as wide as its words
      ...withOpacity, ...withShadow,
    });
    return;
  }
  if (el.type === 'image') {
    if (el.src) sld.addImage({ ...geo, ...imageSizing(el, geo), data: el.src, ...withOpacity, ...withShadow });
    return;
  }
  if (el.type === 'path') {
    // A freehand pen stroke → pptxgen custom geometry: the 0..1 points scaled
    // into the box's inch dims (pptxgen converts each to EMU within the path's
    // w/h, keying the first/moveTo vs the rest/lnTo), drawn as a line (stroke)
    // with no fill — matching the canvas SVG polyline.
    const pts = (Array.isArray(el.points) ? el.points : []).filter(isFinitePoint).map(([nx, ny], i) => ({
      x: nx * geo.w, y: ny * geo.h, ...(i === 0 ? { moveTo: true } : {}),
    }));
    if (pts.length < 2) return; // a 0/1-point path is degenerate (a corrupt custGeom); the canvas draws nothing either
    const lw = PT(num(el.strokeWidth, 2));
    const dt = dashType(el.strokeDash);
    // No `fill` key → pptxgen emits <a:noFill/> (pptxgen.cjs.js:5471), i.e. an
    // open stroke matching the canvas polyline ({type:'none'} would instead emit
    // an empty fill and inherit a theme fill). A 0/negative width draws no line —
    // pptxgen would otherwise emit <a:ln> + colour (a default ~0.75pt line) that
    // the canvas's zero-width stroke does not draw.
    sld.addShape(ST.custGeom, {
      ...geo, points: pts,
      ...(lw > 0 ? { line: { color: pptxHex(el.stroke || DEFAULT_INK), width: lw, ...withOpacity, ...(dt ? { dashType: dt } : {}) } } : {}),
      ...withShadow,
    });
    return;
  }
  // Shapes (incl. line) carry a colour fill; the registry drives the mapping.
  // A line maps to a rect at its real geometry — its height IS its thickness,
  // so the generic shape path covers it (def.pptx === 'rect').
  const def = shapeDef(el.type);
  // pptxgenjs writes only solid shape fills, so a gradient goes out as the
  // midpoint blend of its stops and the post-processor swaps in the real
  // a:gradFill (planFor). A malformed gradient falls back to the solid
  // `fill`, matching the canvas.
  const fillColor = isRenderableGradient(el.gradient) ? mixHex(el.gradient.from, el.gradient.to) : (el.fill || DEFAULT_INK);
  const fill = { color: pptxHex(fillColor), ...withOpacity };
  const opts = { ...geo, fill, ...withShadow };
  // A box shape's stroke → a pptx line (colour + pt width), matching the
  // canvas CSS border. Only the box shapes carry it (clip shapes don't stroke
  // on the canvas, so they don't here either — parity). See isStrokeableShape.
  if (hasVisibleStroke(el)) {
    // ...withOpacity so a translucent shape's outline matches its canvas border
    // (the canvas applies the element opacity to the whole div, border included).
    const dt = dashType(el.strokeDash);
    opts.line = { color: pptxHex(el.stroke), width: PT(el.strokeWidth), ...withOpacity, ...(dt ? { dashType: dt } : {}) };
  }
  // A rounded box keeps the canvas's corner radius (px), up to half its shorter side.
  if (def?.radius) opts.rectRadius = Math.min(def.radius / PX_PER_IN, geo.w / 2, geo.h / 2);
  sld.addShape(ST[def?.pptx] || ST.rect, opts);
}

// ---- template layouts ----
// A layout exports what the canvas compiles it to (core lib/slideLayouts.js; docs/CANVAS-EDITOR.md §6, decision 8):
// its elements one to one, its table and chart as PowerPoint's own, so they stay editable there, and its roadmap as
// shapes from the drawing the canvas paints.

// The layouts' monospace face, which few machines have; Courier New is everywhere, with the same advance.
const faceOf = (el) => (el.fontFamily ? { ...el, fontFamily: 'Courier New' } : el);

// Whether any of it is written as runs, which the post-processor then tidies.
function addLayout(pptx, sld, slide, context, metrics) {
  const elements = layoutElements(slide, { ...context, marks: true, grid: true }, metrics);
  for (const el of elements) {
    if (el.type === 'grid') addGrid(sld, el);
    else if (el.type !== 'graphic') addElement(pptx, sld, el.type === 'text' ? { ...faceOf(el), asRuns: true } : el);
    else if (slide.layout === 'chart') addChart(sld, el, slide);
    else addGraphic(pptx, sld, el, metrics);
  }
  return elements.some((el) => isRichText(el) || el.rows?.some(({ cells }) => cells.some(isRichText)));
}

// A layout's text formatted in part (one paragraph) as pptxgenjs runs, each with all of its type, so that it needs no
// XML runtime. pptxgenjs writes underline here and in a table only as an object, and gives a run what is falsy in it
// from the box: `boxOfRuns` has nothing that a run may be without.
const cellStyle = (el) => ({ ...textStyle(faceOf(el)), ...(el.underline && { underline: { style: 'sng' } }) });
const runsOf = (el) => textParagraphs(el)[0].runs.map((run) => ({ text: writable(run.text), options: cellStyle(run) }));
const boxOfRuns = (el) => textStyle(faceOf({ ...el, bold: false, italic: false }));
// A table cell's text and its type, from the text element that draws it.
const cellText = (el) => (isRichText(el) ? runsOf(el) : el.content ?? '');
const cellFace = (el) => (isRichText(el) ? boxOfRuns(el) : cellStyle(el));

// The Table layout's grid as one native table: rules between rows and round the outside, text inset at the two ends.
function addGrid(sld, { x, y, w, h, colW, pad, rule, rows }) {
  const line = { type: 'solid', color: pptxHex(rule), pt: PT(1) }, none = { type: 'none' };
  sld.addTable(rows.map(({ cells, fill, head, padTop, padBottom }) => {
    // Centred text needs only the uneven part of its padding, which leaves the row slack if PowerPoint sets it taller.
    const [top, bottom] = head ? [padTop, 0] : [Math.max(0, padTop - padBottom), Math.max(0, padBottom - padTop)];
    return cells.map((el, i) => {
      const [first, last] = [i === 0, i === cells.length - 1];
      return {
        text: el ? cellText(el) : '',
        options: {
          ...(el && { ...cellFace(el), lineSpacingMultiple: lineSpacingOf(el) / SINGLE_LINE }),
          fill: { color: pptxHex(fill) }, valign: head ? 'top' : 'middle', align: 'left',
          margin: [inches(top), last ? inches(pad) : 0, inches(bottom), first ? inches(pad) : 0],
          border: [padTop ? line : none, last ? line : none, padBottom ? line : none, first ? line : none],
        },
      };
    });
  }), { x: inches(x), y: inches(y), w: inches(w), h: inches(h), colW: colW.map(inches), rowH: rows.map((r) => inches(r.h)) });
}

function chartBox({ y, h }) {
  const height = Math.max(200, Math.min(h, 1040 - y));
  return { y: Math.min(y, 1080 - height), h: height };
}

// A native, editable chart where the layout draws its graphic, in the same series colours and label size.
function addChart(sld, el, slide) {
  const { type, barDir, data } = chartSpec(slide);
  const { items } = el.graphic;
  // One series of bars has a colour per bar, and its values over them; the rest take the series palette the canvas uses.
  const loneBars = type === 'bar' && data.length === 1;
  const gridline = items.find((it) => it.kind === 'line');
  const label = '888888', size = PT((CHART_FONTS.tick.fontSize * el.w) / el.graphic.w);
  sld.addChart(type, data, {
    // A donut's drawing is taller than the slide has room for (its foot is empty on the canvas): the chart ends above
    // the slide's foot, or keeps a height it can be read at under a heading that leaves less.
    ...elementGeo({ ...el, ...chartBox(el) }),
    // A copy, so pptxgenjs can't mutate the frozen source.
    chartColors: loneBars ? items.filter((it) => it.tag === 'bar').map((it) => cssToPptx(it.fill)) : [...CHART_SERIES_HEX],
    ...(loneBars && { showValue: true, dataLabelFormatCode: 'General', dataLabelPosition: 'outEnd', dataLabelColor: '222222', dataLabelFontFace: 'Inter', dataLabelFontSize: size }),
    ...(gridline && { valGridLine: { color: cssToPptx(gridline.stroke), size: PT(1) }, valAxisLineShow: false, catAxisLineShow: false }),
    // A doughnut has no category axis, so its slices are only identifiable via
    // the legend + on-slice percentages — always show those for doughnut/pie.
    showLegend: data.length > 1 || type === 'doughnut', legendPos: type === 'doughnut' ? 'r' : 'b', legendColor: label, legendFontFace: 'Inter',
    showTitle: false,
    catAxisLabelColor: label, valAxisLabelColor: label,
    catAxisLabelFontFace: 'Inter', valAxisLabelFontFace: 'Inter',
    catAxisLabelFontSize: size, valAxisLabelFontSize: size, legendFontSize: size,
    ...(barDir ? { barDir } : {}),
    ...(type === 'doughnut' ? { holeSize: 60, showPercent: true, dataLabelColor: 'FFFFFF', dataLabelFontFace: 'Inter' } : {}),
  });
}

// A roadmap's drawing (core lib/chartGraphic.js roadmapGraphic: rects, lines and labels) as native shapes and text.
function addGraphic(pptx, sld, el, metrics) {
  const { graphic } = el;
  const k = el.w / graphic.w;
  const X = (v) => IN(el.x + v * k), Y = (v) => IN(el.y + v * k), S = (v) => IN(v * k);
  for (const it of graphic.items) {
    if (it.kind === 'line') {
      sld.addShape(pptx.ShapeType.line, {
        x: X(it.x1), y: Y(it.y1), w: S(it.x2 - it.x1), h: S(it.y2 - it.y1),
        line: { color: cssToPptx(it.stroke), width: PT((it.width ?? 1) * k), ...(it.dash && { dashType: 'dash' }) },
      });
    } else if (it.kind === 'rect') {
      sld.addShape(pptx.ShapeType.roundRect, {
        x: X(it.x), y: Y(it.y), w: S(it.w), h: S(it.h), rectRadius: S(Math.min(it.rx, it.w / 2, it.h / 2)),
        fill: { color: cssToPptx(it.fill), transparency: 100 - 100 * it.opacity },
      });
    } else if (it.text) {
      // One line at its baseline: a box from the font's ascent over it, never wrapped, as the canvas draws it.
      const { fontSize, fontFamily, fontWeight = 400 } = it.font;
      const type = { fontSize: fontSize * k, bold: fontWeight >= 600, content: it.text, color: cssHex(it.fill), ...(fontFamily !== 'Inter' && { fontFamily }) };
      const { ascent, descent } = metrics.font({ ...type, weight: fontWeight });
      const box = { type: 'text', nowrap: true, x: el.x + it.x * k, y: el.y + it.y * k - ascent, h: ascent + descent, valign: 'top', ...type };
      const w = metrics.lastLineWidth({ ...box, w: 1e6 });
      addElement(pptx, sld, faceOf({ ...box, w }));
    }
  }
}

// A slide whose layout nothing here knows: its title and body, on white.
function addGenericSlide(sld, slide, headingScale) {
  const add = (key, value, opts) => sld.addText(value, { x: 0.5, w: 9, fontFace: 'Inter', ...opts, ...fmtOpts(slide.fmt?.[key]) });
  add('title', slide.title || slide.layout || '', { y: 0.4, h: 0.7, fontSize: 24 * headingScale, bold: true, color: SCHEME_COLORS[''].ink });
  if (slide.body || slide.subtitle) {
    add(slide.body ? 'body' : 'subtitle', slide.body || slide.subtitle, { y: 1.3, h: 4, fontSize: 14, color: '333333', wrap: true, valign: 'top' });
  }
}

// ---- main export function ----
export const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

// Save a file the way pptxgenjs' own writeFile does in the browser: a
// temporary <a download> on an object URL.
function download(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke after a beat, as pptxgenjs does: Firefox can otherwise fail the
  // download with 'blob:null' (pptxgenjs issue #81).
  setTimeout(() => URL.revokeObjectURL(url), 100);
}

/**
 * Write PPTX bytes without downloading or accessing browser image APIs.
 * Supply xml for grouped/gradient shapes outside browsers, and prepareImages
 * when the host needs raster EXIF normalization. `textMetrics` (the renderer's
 * textMetrics(), for a host with a canvas) places a layout's text exactly where
 * the canvas has it; without it, built-in font widths place it closely.
 * @param {Object} deck — SAMPLE_DECK-shaped object
 */
export async function writePptx(deck, { includeNotes = true, range = null, xml, prepareImages, signal, textMetrics = estimatedMetrics } = {}) {
  throwIfAborted(signal);
  const pptx = new pptxgen();
  pptx.layout = 'LAYOUT_16x9';
  pptx.title = deck.title || 'Stagecraft Presentation';
  pptx.subject = deck.subtitle || '';
  pptx.author = deck.author || 'Stagecraft';

  const accent = accentOf(deck);

  // Flatten slides in section order (the same order the canvas/sorter render +
  // the export-modal range is measured against — single-sourced via flattenDeck).
  const flat = flattenDeck(deck);
  // An optional 1-indexed inclusive slide range selects a contiguous subset. Clamp
  // both bounds into [1, len] and normalise (swap if inverted) so ANY caller — not
  // just the modal, which already clamps — gets a sane slice rather than a silently
  // empty/truncated deck; an absent range exports the full flattened order.
  let slides = flat, start = 0;
  if (range) {
    const len = flat.length;
    const clampIdx = (n, dflt) => Math.max(1, Math.min(len, Number.isFinite(n) ? Math.trunc(n) : dflt));
    const a = clampIdx(range.from, 1), b = clampIdx(range.to, len);
    start = Math.min(a, b) - 1;
    slides = flat.slice(start, Math.max(a, b));
  }
  // Image decoding belongs to the host; the browser wrapper supplies EXIF normalization.
  if (prepareImages) slides = await prepareImages(slides);
  throwIfAborted(signal);

  // PowerPoint sections mirror the deck's sections. pptxgenjs files any slide
  // added without a sectionTitle into a "Default-N" section once one exists, so
  // the loop below passes one for every slide. Titles must be unique (pptxgenjs looks
  // sections up by title): an unnamed section gets "Section N", a repeat gets
  // " (2)". Only sections with exported slides are emitted (a range may drop some).
  const sectionTitles = new Map();
  const taken = new Set();
  const sectionIndex = new Map((deck.sections || []).map((sec, i) => [sec.id, i]));
  for (const slide of slides) {
    if (sectionTitles.has(slide.sectionId)) continue;
    const base = (slide.sectionName || '').trim() || `Section ${sectionIndex.get(slide.sectionId) + 1}`;
    let title = base;
    for (let n = 2; taken.has(title); n += 1) title = `${base} (${n})`;
    taken.add(title);
    sectionTitles.set(slide.sectionId, title);
    pptx.addSection({ title });
  }

  const plans = [];
  for (const [index, slide] of slides.entries()) {
    // The slide is created here, filed in its PowerPoint section and painted, so the builders only draw.
    const sld = pptx.addSlide({ sectionTitle: sectionTitles.get(slide.sectionId) });
    // A blank slide is its own hex bgColor (white fallback, like the canvas), with no template to draw.
    sld.background = { color: pptxHex(slide.layout !== 'blank' ? layoutBackground(slide, accent) : isHexColor(slide.bgColor) ? slide.bgColor : '#ffffff') };
    const objectNames = slideObjectNames(slide);
    const plan = planFor(slide, objectNames);
    if (COMPILED_LAYOUTS.has(slide.layout)) {
      plan.runs = addLayout(pptx, sld, slide, { deck, accent, sectionName: slide.sectionName, num: start + index + 1, total: flat.length }, textMetrics);
    } else if (slide.layout !== 'blank') addGenericSlide(sld, slide, resolveHeadingScale(deck));
    // Overlay the free-form elements layer (any layout may carry it).
    addElements(pptx, sld, slide, objectNames);
    // The cells of a table element are written in runs too, if they are formatted.
    if (Array.isArray(slide.elements) && slide.elements.some((el) => el?.type === 'table' && el.fmt)) plan.runs = true;
    plans.push(plan);
    if (includeNotes) {
      const n = resolveNotes(slide);
      if (n) sld.addNotes(n);
    }
  }

  const raw = await pptx.write({ outputType: 'arraybuffer' });
  throwIfAborted(signal);
  const data = await postProcess(raw, plans, { xml, signal });
  throwIfAborted(signal);
  return new Uint8Array(data);
}

/** Browser compatibility wrapper; hosts can use writePptx for explicit saving. */
export async function exportToPPTX(deck, options = {}) {
  const data = await writePptx(deck, { prepareImages: uprightSlides, ...options });
  const fileName = `${(deck.title || 'presentation').replace(/[^a-z0-9]/gi, '_')}.pptx`;
  download(new Blob([data], { type: PPTX_MIME }), fileName);
  return fileName;
}
