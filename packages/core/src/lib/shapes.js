// Canonical free-form shape vocabulary — the SINGLE source both surfaces read,
// so a shape can't drift between the canvas and the export:
//   - the canvas renderer (`ElementView`) uses `clip` (CSS clip-path), `round`
//     (full ellipse), or `radius` (CSS border-radius px);
//   - the PPTX export (`addElements`) uses `pptx` (a pptxgenjs ShapeType key).
// Add a shape here once and both pick it up. `line` is the thin-rule special
// case (a sharp-cornered rect whose height is an adjustable stroke thickness —
// floored at MIN_LINE_THICKNESS in lib/elements.js); text & image aren't shapes.

// Frozen (incl. each nested def) — a shared global registry, matching the
// codebase's exported-constant convention (riskSpec/chartSpec/DECK_CHROME_FIELDS).
export const SHAPES = Object.freeze({
  shape: { pptx: 'roundRect', radius: 8 },
  // A sharp-cornered rectangle — PowerPoint's plain `rect` (imported shapes, table cells).
  rect: { pptx: 'rect', radius: 0 },
  rounded: { pptx: 'roundRect', radius: 28 },
  circle: { pptx: 'ellipse', round: true },
  triangle: { pptx: 'triangle', clip: 'polygon(50% 0, 100% 100%, 0 100%)' },
  diamond: { pptx: 'diamond', clip: 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)' },
  pentagon: { pptx: 'pentagon', clip: 'polygon(50% 0, 100% 38%, 82% 100%, 18% 100%, 0 38%)' },
  hexagon: { pptx: 'hexagon', clip: 'polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%)' },
  star: { pptx: 'star5', clip: 'polygon(50% 0,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%)' },
  arrow: { pptx: 'rightArrow', clip: 'polygon(0 30%,60% 30%,60% 0,100% 50%,60% 100%,60% 70%,0 70%)' },
  line: { pptx: 'rect', line: true },
});
Object.values(SHAPES).forEach(Object.freeze);

// Model-level aliases (same visual, alternate type token): the shape menu emits
// `shape` for a (rounded) rectangle; the canonical ellipse token also resolves.
const ALIASES = Object.freeze({ ellipse: 'circle' });

// Own-property check (not `Object.hasOwn`, which is absent on Vite's default
// targets like Safari 14 / Chrome 87) so a prototype-chain key (e.g. a
// deck-supplied type:'constructor' from PUT/MCP) resolves to null.
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// Resolve an element type to its shape definition (null for non-shapes/unknown).
export function shapeDef(type) {
  if (own(SHAPES, type)) return SHAPES[type];
  if (own(ALIASES, type)) return SHAPES[ALIASES[type]];
  return null;
}

// Does this shape take a stroke (outline)? Box shapes (rect / rounded / ellipse)
// stroke via a CSS `border` that follows their `border-radius` edge; clip-path
// polygons (triangle/star/…) stroke via an SVG `<polygon>` outline overlay (a CSS
// border would be clipped away). Either way `addShape`'s `line` matches on export.
// A `line` is itself a stroke (excluded); non-shapes (text/image) take none.
export function isStrokeableShape(type) {
  const def = shapeDef(type);
  return !!def && !def.line;
}

// Parse a CSS `clip-path: polygon(x% y%, …)` string into 0..1 point pairs for an
// SVG `<polygon points>` outline (the stroke overlay on a clip-path shape). The
// percentages map straight onto a 0..1 viewBox; a bare `0` is 0%.
export function clipPoints(clip) {
  const inner = clip.slice(clip.indexOf('(') + 1, clip.lastIndexOf(')'));
  return inner.split(',').map((pair) => pair.trim().split(/\s+/).map((n) => parseFloat(n) / 100));
}

// Does this element take a fill background — any shape (box, clip polygon, or
// line), but not text (its `fill` is the text ink) or image. Broader than
// `isStrokeableShape`: a clip polygon and a line can't take a border but their
// background can be a solid or a gradient. The single predicate the Properties
// panel gates the gradient control on (the renderer/export apply it inside the
// shape branch, where shape-ness is already established).
export function isFillableShape(type) {
  return !!shapeDef(type);
}

// Does this element have a VISIBLE outline to draw — a strokeable shape (box
// border or clip-polygon SVG overlay) with a colour and a positive width? The
// single predicate the canvas and the export line both gate on (canvas == export).
export function hasVisibleStroke(el) {
  return !!el && isStrokeableShape(el.type) && !!el.stroke && el.strokeWidth > 0;
}
