// The scene builder (Phase K, docs/CANVAS-EDITOR.md §6): a slide → plain,
// serialisable draw nodes in slide px. Pure: no canvas, no React, no officeview,
// so it is unit-tested in jsdom and shared by every surface (the painter, later
// the Konva stage and the PPTX export, decision 8).
//
// Each node resolves the element exactly as the canvas renders and the export
// writes it today — the same defaults, validity checks and fallbacks, read from
// the same helpers — so switching a surface to the canvas changes no deck.
// Where the DOM renderer only approximated PowerPoint, the node follows
// PowerPoint (the export): preset geometry for the clip-path shapes, and
// outlines centred on the edge.
//
// K1 covers the `elements` overlay, which is the whole of a `blank` slide.
// K3 compiles template layouts' own content to elements (core lib/slideLayouts.js);
// a layout not compiled yet is flagged `template: true`.
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import { COMPILED_LAYOUTS, compileLayout, layoutBackground } from '@stagecraft/core/lib/slideLayouts.js';
import { completeElement } from '@stagecraft/core/lib/normalizeDeck.js';
import { shapeDef, hasVisibleStroke } from '@stagecraft/core/lib/shapes.js';
import { alphaOf, isHexColor, toHex } from '@stagecraft/core/lib/color.js';
import { tableDisplay, tableMetrics } from '@stagecraft/core/lib/tableData.js';
import { formattedCell } from '@stagecraft/core/lib/tableText.js';
import { textParagraphs } from '@stagecraft/core/lib/richText.js';
import {
  INK, SHADOW_OPACITY, isRenderableShadow, isRenderableGradient, isFinitePoint,
  lineSpacingOf, valignOf, fitOf, opacityOf, orientation, STROKE_DASHES,
} from '@stagecraft/core/lib/elements.js';

const ALIGNS = ['left', 'center', 'right'];
const finite = (...vs) => vs.every(Number.isFinite);
const dashOf = (d) => (STROKE_DASHES.includes(d) ? d : 'solid');

const shadowOf = (el) => (isRenderableShadow(el.shadow)
  ? { color: el.shadow.color, alpha: SHADOW_OPACITY, blur: el.shadow.blur, x: el.shadow.x, y: el.shadow.y }
  : null);

// A colour as the export resolves it (pptxHex(value || ink)): none → ink, a
// CSS colour → its hex, anything else → toHex's indigo fallback.
const colorOf = (v) => (v ? toHex(v) : INK);

// A shape's fill: a valid gradient, else its fill colour (with its `alpha`, where it is not solid), or null for a clear one.
function fillOf(el) {
  if (isRenderableGradient(el.gradient)) return { kind: 'gradient', from: el.gradient.from, to: el.gradient.to, angle: el.gradient.angle };
  const alpha = alphaOf(el.fill);
  return alpha === 0 ? null : { kind: 'solid', color: colorOf(el.fill), ...(alpha < 1 && { alpha }) };
}

function shapeNode(el, def) {
  if (def.line) return { kind: 'shape', preset: 'rect', adjust: {}, fill: fillOf(el), line: null };
  // A box with a corner radius (the registry's `radius`, px) is drawn as roundRect at that radius.
  const { radius, pptx: preset } = def;
  // roundRect's `adj` is the corner radius as a fraction (×100000) of the shorter side, at most half.
  const adjust = radius ? { adj: Math.min(50000, (radius / Math.min(el.w, el.h)) * 100000) } : {};
  const line = hasVisibleStroke(el) && alphaOf(el.stroke) > 0 ? { color: toHex(el.stroke), width: el.strokeWidth, dash: dashOf(el.strokeDash) } : null;
  return { kind: 'shape', preset, adjust, fill: fillOf(el), line };
}

function pathNode(el) {
  const points = (Array.isArray(el.points) ? el.points : []).filter(isFinitePoint).map(([x, y]) => [x, y]);
  if (points.length < 2 || alphaOf(el.stroke) === 0) return null; // nothing to stroke (the export skips it too)
  return {
    kind: 'path', points,
    color: colorOf(el.stroke),
    width: Number.isFinite(el.strokeWidth) ? el.strokeWidth : 2,
    dash: dashOf(el.strokeDash),
  };
}

const imageNode = (el) => ({ kind: 'image', src: typeof el.src === 'string' && el.src ? el.src : null, fit: fitOf(el) });

const typeOf = (el) => ({
  color: colorOf(el.color),
  fontSize: Number.isFinite(el.fontSize) && el.fontSize > 0 ? el.fontSize : 48,
  bold: !!el.bold,
  italic: !!el.italic,
  underline: !!el.underline,
  fontFamily: typeof el.fontFamily === 'string' && el.fontFamily.trim() ? el.fontFamily.trim() : null,
  letterSpacing: Number.isFinite(el.letterSpacing) ? el.letterSpacing : 0,
});
const linesOf = (el) => ({ align: ALIGNS.includes(el.align) ? el.align : 'left', lineSpacing: lineSpacingOf(el) });

// `paragraphs` is what is painted (core lib/richText.js); the node's own type is the box's.
const textNode = (el) => ({
  kind: 'text',
  content: typeof el.content === 'string' ? el.content : '',
  ...typeOf(el), ...linesOf(el),
  valign: valignOf(el),
  ...(el.nowrap && { wrap: false }),
  paragraphs: textParagraphs(el).map((p) => ({
    ...p, ...linesOf(p),
    runs: p.runs.map((r) => ({ text: r.text, ...typeOf(r), strike: !!r.strike, highlight: r.highlight ? toHex(r.highlight) : null, raise: r.raise })),
  })),
});

// A table's lines of text (header first) and the size of its tracks and text; no lines when its stored data is
// malformed, which the painter shows as a placeholder. `texts` are the cells that are formatted, each a text node in the
// table's own px, on one line.
// A table is never turned, flipped, faded or shadowed (the exported PowerPoint table has none of those), so
// its node overrides whatever a stored one carries.
const UPRIGHT = { rot: 0, sx: 1, sy: 1, opacity: 1, shadow: null };
function tableNode(el) {
  const { box, lines } = tableDisplay(el);
  const placed = { ...el, x: 0, y: 0 };
  const texts = !lines || !el.fmt ? [] : lines.flatMap((line, row) => line.flatMap((_, column) => {
    const cell = formattedCell(placed, row, column);
    return cell ? { row, column, node: elementNode(cell) } : [];
  }));
  return { ...box, ...UPRIGHT, kind: 'table', lines, ...(lines && tableMetrics(el)), ...(texts.length && { texts }) };
}

function contentOf(el) {
  if (el.type === 'text') return textNode(el);
  if (el.type === 'table') return tableNode(el);
  if (el.type === 'image') return imageNode(el);
  if (el.type === 'path') return pathNode(el);
  // An unknown type draws as a plain rect, as the export writes it (ST.rect).
  return shapeNode(el, shapeDef(el.type) ?? { pptx: 'rect' });
}

/** One element's draw node, or null when there is nothing to draw (junk, or a box that isn't finite). */
export function elementNode(stored) {
  if (!stored || typeof stored !== 'object') return null;
  const el = completeElement(stored);
  // A table always has a node: with a box that cannot be drawn it is a placeholder in a usable one (tableDisplay).
  if (el.type !== 'table' && !finite(el.x, el.y, el.w, el.h)) return null;
  const content = contentOf(el);
  if (!content) return null;
  return {
    id: el.id, x: el.x, y: el.y, w: el.w, h: el.h,
    ...orientation(el), opacity: opacityOf(el), shadow: shadowOf(el),
    ...content,
  };
}

// A compiled layout's own content: its elements, and the chart or roadmap it draws as a graphic (core
// lib/chartGraphic.js), which no deck element can be, so it is never read off the slide's own elements.
const layoutNode = (el) => (el.type === 'graphic'
  ? { id: el.id, x: el.x, y: el.y, w: el.w, h: el.h, ...UPRIGHT, kind: 'graphic', graphic: el.graphic }
  : elementNode(el));

/** Whether a scene draws all of a slide: its layout is Blank or compiled. A layout it does not know is left to HTML. */
export const canvasDraws = (slide) => slide?.layout === 'blank' || COMPILED_LAYOUTS.has(slide?.layout);

/**
 * A slide's scene at `dims` (the deck's slideDims): its size, background, and
 * draw nodes in z-order. A layout core lib/slideLayouts.js compiles draws its own
 * content (as elements, under the slide's own) on its layout background, given
 * `layout`: the slide's context ({ deck, sectionName, num, total }) and the
 * text `metrics` its blocks are stacked with. `template` marks a layout whose
 * content is not drawn (not compiled yet, or no metrics): white plus elements. `fields` are the layout's (compileLayout),
 * and `layout.typing` is the key of one being typed in.
 */
export function buildScene(slide, { w, h } = slideDims(), { metrics, ...context } = {}) {
  const blank = slide?.layout === 'blank';
  const compiled = !!metrics && COMPILED_LAYOUTS.has(slide?.layout);
  const elements = Array.isArray(slide?.elements) ? slide.elements : [];
  const { elements: content, fields } = compiled ? compileLayout(slide, { ...context, height: h }, metrics) : { elements: [], fields: [] };
  return {
    w, h,
    background: blank && isHexColor(slide.bgColor) ? slide.bgColor : compiled ? layoutBackground(slide) : '#ffffff',
    template: !blank && !compiled,
    fields,
    nodes: [...content.map(layoutNode), ...elements.map(elementNode)].filter(Boolean),
  };
}
