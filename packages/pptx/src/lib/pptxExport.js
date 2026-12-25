import pptxgen from 'pptxgenjs';
import { throwIfAborted } from '@stagecraft/io';
import { chartSpec, CHART_SERIES_HEX } from '@stagecraft/core/lib/chartSpec.js';
import { SEVERITY_HEX } from '@stagecraft/core/lib/riskSpec.js';
import { roadmapModel, ROADMAP_HEX, ROADMAP_LABELS, ROADMAP_STATES } from '@stagecraft/core/lib/roadmapSpec.js';
import { resolveNotes } from '@stagecraft/core/data/deck.js';
import { flattenDeck } from '@stagecraft/core/lib/deckOrder.js';
import { CANVAS_BASELINE_PX } from '@stagecraft/core/lib/fontBaselines.js';
import { resolveHeadingScale } from '@stagecraft/core/lib/headingScale.js';
import { pptxHex, isHexColor, mixHex } from '@stagecraft/core/lib/color.js';
import { SLIDE_W, SHADOW_OPACITY, isRenderableShadow, isRenderableGradient, isFinitePoint, dashType, lineSpacingOf, valignOf, INK as DEFAULT_INK, fitOf, shadowAngle } from '@stagecraft/core/lib/elements.js';
import { dataImageSize } from '@stagecraft/core/lib/imageSize.js';
import { TABLE_PLACEHOLDER, TABLE_STYLE, tableDisplay, tableMetrics } from '@stagecraft/core/lib/tableData.js';
import { shapeDef, hasVisibleStroke } from '@stagecraft/core/lib/shapes.js';
import { LIGHT_INK, SCHEME_COLORS, slideBgClass } from '@stagecraft/core/lib/slideScheme.js';
import { uprightSlides } from '@stagecraft/core/lib/imageOrientation.js';
import { postProcess, planFor, slideObjectNames } from './pptxPost.js';

// ---- deck theme accent (fallback to indigo) ----
// The deck theme only tints accents; the slide background/ink come from the
// per-slide scheme below.
const THEME_ACCENT = {
  indigo: '7C5FDC', amber: 'D4A830', emerald: '2ECC71', magenta: 'CC2E88', coral: 'E05C3A', slate: '6E7A90',
};

// Per-slide colour schemes, keyed by the canvas background class (slideBgClass —
// shared with SlideRenderer) and matching the `.slide*` CSS in styles/slides.css. bg/ink/
// body/muted/panel/rule are the tokens every builder reads, so a slide exports in
// the scheme it renders in. A Map so a deck-supplied class can't hit a prototype key.
// bg/ink come from SCHEME_COLORS (slideScheme.js), shared with the canvas layout compilers.
const LIGHT = { ...SCHEME_COLORS[''], body: '333333', muted: '888888', panel: 'F7F5F0', rule: 'E8E5DF' };
const INK = { ...SCHEME_COLORS.ink, body: 'CCCCCC', muted: 'AAAAAA', panel: '1F2228', rule: '33363D' };
const SCHEMES = new Map([
  ['', LIGHT],
  ['ink', INK],
  ['dark', { ...INK, ...SCHEME_COLORS.dark }],
  ['cream', { ...LIGHT, ...SCHEME_COLORS.cream }],
]);
function schemeFor(slide, accent) {
  // A blank slide is light content on its own hex bgColor (white fallback, like the canvas).
  if (slide.layout === 'blank') return { ...LIGHT, bg: isHexColor(slide.bgColor) ? pptxHex(slide.bgColor) : LIGHT.bg };
  const cls = slideBgClass(slide);
  if (cls === 'accent') return { ...INK, bg: accent, ink: LIGHT_INK.accent, body: 'F0F0F0', muted: 'E6E6E6' };
  return SCHEMES.get(cls) || LIGHT; // an unknown class renders the white default
}

// ---- free-form elements overlay (slide.elements) ----
// The slide is authored in an `SLIDE_W`-wide px space; LAYOUT_16x9 is 10 in
// wide, so both axes scale by the same px/in (derive it from SLIDE_W rather than
// hardcode, so a change to the authoring width rescales the export too). Fonts:
// 72 pt/in.
const SLIDE_IN_W = 10; // LAYOUT_16x9 width in inches
const PX_PER_IN = SLIDE_W / SLIDE_IN_W;
const IN = (px) => +(px / PX_PER_IN).toFixed(4);
const PT = (px) => +((px * 72) / PX_PER_IN).toFixed(2);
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

// Per-field/per-item formatting (slide.fmt, keyed by the renderer's E() path —
// 'title', 'items.0.t', 'rows.1.4', …). Map a fmt record to pptx text-option
// overrides: bold/italic/underline/colour translate 1:1, and only set props
// override (so un-setting returns the field to its template baseline, matching
// the canvas). `fontSize` is NOT applied here — fmt.fontSize is an absolute
// canvas-px size while the builders use a hand-tuned pt scale (not PT(px)), so it
// can't translate 1:1. Instead `fmtText` scales the builder's pt baseline by the
// canvas ratio for fields that opt in via `basePx` (see CANVAS_BASELINE_PX).
// Keep the prop set in sync with the canvas equivalent `fmtStyle` (slideFmt.js)
// and the `FMT_PROP_OK` gate (deckUtils.js) if a new formatting prop is added.
function fmtOpts(fmt) {
  if (!fmt || typeof fmt !== 'object') return undefined;
  const o = {};
  if (fmt.bold) o.bold = true;
  if (fmt.italic) o.italic = true;
  // Object form, not `true`: pptxgenjs normalizes a boolean underline to
  // {style:'sng'} only on the addText path — table cells (addTable) emit the
  // underline XML only for an object/string, so a boolean would silently drop
  // in exported tables. The object form underlines on both paths.
  if (fmt.underline) o.underline = { style: 'sng' };
  // Only a #hex colour exports faithfully. The patch gate allows any string for
  // fmt.color and the toolbar emits #rrggbb, but an AI patch could set a named/
  // oklch colour toHex can't convert (it would fall back to indigo) — leave the
  // field's own colour rather than export a wrong one.
  if (isHexColor(fmt.color)) o.color = pptxHex(fmt.color);
  return o;
}
// The export pt size for a field: its hand-tuned pt baseline, scaled by the canvas
// ratio (fmt.fontSize ÷ basePx) when the field opts in with a positive basePx and a
// valid authored size; otherwise the bare baseline. Shared by the addText path
// (fmtText) and the table-cell builder (cellOpts) so both scale identically. All
// operands must be finite + positive — a malformed (gate-bypassing) fmt.fontSize
// floors to the baseline rather than emitting a NaN/Infinity pt size.
const scaledPt = (basePt, basePx, fmtFontSize) =>
  (basePx > 0 && Number.isFinite(basePt) && Number.isFinite(fmtFontSize) && fmtFontSize > 0)
    ? +(basePt * (fmtFontSize / basePx)).toFixed(2)
    : basePt;
// addText with the slide.fmt[key] override (if any) merged over the base options.
// When the builder supplies `basePx` (the field's canvas default font size), an
// authored `fmt.fontSize` (absolute canvas px) scales the hand-tuned pt baseline via
// scaledPt — so a field resized on the canvas exports at the same proportion. `basePx`
// is stripped (not a pptx option); fields with no basePx keep their pt baseline.
function fmtText(sld, slide, key, value, opts) {
  const { basePx, scale = 1, ...base } = opts;
  const fmt = slide.fmt?.[key]; // the fmt record, read once (B/I/U/colour + fontSize)
  // A deck-level heading `scale` (passed only for titles) multiplies BOTH the pt
  // baseline and basePx, so an unformatted title scales by it while an absolute
  // per-field fmt.fontSize cancels it out of the ratio (canvas↔export parity). Other
  // fields pass no scale (1), so their fontSize is unchanged.
  const sc = Number.isFinite(scale) && scale > 0 ? scale : 1;
  sld.addText(value, { ...base, ...fmtOpts(fmt), fontSize: scaledPt(base.fontSize * sc, basePx * sc, fmt?.fontSize) });
}

function elementGeo(el, objectName) {
  const g = { x: IN(num(el.x)), y: IN(num(el.y)), w: IN(num(el.w)), h: IN(num(el.h)) };
  const rot = num(el.rot);
  if (rot) g.rotate = rot; // pptx rotates about the shape centre, like the canvas
  if (el.id != null) g.objectName = objectName; // shared with the post-processor's patch plan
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
// band, rules and text size the canvas draws (TABLE_STYLE, tableMetrics). Inches are passed unrounded, since a
// table's tracks must add up to its frame. A table has no rotation, flip, opacity or shadow, so none is written
// even if a stored one carries them.
function addTableElement(sld, el, objectName) {
  const inches = (px) => px / PX_PER_IN;
  const display = tableDisplay(el);
  const { x, y, w, h } = display.box;
  const box = { x: inches(x), y: inches(y), w: inches(w), h: inches(h), ...(el.id != null ? { objectName } : {}) };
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
  const cell = (text, header) => ({
    text,
    options: {
      bold: header, color: pptxHex(TABLE_STYLE.ink), fontFace: 'Inter', fontSize: PT(fontSize),
      fill: { color: pptxHex(header ? TABLE_STYLE.headerFill : TABLE_STYLE.bodyFill) },
      align: 'left', valign: 'middle', margin: [0, inches(padX), 0, inches(padX)], border,
    },
  });
  const { lines } = display; // on one line each: a line break would be a second paragraph, and a taller row
  sld.addTable(lines.map((line, row) => line.map((text) => cell(text, row === 0))), {
    ...box,
    colW: lines[0].map(() => inches(colW)),
    rowH: lines.map(() => inches(rowH)),
  });
}

// Draw a slide's free-form elements over whatever the layout builder produced,
// so anything placed on the canvas survives export. Geometry/rotation/opacity
// map 1:1; image objectFit and text auto-fit aren't reproduced exactly.
// Each element keeps its encoded id as the visible name; only duplicate ids receive a suffix.
function addElements(pptx, sld, slide, objectNames) {
  const ST = pptx.ShapeType;
  // The deck is persisted/agent-authorable, so tolerate a non-array or null entries.
  const elements = Array.isArray(slide.elements) ? slide.elements : [];
  for (const [index, el] of elements.entries()) {
    if (!el) continue;
    if (el.type === 'table') { addTableElement(sld, el, objectNames.get(index)); continue; }
    const geo = elementGeo(el, objectNames.get(index));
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
      sld.addText(el.content || '', {
        ...geo, fontSize: PT(num(el.fontSize, 48)), bold: !!el.bold, italic: !!el.italic,
        underline: !!el.underline, align: el.align || 'left', valign: valignOf(el), lineSpacingMultiple: lineSpacingOf(el),
        // Match ElementView's DEFAULT_INK text default (not the deck theme's white
        // ink) so a colour-less text element isn't invisible.
        color: pptxHex(el.color || DEFAULT_INK), fontFace: el.fontFamily || 'Inter', ...withOpacity, ...withShadow,
        // Letter spacing (slide px, from an unlocked layout) as PowerPoint's character spacing in points.
        ...(Number.isFinite(el.letterSpacing) && el.letterSpacing !== 0 && { charSpacing: PT(el.letterSpacing) }),
      });
      continue;
    }
    if (el.type === 'image') {
      if (el.src) sld.addImage({ ...geo, ...imageSizing(el, geo), data: el.src, ...withOpacity, ...withShadow });
      continue;
    }
    if (el.type === 'path') {
      // A freehand pen stroke → pptxgen custom geometry: the 0..1 points scaled
      // into the box's inch dims (pptxgen converts each to EMU within the path's
      // w/h, keying the first/moveTo vs the rest/lnTo), drawn as a line (stroke)
      // with no fill — matching the canvas SVG polyline.
      const pts = (Array.isArray(el.points) ? el.points : []).filter(isFinitePoint).map(([nx, ny], i) => ({
        x: nx * geo.w, y: ny * geo.h, ...(i === 0 ? { moveTo: true } : {}),
      }));
      if (pts.length < 2) continue; // a 0/1-point path is degenerate (a corrupt custGeom); the canvas draws nothing either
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
      continue;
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
    sld.addShape(ST[def?.pptx] || ST.rect, opts);
  }
}

// ---- per-layout slide builders ----
// Each draws one layout's template onto `sld`, which the export loop has already
// created (in its PowerPoint section) and painted with the slide's scheme bg.
function addCoverSlide(pptx, sld, slide, tc) {
  fmtText(sld, slide, 'title', slide.title || 'Untitled', {
    x: 0.5, y: 2.5, w: 9, h: 1.2,
    fontSize: 44, basePx: CANVAS_BASELINE_PX.cover.title, scale: tc.headingScale, bold: true, color: tc.ink,
    fontFace: 'Inter', align: 'left',
  });
  if (slide.subtitle) {
    fmtText(sld, slide, 'subtitle', slide.subtitle, {
      x: 0.5, y: 3.9, w: 9, h: 0.5,
      fontSize: 16, basePx: CANVAS_BASELINE_PX.cover.subtitle, color: tc.muted,
      fontFace: 'Inter', align: 'left',
    });
  }
}

function addAgendaSlide(pptx, sld, slide, tc) {
  fmtText(sld, slide, 'title', slide.title || 'Agenda', {
    x: 0.5, y: 0.4, w: 9, h: 0.6,
    fontSize: 22, basePx: CANVAS_BASELINE_PX.agenda.title, scale: tc.headingScale, bold: true, color: tc.ink, fontFace: 'Inter',
  });
  const items = slide.items || [];
  let row = 0; // gap-free layout position; `i` stays the true index for the fmt key
  items.forEach((it, i) => {
    if (!it) return; // null item — skip like the canvas, keep `i` the true fmt index
    const y = 1.3 + row * 0.9;
    row += 1;
    fmtText(sld, slide, `items.${i}.n`, it.n, { x: 0.5, y, w: 0.5, h: 0.4, fontSize: 12, basePx: CANVAS_BASELINE_PX.agenda['items.n'], color: tc.accent, fontFace: 'Courier New' });
    fmtText(sld, slide, `items.${i}.t`, it.t, { x: 1.1, y, w: 5, h: 0.4, fontSize: 15, basePx: CANVAS_BASELINE_PX.agenda['items.t'], bold: true, color: tc.ink, fontFace: 'Inter' });
    fmtText(sld, slide, `items.${i}.d`, it.d, { x: 1.1, y: y + 0.38, w: 7, h: 0.35, fontSize: 11, basePx: CANVAS_BASELINE_PX.agenda['items.d'], color: tc.muted, fontFace: 'Inter' });
  });
}

function addDividerSlide(pptx, sld, slide, tc) {
  if (slide.chapter) {
    // Decorative chapter numeral — a raw addText (not a fmt field), so no fmt/size
    // parity applies; only the divider title (below) opts into fontSize scaling.
    sld.addText(slide.chapter, {
      x: 0.5, y: 2.0, w: 2, h: 0.6,
      fontSize: 48, bold: true, color: slide.bg === 'accent' ? tc.ink : tc.accent,
      fontFace: 'Courier New',
    });
  }
  fmtText(sld, slide, 'title', slide.title || '', {
    x: 0.5, y: 3.0, w: 9, h: 0.8,
    fontSize: 36, basePx: CANVAS_BASELINE_PX.divider.title, scale: tc.headingScale, bold: true, color: tc.ink, fontFace: 'Inter',
  });
}

function addKpiSlide(pptx, sld, slide, tc) {
  fmtText(sld, slide, 'title', slide.title || '', {
    x: 0.5, y: 0.3, w: 9, h: 0.5, fontSize: 20, basePx: CANVAS_BASELINE_PX.kpi.title, scale: tc.headingScale, bold: true, color: tc.ink, fontFace: 'Inter',
  });
  const kpis = slide.kpis || [];
  const cols = 3;
  let n = 0; // grid position of rendered cards (gap-free); `i` stays the true fmt index
  kpis.forEach((k, i) => {
    if (!k) return; // null KPI — skip like the canvas, keep `i` the true fmt index
    const col = n % cols;
    const row = Math.floor(n / cols);
    n += 1;
    const x = 0.5 + col * 3.2;
    const y = 1.1 + row * 1.8;
    sld.addShape(pptx.ShapeType.rect, { x, y, w: 3, h: 1.5, fill: { color: tc.panel }, line: { color: tc.rule, width: 1 } });
    fmtText(sld, slide, `kpis.${i}.val`, k.val || '', { x, y: y + 0.2, w: 3, h: 0.6, fontSize: 28, basePx: CANVAS_BASELINE_PX.kpi['kpis.val'], bold: true, color: tc.ink, align: 'center', fontFace: 'Inter' });
    fmtText(sld, slide, `kpis.${i}.label`, k.label || '', { x, y: y + 0.85, w: 3, h: 0.3, fontSize: 11, basePx: CANVAS_BASELINE_PX.kpi['kpis.label'], color: tc.muted, align: 'center', fontFace: 'Inter' });
    const deltaColor = k.good === true ? '2ECC71' : k.good === false ? 'E74C3C' : tc.muted;
    fmtText(sld, slide, `kpis.${i}.delta`, k.delta || '', { x, y: y + 1.15, w: 3, h: 0.25, fontSize: 10, basePx: CANVAS_BASELINE_PX.kpi['kpis.delta'], color: deltaColor, align: 'center', fontFace: 'Courier New' });
  });
}

function addTextSlide(pptx, sld, slide, tc) {
  if (slide.title) {
    fmtText(sld, slide, 'title', slide.title, {
      x: 0.5, y: 0.4, w: 9, h: 0.7, fontSize: 26, basePx: CANVAS_BASELINE_PX.text.title, scale: tc.headingScale, bold: true, color: tc.ink, fontFace: 'Inter',
    });
  }
  if (slide.body) {
    fmtText(sld, slide, 'body', slide.body, {
      x: 0.5, y: 1.3, w: 9, h: 4, fontSize: 15, basePx: CANVAS_BASELINE_PX.text.body, color: tc.body, fontFace: 'Inter', valign: 'top',
      wrap: true,
    });
  }
}

function addListSlide(pptx, sld, slide, tc) {
  fmtText(sld, slide, 'title', slide.title || '', {
    x: 0.5, y: 0.3, w: 9, h: 0.6, fontSize: 24, basePx: CANVAS_BASELINE_PX.list.title, scale: tc.headingScale, bold: true, color: tc.ink, fontFace: 'Inter',
  });
  const items = slide.items || [];
  let row = 0; // gap-free position; `i` stays the true index for the fmt key
  items.forEach((item, i) => {
    if (item == null) return; // nullish bullet — skip like the canvas (no "• null"), keep `i` the true index
    fmtText(sld, slide, `items.${i}`, `• ${item}`, {
      x: 0.7, y: 1.2 + row * 0.65, w: 8.5, h: 0.55,
      fontSize: 14, basePx: CANVAS_BASELINE_PX.list.items, color: tc.body, fontFace: 'Inter',
    });
    row += 1;
  });
}

// A table cell's pptx options: the hand-tuned base (colour/face/fill) plus the
// per-cell fmt — B/I/U/colour merged 1:1, and the 11pt cell baseline scaled by the
// canvas ratio (via scaledPt), the same parity the addText fields get. Header + body
// share the 11pt baseline but differ in canvas px, so pass basePx per cell type. The
// explicit fontSize sits after `...base` (replacing its bare baseline) and fmtOpts
// never sets fontSize, so the scaled size always wins.
const TABLE_CELL_PT = 11;
const cellOpts = (slide, key, basePx, base) => {
  const fmt = slide.fmt?.[key];
  return { ...base, fontSize: scaledPt(TABLE_CELL_PT, basePx, fmt?.fontSize), ...fmtOpts(fmt) };
};

function addTableSlide(pptx, sld, slide, tc) {
  fmtText(sld, slide, 'title', slide.title || '', {
    x: 0.5, y: 0.3, w: 9, h: 0.5, fontSize: 20, basePx: CANVAS_BASELINE_PX.table.title, scale: tc.headingScale, bold: true, color: tc.ink, fontFace: 'Inter',
  });
  const cols = slide.columns || [];
  const rows = slide.rows || [];
  if (cols.length && rows.length) {
    const tableRows = [
      cols.map((c, ci) => ({ text: c, options: cellOpts(slide, `columns.${ci}`, CANVAS_BASELINE_PX.table.columns, { bold: true, color: tc.accent, fontFace: 'Courier New', fill: { color: tc.panel } }) })),
      ...rows.map((row, ri) => row.map((cell, ci) => ({ text: cell, options: cellOpts(slide, `rows.${ri}.${ci}`, CANVAS_BASELINE_PX.table.rows, { color: tc.body, fontFace: 'Inter' }) }))),
    ];
    sld.addTable(tableRows, {
      x: 0.5, y: 1.0, w: 9, colW: Array(cols.length).fill(9 / cols.length),
      border: { type: 'solid', color: tc.rule, pt: 1 },
    });
  }
}

// Real, editable PPTX chart (native pptxgenjs chart) instead of a text placeholder.
function addChartSlide(pptx, sld, slide, tc) {
  fmtText(sld, slide, 'title', slide.title || 'Chart', {
    x: 0.5, y: 0.3, w: 9, h: 0.5, fontSize: 20, basePx: CANVAS_BASELINE_PX.chart.title, scale: tc.headingScale, bold: true, color: tc.ink, fontFace: 'Inter',
  });
  const { type, barDir, data } = chartSpec(slide);
  sld.addChart(type, data, {
    x: 0.5, y: 1.0, w: 9, h: 4.0,
    chartColors: [...CHART_SERIES_HEX], // same palette the canvas uses; copy so pptxgenjs can't mutate the frozen source
    // A doughnut has no category axis, so its slices are only identifiable via
    // the legend + on-slice percentages — always show those for doughnut/pie.
    showLegend: data.length > 1 || type === 'doughnut', legendPos: 'b', legendColor: tc.muted, legendFontFace: 'Inter',
    showTitle: false,
    catAxisLabelColor: tc.muted, valAxisLabelColor: tc.muted,
    catAxisLabelFontFace: 'Inter', valAxisLabelFontFace: 'Inter',
    ...(barDir ? { barDir } : {}),
    ...(type === 'doughnut' ? { holeSize: 60, showPercent: true, dataLabelColor: 'FFFFFF', dataLabelFontFace: 'Inter' } : {}),
  });
}

function addSplitSlide(pptx, sld, slide, tc) {
  fmtText(sld, slide, 'title', slide.title || '', {
    x: 0.5, y: 0.4, w: 5.5, h: 0.8, fontSize: 26, basePx: CANVAS_BASELINE_PX.split.title, scale: tc.headingScale, bold: true, color: tc.ink, fontFace: 'Inter',
  });
  if (slide.body) {
    fmtText(sld, slide, 'body', slide.body, {
      x: 0.5, y: 1.4, w: 5.5, h: 3.5, fontSize: 14, basePx: CANVAS_BASELINE_PX.split.body, color: tc.body, fontFace: 'Inter', wrap: true, valign: 'top',
    });
  }
  const stats = slide.stats || [];
  let srow = 0; // gap-free position; `i` stays the true index for the fmt key
  stats.forEach((s, i) => {
    if (!s) return; // null stat — skip like the canvas, keep `i` the true fmt index
    const y = 1.0 + srow * 1.4;
    srow += 1;
    fmtText(sld, slide, `stats.${i}.val`, s.val || '', { x: 6.5, y, w: 3, h: 0.7, fontSize: 32, basePx: CANVAS_BASELINE_PX.split['stats.val'], bold: true, color: tc.accent, align: 'center', fontFace: 'Inter' });
    fmtText(sld, slide, `stats.${i}.lbl`, s.lbl || '', { x: 6.5, y: y + 0.65, w: 3, h: 0.4, fontSize: 12, basePx: CANVAS_BASELINE_PX.split['stats.lbl'], color: tc.muted, align: 'center', fontFace: 'Inter' });
  });
}

function addRisksSlide(pptx, sld, slide, tc) {
  fmtText(sld, slide, 'title', slide.title || '', {
    x: 0.5, y: 0.3, w: 9, h: 0.5, fontSize: 22, basePx: CANVAS_BASELINE_PX.risks.title, scale: tc.headingScale, bold: true, color: tc.ink, fontFace: 'Inter',
  });
  // Iterate the raw array with its true index `i` (so a fmt key like `items.2.t`
  // matches the renderer, which keys per-item fmt by the original index), but
  // drop falsy items like the canvas does and lay survivors out gap-free via a
  // separate `row` counter — mirroring the renderer's flex column.
  const items = Array.isArray(slide.items) ? slide.items : [];
  let row = 0;
  items.forEach((it, i) => {
    if (!it) return; // malformed item — skip (matches the canvas), keep `i` the true index
    const y = 1.1 + row * 1.3;
    row += 1;
    // Severity colours come from the shared palette (exact sRGB of the canvas
    // oklch), so the export matches the on-screen severity colour. Spell the
    // severity out next to the dot too: in the export the colour is the only
    // severity cue (the canvas also shows a "{sev} RISK" label), and a
    // traffic-light red/green ramp is the classic red-green colour-blind case —
    // the word keeps severity legible without relying on colour.
    const sevLabel = it.sev ? `● ${String(it.sev).toUpperCase()}` : '●';
    // wrap:false — the gutter box is only wide enough for one line; without it
    // PptxGenJS would wrap "● HIGH" onto two lines once PowerPoint's text inset
    // eats into the 0.6" width. (Severity isn't a formattable field — no fmt.)
    sld.addText(sevLabel, { x: 0.4, y: y + 0.05, w: 0.6, h: 0.4, fontSize: 13, bold: true, color: SEVERITY_HEX[it.sev] || SEVERITY_HEX.fallback, fontFace: 'Inter', wrap: false });
    fmtText(sld, slide, `items.${i}.t`, it.t || '', { x: 1.1, y, w: 8.4, h: 0.45, fontSize: 15, basePx: CANVAS_BASELINE_PX.risks['items.t'], bold: true, color: tc.ink, fontFace: 'Inter' });
    fmtText(sld, slide, `items.${i}.d`, it.d || '', { x: 1.1, y: y + 0.45, w: 8.4, h: 0.5, fontSize: 12, basePx: CANVAS_BASELINE_PX.risks['items.d'], color: tc.muted, fontFace: 'Inter', wrap: true });
  });
}

// Native, data-driven roadmap timeline (mirrors the canvas RoadmapGraphic via
// the shared roadmapModel): a month axis, optional TODAY marker, one row per
// lane with status-coloured bars, and a status legend.
function addRoadmapSlide(pptx, sld, slide, tc) {
  fmtText(sld, slide, 'title', slide.title || 'Roadmap', {
    x: 0.5, y: 0.3, w: 9, h: 0.5, fontSize: 22, basePx: CANVAS_BASELINE_PX.roadmap.title, scale: tc.headingScale, bold: true, color: tc.ink, fontFace: 'Inter',
  });

  const { months, lanes, todayIndex } = roadmapModel(slide);
  const left = 0.5, labelW = 1.3, axisX = left + labelW;
  const axisW = 9.5 - axisX;
  const monthW = axisW / months.length;
  const top = 1.2, bottom = 4.6;
  const laneH = lanes.length ? (bottom - top) / lanes.length : 0;

  // Month axis: label + faint gridline per month.
  months.forEach((m, i) => {
    const x = axisX + i * monthW;
    sld.addText(String(m), { x, y: top - 0.34, w: monthW + 0.3, h: 0.3, fontSize: 8, color: tc.muted, fontFace: 'Courier New' });
    sld.addShape(pptx.ShapeType.line, { x, y: top, w: 0, h: bottom - top, line: { color: tc.rule, width: 0.5 } });
  });

  // TODAY marker (dashed) when the model supplies one.
  if (todayIndex != null) {
    const x = axisX + todayIndex * monthW;
    sld.addShape(pptx.ShapeType.line, { x, y: top, w: 0, h: bottom - top, line: { color: 'E0533A', width: 1, dashType: 'dash' } });
    sld.addText('TODAY', { x: x + 0.03, y: top - 0.04, w: 1, h: 0.24, fontSize: 8, bold: true, color: 'E0533A', fontFace: 'Courier New' });
  }

  // Lanes: name + status-coloured bars.
  const barH = Math.min(0.34, laneH * 0.5);
  lanes.forEach((lane, li) => {
    const y = top + li * laneH;
    sld.addText(lane.name, { x: left, y: y + laneH / 2 - 0.15, w: labelW - 0.1, h: 0.3, fontSize: 11, bold: true, color: tc.ink, fontFace: 'Inter' });
    lane.items.forEach((it) => {
      const bx = axisX + it.t * monthW;
      const bw = Math.max(0.12, it.d * monthW - 0.05);
      sld.addShape(pptx.ShapeType.roundRect, {
        x: bx, y: y + laneH / 2 - barH / 2, w: bw, h: barH, rectRadius: 0.04,
        fill: { color: ROADMAP_HEX[it.state] }, line: { type: 'none' },
      });
      if (it.lbl) {
        // Keep the label box inside the bar so short bars don't spill their text
        // onto the dark slide background (where 'planned' dark text would vanish).
        sld.addText(it.lbl, {
          x: bx + 0.06, y: y + laneH / 2 - barH / 2, w: Math.max(0.05, bw - 0.12), h: barH,
          fontSize: 8, color: it.state === 'planned' ? '333333' : 'FFFFFF', fontFace: 'Inter', valign: 'middle',
        });
      }
    });
  });

  // Status legend along the bottom.
  const legendY = bottom + 0.2;
  ROADMAP_STATES.forEach((st, i) => {
    const lx = axisX + i * 1.6;
    sld.addShape(pptx.ShapeType.rect, { x: lx, y: legendY + 0.02, w: 0.16, h: 0.16, fill: { color: ROADMAP_HEX[st] }, line: { type: 'none' } });
    sld.addText(ROADMAP_LABELS[st], { x: lx + 0.22, y: legendY - 0.02, w: 1.3, h: 0.25, fontSize: 9, color: tc.muted, fontFace: 'Inter' });
  });
}

function addThanksSlide(pptx, sld, slide, tc) {
  fmtText(sld, slide, 'title', slide.title || 'Thank you', {
    x: 0.5, y: 2.2, w: 9, h: 1.2, fontSize: 52, basePx: CANVAS_BASELINE_PX.thanks.title, scale: tc.headingScale, bold: true, color: tc.ink, align: 'center', fontFace: 'Inter',
  });
  if (slide.subtitle) {
    fmtText(sld, slide, 'subtitle', slide.subtitle, {
      x: 0.5, y: 3.6, w: 9, h: 0.5, fontSize: 15, basePx: CANVAS_BASELINE_PX.thanks.subtitle, color: tc.muted, align: 'center', fontFace: 'Inter',
    });
  }
}

function addGenericSlide(pptx, sld, slide, tc) {
  fmtText(sld, slide, 'title', slide.title || slide.layout || '', {
    x: 0.5, y: 0.4, w: 9, h: 0.7, fontSize: 24, bold: true, color: tc.ink, fontFace: 'Inter',
  });
  if (slide.body || slide.subtitle) {
    fmtText(sld, slide, slide.body ? 'body' : 'subtitle', slide.body || slide.subtitle, {
      x: 0.5, y: 1.3, w: 9, h: 4, fontSize: 14, color: tc.body, fontFace: 'Inter', wrap: true, valign: 'top',
    });
  }
}

const BUILDERS = new Map([
  ['cover', addCoverSlide], ['agenda', addAgendaSlide], ['divider', addDividerSlide],
  ['kpi', addKpiSlide], ['text', addTextSlide], ['list', addListSlide],
  ['table', addTableSlide], ['split', addSplitSlide], ['risks', addRisksSlide],
  ['roadmap', addRoadmapSlide], ['thanks', addThanksSlide], ['chart', addChartSlide],
]);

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
 * when the host needs raster EXIF normalization.
 * @param {Object} deck — SAMPLE_DECK-shaped object
 */
export async function writePptx(deck, { includeNotes = true, range = null, xml, prepareImages, signal } = {}) {
  throwIfAborted(signal);
  const pptx = new pptxgen();
  pptx.layout = 'LAYOUT_16x9';
  pptx.title = deck.title || 'Stagecraft Presentation';
  pptx.subject = deck.subtitle || '';
  pptx.author = deck.author || 'Stagecraft';

  // The deck accent + heading scale, shared by every slide's render context.
  const deckTc = { accent: THEME_ACCENT[deck.theme] || THEME_ACCENT.indigo, headingScale: resolveHeadingScale(deck) };

  // Flatten slides in section order (the same order the canvas/sorter render +
  // the export-modal range is measured against — single-sourced via flattenDeck).
  const flat = flattenDeck(deck);
  // An optional 1-indexed inclusive slide range selects a contiguous subset. Clamp
  // both bounds into [1, len] and normalise (swap if inverted) so ANY caller — not
  // just the modal, which already clamps — gets a sane slice rather than a silently
  // empty/truncated deck; an absent range exports the full flattened order.
  let slides = flat;
  if (range) {
    const len = flat.length;
    const clampIdx = (n, dflt) => Math.max(1, Math.min(len, Number.isFinite(n) ? n : dflt));
    const a = clampIdx(range.from, 1), b = clampIdx(range.to, len);
    slides = flat.slice(Math.min(a, b) - 1, Math.max(a, b));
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
  for (const slide of slides) {
    // A per-slide render context: the deck accent + heading scale and the colour
    // scheme the canvas renders this slide in. The slide is created here, filed
    // in its PowerPoint section, so builders only draw (blank has no template).
    const tc = { ...deckTc, ...schemeFor(slide, deckTc.accent) };
    const sld = pptx.addSlide({ sectionTitle: sectionTitles.get(slide.sectionId) });
    sld.background = { color: tc.bg };
    if (slide.layout !== 'blank') (BUILDERS.get(slide.layout) || addGenericSlide)(pptx, sld, slide, tc);
    // Overlay the free-form elements layer (any layout may carry it).
    const objectNames = slideObjectNames(slide);
    addElements(pptx, sld, slide, objectNames);
    plans.push(planFor(slide, objectNames));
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
