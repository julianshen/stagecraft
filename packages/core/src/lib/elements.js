// Pure geometry for free-form canvas elements (the overlay layer on a slide).
// All coordinates are in the slide's 1920×1080 authoring space.
import { shapeDef } from './shapes.js';
import { toHex, isHexColor } from './color.js';
import {
  TABLE_DEFAULT_ROW_H, TABLE_DEFAULT_W, createTableData, isTableData, tableMinSize, tableRowCount,
} from './tableData.js';

export const SLIDE_W = 1920;
export const SLIDE_H = 1080;
export const GRID = 8;       // snapping grid
export const MIN_SIZE = 16;  // minimum element width/height
// A line's thickness is a real, adjustable dimension (its model height == the
// visual == the export). It may go thinner than MIN_SIZE — down to a hairline —
// so its height floors here instead.
export const MIN_LINE_THICKNESS = 2;
// Minimum click/selection target. A thin rule (down to MIN_LINE_THICKNESS) would
// otherwise be a near-unclickable sliver; its hit box pads up to this. Equal to
// MIN_SIZE — the floor every non-line element already resizes to — so in practice
// only a line (whose thickness floors lower) is ever below it and gets padded.
export const HIT_MIN = MIN_SIZE;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const snap = (v, grid = GRID) => Math.round(v / grid) * grid;

// Drop shadow: a per-element `{ color, blur, x, y }` (absent = no shadow). The
// softness is a fixed opacity shared by the canvas filter (an 8-digit hex alpha)
// and the PPTX export (a 0–1 opacity), so the two surfaces match. DEFAULT_SHADOW
// seeds the Properties toggle.
export const SHADOW_OPACITY = 0.35;
export const DEFAULT_SHADOW = Object.freeze({ color: '#000000', blur: 16, x: 0, y: 8 });
export const dropShadowCss = (s, px = (v) => `${v}px`) => {
  const a = Math.round(SHADOW_OPACITY * 255).toString(16).padStart(2, '0');
  // toHex expands a shorthand (#abc → #aabbcc) so appending the 2-digit alpha
  // yields a valid 8-digit hex, not an invalid 5-digit one the browser ignores.
  return `drop-shadow(${px(s.x)} ${px(s.y)} ${px(s.blur)} ${toHex(s.color)}${a})`;
};
// Is this shadow safe for both render surfaces to draw? The server write paths
// (PUT /api/deck, MCP update_slide) bypass the deckUtils gate, so `shadow` can be
// any persisted JSON. The canvas relies on CSS dropping an invalid filter, but
// pptxgen turns NaN into a corrupt deck — so the export must skip a malformed
// shadow, and the canvas gates on the same predicate for parity. Looser than the
// gate's `isShadow` on purpose: extra keys still render, so they stay renderable.
export const isRenderableShadow = (s) => !!s && isHexColor(s.color)
  && Number.isFinite(s.blur) && s.blur >= 0
  && Number.isFinite(s.x) && Number.isFinite(s.y);

// Gradient fill: a per-element `{ from, to, angle }` 2-stop linear gradient
// (absent = the solid `fill`). The canvas renders a real CSS gradient; the PPTX
// export approximates it with the midpoint blend (pptxgen has no shape gradient
// — a documented degradation). DEFAULT_GRADIENT seeds the Properties toggle.
export const DEFAULT_GRADIENT = Object.freeze({ from: '#4f46e5', to: '#06b6d4', angle: 135 });
// How the canvas orients an element: its rotation plus the mirror signs of its
// flips (flips apply in the element's own frame, before the rotation — the
// OOXML order). Text follows PowerPoint: a flipped text box's text stays
// readable, so flipH changes nothing and flipV turns it 180°.
export function orientation(el) {
  const text = el.type === 'text';
  return {
    rot: (Number(el.rot) || 0) + (text && el.flipV ? 180 : 0),
    sx: !text && el.flipH ? -1 : 1,
    sy: !text && el.flipV ? -1 : 1,
  };
}

// The CSS transform that draws it. CSS applies the right-most function first,
// so `rotate(r) scale(sx, sy)` mirrors and then turns.
export function elementTransform(el) {
  const { rot, sx, sy } = orientation(el);
  return [rot && `rotate(${rot}deg)`, (sx < 0 || sy < 0) && `scale(${sx}, ${sy})`].filter(Boolean).join(' ') || undefined;
}

// The direction its drop shadow points on the canvas, in degrees clockwise
// from +x (y-down), [0, 360): the filter shares the transformed node, so the
// local x/y offset turns and mirrors with the element.
export function shadowAngle(el) {
  const { rot, sx, sy } = orientation(el);
  const deg = Math.atan2(el.shadow.y * sy, el.shadow.x * sx) * 180 / Math.PI + rot;
  return ((deg % 360) + 360) % 360;
}

export const linearGradientCss = (g) => `linear-gradient(${g.angle}deg, ${g.from}, ${g.to})`;
/** A CSS `linear-gradient` angle (0° = up, clockwise) as DrawingML `a:lin ang` (0° = rightward, clockwise; 60000ths) — the export's gradient patch and the canvas painter share it. */
export const linAngle = (cssDeg) => Math.round(((((cssDeg - 90) % 360) + 360) % 360) * 60000);
// Is this gradient safe for both surfaces? Same gate-bypass reasoning as
// isRenderableShadow: a malformed gradient falls back to the solid fill on the
// canvas AND the export. Looser than the gate's isGradient (extra keys still
// render). The angle is any finite degrees (CSS wraps; the export ignores it).
export const isRenderableGradient = (g) => !!g && isHexColor(g.from) && isHexColor(g.to)
  && Number.isFinite(g.angle);

// A line's thickness (its height) floors at MIN_LINE_THICKNESS — deliberately
// lower than the caller's `min` (a rule may be a hairline). Non-lines use `min`.
const isLine = (el) => !!shapeDef(el.type)?.line;
// A table keeps a minimum track per column and per row; a stored table whose data is malformed has no tracks
// to count, so it falls back to the common minimum.
const tableMin = (el) => (el.type === 'table' && isTableData(el) ? tableMinSize(el) : null);
const widthMin = (el, min) => Math.max(min, tableMin(el)?.w ?? 0);
const heightMin = (el, min) => (isLine(el) ? MIN_LINE_THICKNESS : Math.max(min, tableMin(el)?.h ?? 0));

// Element centre (slide coords).
export const centerOf = (el) => [el.x + el.w / 2, el.y + el.h / 2];
// Rotate vector (x, y) by `rad` radians (standard 2D rotation matrix).
export const rotateVec = (x, y, rad) => {
  const cos = Math.cos(rad), sin = Math.sin(rad);
  return [x * cos - y * sin, x * sin + y * cos];
};

/** The upright box round a turned one, { l, t, r, b }. */
export function turnedBounds({ x, y, w, h, rot }) {
  const turn = ((rot || 0) * Math.PI) / 180, cos = Math.abs(Math.cos(turn)), sin = Math.abs(Math.sin(turn));
  const halfW = (w * cos + h * sin) / 2, halfH = (w * sin + h * cos) / 2, [cx, cy] = [x + w / 2, y + h / 2];
  return { l: cx - halfW, t: cy - halfH, r: cx + halfW, b: cy + halfH };
}

// The default ink: what a colour-less text element, line or pen stroke renders
// and exports with (the canvas's `var(--ink, …)` fallback), and the new-text and
// new-pen default — one value so canvas and export can't drift.
export const INK = '#15171C';
export const INK_CSS = `var(--ink, ${INK})`;

const DEFAULTS = {
  text: { w: 480, h: 120, content: 'Text', color: INK }, // text is coloured by its ink `color`
  rect: { w: 320, h: 200, fill: '#4f46e5' },
  ellipse: { w: 240, h: 240, fill: '#4f46e5' },
  circle: { w: 240, h: 240, fill: '#4f46e5' },
  image: { w: 480, h: 360 }, // a 4:3 box; carries `src` (a data URL), not a fill
  line: { w: 320, h: 8 }, // a thin rule by default; its height is an adjustable stroke thickness
  path: { w: 320, h: 200, stroke: INK, strokeWidth: 2 }, // a freehand pen stroke; carries `points` (0..1, relative to the box), stroked not filled
  table: { w: TABLE_DEFAULT_W }, // carries `columns` + `rows`; its height follows its row count
};

// Build a new element of `type`, centered by default, with snapped position.
// `opts.grid` overrides the snap grid (canvas draws pass 1 when the snap-to-grid
// setting is off, so the raw pointer point survives this factory re-snap);
// absent → the default 8px GRID, unchanged for every other caller. It rides in
// `opts` because the draw commit (CanvasSlide → Editor's addElement) forwards
// opts verbatim; it is read here, never stamped onto the element. Nor is
// `opts.bounds`, the slide's size (slideDims; 1920×1080 when absent).
export function createElement(type, opts = {}) {
  const bounds = opts.bounds ?? { w: SLIDE_W, h: SLIDE_H };
  const d = DEFAULTS[type] || DEFAULTS.rect;
  const table = type === 'table' ? createTableData(opts.rowCount, opts.columnCount) : null;
  // A table is always created whole: a box value that is not a finite number falls back to its default.
  const given = (value) => (table && !Number.isFinite(value) ? undefined : value);
  const w = given(opts.w) ?? d.w;
  const h = given(opts.h) ?? (table ? Math.min(bounds.h, TABLE_DEFAULT_ROW_H * tableRowCount(table)) : d.h);
  const el = {
    id: opts.id ?? `el-${type}`,
    type,
    x: snap(given(opts.x) ?? (bounds.w - w) / 2, opts.grid),
    y: snap(given(opts.y) ?? (bounds.h - h) / 2, opts.grid),
    w,
    h,
  };
  if (table) {
    Object.assign(el, table); // a table paints its own cells (TABLE_STYLE): no `fill`
  } else if (type === 'image') {
    el.src = opts.src ?? ''; // an image carries a `src` (data URL) instead of a colour fill
  } else if (type === 'path') {
    // A freehand stroke: 0..1 points relative to the box (see pathFromStroke),
    // stroked not filled — so no `fill`, mirroring image.
    el.points = opts.points ?? [];
    el.stroke = opts.stroke ?? d.stroke;       // DEFAULTS.path always carries stroke + strokeWidth
    el.strokeWidth = opts.strokeWidth ?? d.strokeWidth;
  } else if (type === 'text') {
    el.content = opts.content ?? d.content;
    el.color = opts.color ?? d.color; // ink, not `fill` (reserved for a text-box fill)
  } else {
    el.fill = opts.fill ?? d.fill ?? '#4f46e5'; // canonical hex so the inspector swatch matches the render
  }
  // Keep a new element on-slide and at/above its per-type minimum, like every
  // other element op (moveElement/resizeElement) — so a draw or click near the
  // edge can't create clipped or degenerate geometry.
  return clampElement(el, { bounds });
}

// Snap a freshly DRAWN element box (raw pointer-sweep coords) to the grid and
// floor each dimension to its minimum, so a canvas draw aligns like the move/
// resize gestures and can't produce a degenerate (zero/sub-min) shape. A line's
// height is a thickness, so it floors at MIN_LINE_THICKNESS rather than MIN_SIZE.
// `grid` defaults to the 8px GRID; the canvas passes 1 when the snap-to-grid
// setting is off (plain integer rounding — the min floors still apply).
export function snapDrawnBox(type, { x, y, w, h }, { grid = GRID } = {}) {
  return {
    x: snap(x, grid),
    y: snap(y, grid),
    w: Math.max(snap(w, grid), MIN_SIZE),
    h: Math.max(snap(h, grid), heightMin({ type }, MIN_SIZE)),
  };
}

// A renderable path vertex: a finite [x, y] pair. Single-sourced so the canvas
// polyline and the custGeom export drop the same malformed points (a non-gated /
// manual write can carry junk) — they read p[0]/p[1], so extra entries are ignored.
export const isFinitePoint = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);

// Build a `path` element's geometry from a freehand stroke: the raw pointer
// points (absolute slide coords) → the stroke's bounding box + the points
// normalized to 0..1 within it. Storing points relative to the box lets the path
// ride every move/resize/rotate (which only touch x/y/w/h) untouched, while the
// renderer/export scale them back into the box. A zero-range axis (a perfectly
// straight stroke) floors to MIN_SIZE and collapses that axis to 0 (no NaN).
export function pathFromStroke(pts) {
  // Drop junk points up front (an exported helper shouldn't throw on a null entry
  // or emit Infinity geometry) and fall back when none remain.
  const valid = (Array.isArray(pts) ? pts : []).filter(isFinitePoint);
  if (valid.length === 0) return { x: 0, y: 0, w: MIN_SIZE, h: MIN_SIZE, points: [] };
  // Fold the bbox in one pass — never spread the points into Math.min/max, which
  // throws RangeError once a stroke runs to the thousands of points a pen emits.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [px, py] of valid) {
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  const rw = maxX - minX, rh = maxY - minY;
  const norm = (v, min, range) => (range > 0 ? (v - min) / range : 0);
  return {
    x: minX, y: minY,
    w: Math.max(rw, MIN_SIZE),
    h: Math.max(rh, MIN_SIZE),
    points: valid.map((p) => [norm(p[0], minX, rw), norm(p[1], minY, rh)]),
  };
}

// Stroke dash styles for shape outlines + pen paths. `solid` is the default (an
// absent field); only `dashed`/`dotted` are stored. Single-sourced so the gate,
// the canvas (CSS border-style is the value itself + the SVG dash array below),
// and the pptx export (line dashType) all agree on the same vocabulary.
export const STROKE_DASHES = Object.freeze(['solid', 'dashed', 'dotted']);

// A pen path's dash pattern in px (empty = solid): proportional to the stroke
// width so the pattern scales with it; the round caps turn the zero-length
// dotted dashes into round dots. The SVG polyline joins it into a
// stroke-dasharray; the canvas painter passes it to setLineDash.
export function dashArray(dash, strokeWidth) {
  const w = strokeWidth > 0 ? strokeWidth : 2;
  if (dash === 'dashed') return [w * 3, w * 2];
  if (dash === 'dotted') return [0, w * 2];
  return [];
}

// pptxgen line dashType (undefined = solid) — 'dash'/'sysDot' approximate the canvas.
export function dashType(dash) {
  if (dash === 'dashed') return 'dash';
  if (dash === 'dotted') return 'sysDot';
  return undefined;
}

// CSS border-style for a box-shape outline — clamped to a known keyword. An
// unknown value (a gate-bypassing write) would otherwise invalidate the whole
// `border` shorthand and drop the outline; this degrades to solid, matching the
// export's dashType fallback (canvas == export for a malformed dash).
export const borderStyle = (dash) => (dash === 'dashed' || dash === 'dotted' ? dash : 'solid');

// A text box's weight. `bold` chooses between the regular and the bold family, as in PowerPoint; `weight`
// (100–900, from an unlocked layout) refines that choice and is used only when it agrees with it, so the Bold
// toggle always shows its effect. Without it: 700 bold, 500 regular.
export const isTextWeight = (v) => Number.isInteger(v) && v >= 100 && v <= 900;
export function textWeightOf(el) {
  const w = isTextWeight(el.weight) ? el.weight : null;
  if (el.bold) return w != null && w >= 600 ? w : 700;
  return w != null && w < 600 ? w : 500;
}

/** A single-spaced line, in ems: what PowerPoint's 100 % line spacing is on the canvas, and the default. */
export const SINGLE_LINE = 1.2;
// A text element's line-spacing multiplier (default 1.2), clamped positive —
// single-sourced so the canvas `line-height` and the export `lineSpacingMultiple`
// agree, and a degenerate 0/negative value falls back rather than overlapping text.
export const lineSpacingOf = (el) => (Number.isFinite(el.lineSpacing) && el.lineSpacing > 0 ? el.lineSpacing : SINGLE_LINE);

// An element's opacity as 0–1 (its 0–100 `opacity`, clamped; absent or junk → opaque).
export const opacityOf = (el) => (Number.isFinite(el.opacity) ? clamp(el.opacity, 0, 100) / 100 : 1);

// What an image without a picture shows, so it stays visible and selectable.
export const IMAGE_PLACEHOLDER = Object.freeze({ fill: '#eceae4', ink: '#9a978f', label: 'No image', fontSize: 18 });

// A text element's vertical anchor (PowerPoint top/middle/bottom). Absent or
// malformed → middle, the canvas's original centring — single-sourced so the gate,
// the canvas flex alignment, the export valign and the Properties control agree.
export const TEXT_VALIGNS = Object.freeze(['top', 'middle', 'bottom']);
export const valignOf = (el) => (TEXT_VALIGNS.includes(el.valign) ? el.valign : 'middle');

// How an image fills its box (PowerPoint's Fill / Fit / Stretch): 'cover' crops
// to fill (the default), 'contain' letterboxes the whole image, 'stretch'
// distorts to fit exactly — a:stretch, set on imported pictures.
export const IMAGE_FITS = Object.freeze(['cover', 'contain', 'stretch']);
// An image's effective fit (absent/unknown → cover) — the model value every
// surface maps from: the inspector shows it, the canvas maps it to CSS.
export const fitOf = (el) => (IMAGE_FITS.includes(el.fit) ? el.fit : 'cover');
export const objectFitOf = (el) => ({ cover: 'cover', contain: 'contain', stretch: 'fill' })[fitOf(el)];

// A text element's CSS font-family stack. Imported PowerPoint text names Office
// fonts the browser often lacks, so the authored family is followed by its
// metric-compatible open substitute (same widths → same line breaks) and the
// right generic family — never the browser's default serif for a sans font.
// `sans` is the sans fallback: the app's CSS variable by default; the canvas,
// which can't read CSS variables, passes the literal stack (FONT_SANS).
// The export writes the bare family (PowerPoint resolves it natively).
const FONT_SUBSTITUTE = {
  calibri: 'Carlito', cambria: 'Caladea', arial: 'Arimo', helvetica: 'Arimo',
  'times new roman': 'Tinos', 'courier new': 'Cousine',
};
const SERIF_FONTS = new Set(['cambria', 'georgia', 'times new roman', 'times', 'garamond', 'palatino linotype', 'book antiqua', 'constantia']);
const MONO_FONTS = new Set(['consolas', 'courier new', 'courier', 'lucida console', 'menlo', 'monaco', 'jetbrains mono']);
// The app's font stacks as literals, for surfaces that can't read CSS
// variables (the canvas). They mirror --f-sans / --f-mono in main.css.
export const FONT_SANS = '"Inter", -apple-system, BlinkMacSystemFont, sans-serif';
export const FONT_MONO = '"JetBrains Mono", ui-monospace, Menlo, monospace';
export function fontStack(family, sans = 'var(--f-sans), sans-serif') {
  const name = typeof family === 'string' ? family.replace(/["\\]/g, '').trim() : '';
  if (!name) return undefined;
  const key = name.toLowerCase();
  const generic = SERIF_FONTS.has(key) ? 'serif' : MONO_FONTS.has(key) ? 'monospace' : sans;
  const sub = FONT_SUBSTITUTE[key];
  return [`"${name}"`, ...(sub ? [`"${sub}"`] : []), generic].join(', ');
}

// A text element's type, as the slide renderer shows it and the field typing in it repeats (fontSize in slide px).
export const textTypeStyle = (el) => ({
  fontSize: el.fontSize ?? 48,
  fontWeight: textWeightOf(el),
  ...(Number.isFinite(el.letterSpacing) && { letterSpacing: el.letterSpacing }),
  fontStyle: el.italic ? 'italic' : 'normal',
  textDecoration: el.underline ? 'underline' : 'none',
  textAlign: el.align || 'left',
  fontFamily: fontStack(el.fontFamily),
  color: el.color || INK_CSS,
  lineHeight: lineSpacingOf(el),
});

// Move an element by (dx, dy), snapped to the grid and clamped to the slide.
export function moveElement(el, dx, dy, { grid = GRID, bounds = { w: SLIDE_W, h: SLIDE_H } } = {}) {
  return {
    ...el,
    x: clamp(snap(el.x + dx, grid), 0, bounds.w - el.w),
    y: clamp(snap(el.y + dy, grid), 0, bounds.h - el.h),
  };
}

// Bounding box of a set of elements (also drives the group transform frame).
export function selectionBounds(els) {
  const x1 = Math.min(...els.map((e) => e.x));
  const y1 = Math.min(...els.map((e) => e.y));
  const x2 = Math.max(...els.map((e) => e.x + e.w));
  const y2 = Math.max(...els.map((e) => e.y + e.h));
  return { x1, y1, x2, y2, cx: (x1 + x2) / 2, cy: (y1 + y2) / 2 };
}

// Align 2+ elements to their shared bounding box along `edge`
// ('left'|'right'|'hcenter'|'top'|'bottom'|'vmiddle'). The cross axis is left
// untouched. Returns the input unchanged for fewer than two elements.
export function alignElements(els, edge) {
  if (!els || els.length < 2) return els;
  const b = selectionBounds(els);
  // Exact alignment (no grid snapping — alignment must be pixel-precise).
  return els.map((e) => {
    switch (edge) {
      case 'left': return { ...e, x: b.x1 };
      case 'right': return { ...e, x: b.x2 - e.w };
      case 'hcenter': return { ...e, x: Math.round(b.cx - e.w / 2) };
      case 'top': return { ...e, y: b.y1 };
      case 'bottom': return { ...e, y: b.y2 - e.h };
      case 'vmiddle': return { ...e, y: Math.round(b.cy - e.h / 2) };
      default: return e;
    }
  });
}

// Distribute 3+ elements along `axis` ('h'|'v') so the gaps between adjacent
// elements are equal, holding the two outermost edges fixed. The cross axis is
// left untouched. Returns the input unchanged for fewer than three elements.
export function distributeElements(els, axis) {
  if (!els || els.length < 3) return els;
  const pos = axis === 'v' ? 'y' : 'x';
  const size = axis === 'v' ? 'h' : 'w';
  const sorted = [...els].sort((a, b) => a[pos] - b[pos]);
  const n = sorted.length;
  // Outer edges of the bounding box. The far edge is the max over ALL elements
  // — the element with the largest start may not be the one reaching furthest.
  const near = Math.min(...sorted.map((e) => e[pos]));
  const far = Math.max(...sorted.map((e) => e[pos] + e[size]));
  const sumSize = sorted.reduce((acc, e) => acc + e[size], 0);
  const gap = (far - near - sumSize) / (n - 1);
  const at = new Map();
  let cursor = near;
  sorted.forEach((e, i) => {
    // Pin both outer edges of the box exactly; reposition the interior elements
    // (rounded) so the gaps between adjacent elements are equal.
    if (i === 0) at.set(e.id, near);
    else if (i === n - 1) at.set(e.id, far - e[size]);
    else at.set(e.id, Math.round(cursor));
    cursor += e[size] + gap;
  });
  return els.map((e) => ({ ...e, [pos]: at.get(e.id) }));
}

// Tidy a multi-selection into a compact grid centred on its current centroid:
// reading order (top→bottom, left→right) flows into a near-square grid
// (ceil(sqrt(n)) columns) of uniform cells sized to the largest element, with a
// GRID*2 gap, each element centred in its cell. Unlike align (collapses one
// edge) or distribute (one axis), it lays out BOTH axes at once. The block
// origin is clamped to the slide's top-left (a selection too large to fit still
// overflows the right/bottom — there's no tidy grid for that). Returns the input
// unchanged for fewer than two elements; only x/y change.
export function autoArrangeElements(els, { gap = GRID * 2, bounds = { w: SLIDE_W, h: SLIDE_H } } = {}) {
  if (!els || els.length < 2) return els;
  const n = els.length;
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const cellW = Math.max(...els.map((e) => e.w));
  const cellH = Math.max(...els.map((e) => e.h));
  const blockW = cols * cellW + (cols - 1) * gap;
  const blockH = rows * cellH + (rows - 1) * gap;
  const b = selectionBounds(els);
  // Centre the block on the selection's centroid, then clamp the origin so the
  // grid never starts off the slide's left/top edge.
  const x0 = clamp(Math.round(b.cx - blockW / 2), 0, Math.max(0, bounds.w - blockW));
  const y0 = clamp(Math.round(b.cy - blockH / 2), 0, Math.max(0, bounds.h - blockH));
  // Sort a copy into reading order so the input array order can't sway the layout.
  const sorted = [...els].sort((p, q) => (p.y - q.y) || (p.x - q.x));
  const at = new Map();
  sorted.forEach((e, i) => {
    const cellX = x0 + (i % cols) * (cellW + gap);
    const cellY = y0 + Math.floor(i / cols) * (cellH + gap);
    at.set(e.id, {
      x: Math.round(cellX + (cellW - e.w) / 2),
      y: Math.round(cellY + (cellH - e.h) / 2),
    });
  });
  return els.map((e) => ({ ...e, ...at.get(e.id) }));
}

// Ids of elements that overlap the marquee rectangle defined by two corners
// (any drag direction). Strict overlap — edge-only contact does not select.
export function elementsInMarquee(els, x1, y1, x2, y2) {
  const left = Math.min(x1, x2);
  const right = Math.max(x1, x2);
  const top = Math.min(y1, y2);
  const bottom = Math.max(y1, y2);
  return (els || [])
    .filter((e) => e.x < right && e.x + e.w > left && e.y < bottom && e.y + e.h > top)
    .map((e) => e.id);
}

// An element's box and turn, and nothing else of it: what a move, a resize or a rotation changes. A gesture
// holds the element as it was when the press began, so it sends this, never the element's content.
const GEOMETRY_KEYS = Object.freeze(['x', 'y', 'w', 'h', 'rot']);
export const geometryOf = (el) => Object.fromEntries(GEOMETRY_KEYS.filter((key) => el[key] !== undefined).map((key) => [key, el[key]]));

// What an element type can carry beyond its box. A table can be neither turned nor given opacity or a shadow:
// the exported PowerPoint table has none of them. The canvas handles, the Properties panel and the rotate
// helpers below all ask here.
export const canRotate = (el) => el?.type !== 'table';
export const canRotateTogether = (elements) => elements.every(canRotate);
export const takesEffects = (el) => el?.type !== 'table';

// Rotation (whole degrees, normalized to [0,360)) of element `el` so its top
// points toward the pointer (px, py) in slide coords. The +90 puts 0° at
// "pointer straight up" (the rotate handle sits above the element).
export function rotateElement(el, px, py) {
  if (!canRotate(el)) return el;
  const [cx, cy] = centerOf(el);
  const deg = Math.round(Math.atan2(py - cy, px - cx) * 180 / Math.PI + 90);
  return { ...el, rot: ((deg % 360) + 360) % 360 };
}

// Clone standalone element data (e.g. clipboard contents) into fresh elements:
// each `sources[i]` gets `newIds[i]` and the SAME (dx, dy) offset, so a copied
// group keeps its relative layout. Pure; sources are shallow-copied (canvas
// elements are flat — no nested mutable fields).
export function cloneElements(sources, newIds, { dx = GRID * 2, dy = GRID * 2 } = {}) {
  const src = (sources || []).filter(Boolean);
  // Re-key each source group to a fresh id (derived from the clone's own new
  // element id → caller-deterministic, StrictMode-safe) so a duplicated/pasted
  // group is its OWN group, not fused with the original it was copied from.
  const groupMap = new Map();
  src.forEach((s, i) => { if (s.groupId && !groupMap.has(s.groupId)) groupMap.set(s.groupId, `grp-${newIds[i]}`); });
  return src.map((s, i) => {
    const clone = { ...s, id: newIds[i], x: s.x + dx, y: s.y + dy };
    if (s.groupId) clone.groupId = groupMap.get(s.groupId);
    return clone;
  });
}

// Duplicate the elements whose ids are in `ids`: append an offset clone of each
// (in array order) carrying the matching `newIds` entry, so the copies land on
// top. Returns the SAME array ref when nothing matches (no-op). Pure. The caller
// supplies `newIds` (generated outside any reducer, so a StrictMode double-run
// is deterministic).
export function duplicateElements(elements, ids, newIds, opts = {}) {
  const sel = new Set(ids);
  // Selected elements in array order, capped at the supplied id count.
  const matched = (elements || []).filter((el) => el && sel.has(el.id)).slice(0, newIds.length);
  if (!matched.length) return elements;
  return [...elements, ...cloneElements(matched, newIds, opts)];
}

// --- Grouping: a group is the set of elements sharing a non-null `groupId`. It
// is a canvas-editing relationship only — selecting/moving/duplicating a member
// acts on the whole group, but the export flattens it (each element keeps its
// absolute geometry), so there is no group geometry to track. The caller
// supplies a fresh `groupId` (generated outside any reducer, like `newIds`).

// Expand a selection to whole groups: any selected member pulls in its
// group-mates. Returns ids in element order (deduped), so the selection always
// holds complete groups and the existing multi-element ops act on them as a unit.
export function expandToGroups(elements, ids) {
  if (!ids || !ids.length) return []; // no selection → skip iterating elements
  const sel = new Set(ids);
  const groups = new Set();
  // A truthy groupId is a real group; '' / null / undefined = ungrouped (so a
  // stray empty-string id can't couple unrelated elements).
  for (const el of elements || []) if (el && sel.has(el.id) && el.groupId) groups.add(el.groupId);
  return (elements || [])
    .filter((el) => el && (sel.has(el.id) || (el.groupId && groups.has(el.groupId))))
    .map((el) => el.id);
}

// Stamp `groupId` onto every selected element (reassigning any prior group)
// and gather them at the topmost member's z-position, keeping their order —
// as PowerPoint's Group does, so the group is contiguous and exports as one
// (pptxPost.js). Unselected elements keep their reference (no needless churn).
export function groupElements(elements, ids, groupId) {
  const sel = new Set(ids || []);
  const isMember = (el) => el && sel.has(el.id);
  const list = elements || [];
  const members = list.filter(isMember).map((el) => ({ ...el, groupId }));
  const top = list.reduce((t, el, i) => (isMember(el) ? i : t), -1); // (not findLastIndex: Safari 14 / Chrome 87 targets)
  return list.flatMap((el, i) => (i === top ? members : isMember(el) ? [] : [el]));
}

// Remove the `groupId` key from selected grouped elements (the key, not a
// `undefined` value, so the gate stays clean). Ungrouped/unselected elements
// keep their reference.
export function ungroupElements(elements, ids) {
  const sel = new Set(ids || []);
  let changed = false;
  const out = (elements || []).map((el) => {
    if (!el || !sel.has(el.id) || !el.groupId) return el;
    changed = true;
    const { groupId, ...rest } = el;
    return rest;
  });
  // Same-reference on a no-op (like reorderElement) so ungrouping an already-
  // ungrouped selection doesn't trigger a redundant deck write / PUT.
  return changed ? out : (elements || []);
}

// --- Transform a multi-selection as a unit (a group, or any 2+ selection). The
// single-element handles still use resizeElement/rotateElement; these drive the
// group bounding-box handles. Both bake the result into each child's geometry,
// so the export (which reads absolute x/y/w/h) needs no group concept.

// Resize the selection's bounding box by dragging `handle` (dx/dy in slide
// space): every selected child scales proportionally, anchored to the edge
// OPPOSITE the handle. The scale is floored so the SMALLEST child stays >= min
// (matching the single-element resize) — which also keeps the bbox >= min and the
// scale positive, so the group can't collapse or invert. A zero-extent axis
// (bw/bh = 0, e.g. a degenerate gate-bypass element) can't scale and is skipped
// (no divide-by-zero). Rotated children scale their x/y/w/h (rot preserved) —
// exact for the common axis-aligned case. Fewer than two selected → unchanged.
export function resizeGroup(elements, ids, handle, dx, dy, { min = MIN_SIZE } = {}) {
  const sel = new Set(ids || []);
  const group = (elements || []).filter((e) => e && sel.has(e.id));
  if (group.length < 2) return elements;
  const edge = HANDLE_EDGES[handle] || {};
  const b = selectionBounds(group);
  const bw = b.x2 - b.x1, bh = b.y2 - b.y1;
  // Floor each axis at the largest min/size ratio among the children, so every
  // child stays >= its own min — heightMin keeps a thin line at MIN_LINE_THICKNESS
  // rather than forcing the group up to MIN_SIZE. Zero-size children are skipped.
  const floorX = group.reduce((m, e) => (e.w > 0 ? Math.max(m, widthMin(e, min) / e.w) : m), 0);
  const floorY = group.reduce((m, e) => (e.h > 0 ? Math.max(m, heightMin(e, min) / e.h) : m), 0);
  let sx = 1, sy = 1, ax = b.x1, ay = b.y1;
  if (bw > 0 && edge.r) { sx = Math.max(floorX, (bw + dx) / bw); }              // drag right → left edge anchored
  else if (bw > 0 && edge.l) { sx = Math.max(floorX, (bw - dx) / bw); ax = b.x2; } // drag left → right edge anchored
  if (bh > 0 && edge.b) { sy = Math.max(floorY, (bh + dy) / bh); }             // drag bottom → top edge anchored
  else if (bh > 0 && edge.t) { sy = Math.max(floorY, (bh - dy) / bh); ay = b.y2; } // drag top → bottom edge anchored
  return (elements || []).map((el) => {
    if (!el || !sel.has(el.id)) return el;
    // Round the scaled EDGES (not x and w independently) and derive w/h from
    // them, so adjacent children keep their shared edge aligned — no 1px
    // gaps/overlaps when a row/grid of elements is group-resized.
    const x = Math.round(ax + (el.x - ax) * sx);
    const y = Math.round(ay + (el.y - ay) * sy);
    return { ...el, x, y, w: Math.round(ax + (el.x + el.w - ax) * sx) - x, h: Math.round(ay + (el.y + el.h - ay) * sy) - y };
  });
}

// Rotate the selection by `angleDelta` degrees about `center` ([cx, cy], the
// bbox centre captured at drag start): each child orbits the centre and its own
// `rot` advances by the delta. Applied to the pre-drag elements each move, so
// the total delta doesn't compound. Fewer than two → still valid (rotates one).
export function rotateGroup(elements, ids, angleDelta, center) {
  const sel = new Set(ids || []);
  // A selection that holds an element that cannot turn does not turn: the rest would orbit away from it.
  if (!canRotateTogether((elements || []).filter((el) => el && sel.has(el.id)))) return elements;
  const [cx, cy] = center;
  const t = (angleDelta * Math.PI) / 180;
  return (elements || []).map((el) => {
    if (!el || !sel.has(el.id)) return el;
    const [ox, oy] = rotateVec(el.x + el.w / 2 - cx, el.y + el.h / 2 - cy, t); // orbit the centre offset
    const rot = (((Math.round((+el.rot || 0) + angleDelta)) % 360) + 360) % 360; // coerce (a string rot would concatenate)
    return { ...el, x: Math.round(cx + ox - el.w / 2), y: Math.round(cy + oy - el.h / 2), rot };
  });
}

// Z-order: move element `id` within `elements` (paint order = array order, so
// the last element is on top). `op` is 'front' (to top) or 'back' (to bottom).
// Returns the SAME array reference when nothing moves (unknown id/op, or already
// at the target end), so a no-op doesn't trigger a deck write. Pure (no mutation).
export function reorderElement(elements, id, op) {
  const list = elements || [];
  const i = list.findIndex((e) => e.id === id);
  if (i < 0) return elements;
  if (op === 'front') {
    if (i === list.length - 1) return elements; // already on top
    const arr = list.slice();
    arr.push(arr.splice(i, 1)[0]);
    return arr;
  }
  if (op === 'back') {
    if (i === 0) return elements; // already on the bottom
    const arr = list.slice();
    arr.unshift(arr.splice(i, 1)[0]);
    return arr;
  }
  return elements; // unknown op
}

// Immutably transform the `elements` array of slide `slideId` via `fn`. When
// `fn` returns the SAME array reference (a no-op, e.g. reorderElement on an
// element already at the target end), the deck is returned UNCHANGED — so a
// no-op edit doesn't churn the deck rev or trigger a sync write.
export function updateSlideElements(deck, slideId, fn) {
  if (!deck) return deck;
  let changed = false;
  const slides = (deck.slides || []).map((s) => {
    if (s.id !== slideId) return s;
    const current = s.elements || [];
    const next = fn(current);
    if (next === current) return s; // fn no-op'd
    changed = true;
    return { ...s, elements: next };
  });
  return changed ? { ...deck, slides } : deck;
}

// Which edges a given resize handle moves.
const HANDLE_EDGES = {
  nw: { l: true, t: true }, n: { t: true }, ne: { r: true, t: true },
  w: { l: true }, e: { r: true },
  sw: { l: true, b: true }, s: { b: true }, se: { r: true, b: true },
};

// Resize a ROTATED element along its local (un-rotated) axes, keeping the edge
// opposite the dragged handle fixed in SCREEN space. The screen delta is rotated
// into the element's local frame; the new size is applied there; then the centre
// is recomputed so the anchored local edge's screen position doesn't move (the
// box rotates about its centre, so a size change would otherwise shift it). Only
// the resized dimension is grid-snapped. Slide-bounds clamping is skipped — an
// axis-aligned clamp is meaningless for a rotated box; min-size still applies.
function resizeRotated(el, edge, dx, dy, grid, min) {
  const t = (el.rot * Math.PI) / 180;
  const signX = edge.l ? 1 : edge.r ? -1 : 0; // which side stays anchored (opposite the drag)
  const signY = edge.t ? 1 : edge.b ? -1 : 0;
  if (!signX && !signY) return el; // unknown handle moves no edges — strict no-op
  const [cx0, cy0] = centerOf(el);
  // Drag delta in the element's local frame (the inverse rotation).
  const [ldx, ldy] = rotateVec(dx, dy, -t);
  // Edge→dimension mapping — keep in sync with the axis-aligned path below.
  let w = el.w, h = el.h;
  if (edge.l) w = el.w - ldx; else if (edge.r) w = el.w + ldx;
  if (edge.t) h = el.h - ldy; else if (edge.b) h = el.h + ldy;
  // Snap only the resized dimension; the other stays exact (it may be off-grid
  // from a Properties-panel edit). Min-size always applies (height uses the
  // line floor so a rotated rule can still be thinned).
  if (signX) w = Math.max(widthMin(el, min), snap(w, grid));
  if (signY) h = Math.max(heightMin(el, min), snap(h, grid));
  // Hold the anchored local edge's screen point fixed across the size change.
  const [ax0, ay0] = rotateVec((signX * el.w) / 2, (signY * el.h) / 2, t);
  const px = cx0 + ax0, py = cy0 + ay0;
  const [ax1, ay1] = rotateVec((signX * w) / 2, (signY * h) / 2, t);
  return { ...el, x: Math.round(px - ax1 - w / 2), y: Math.round(py - ay1 - h / 2), w, h };
}

// Resize an element by dragging `handle` by (dx, dy). The dragged edge snaps to
// the grid while the OPPOSITE edge stays anchored (so a left/top resize doesn't
// drift the right/bottom edge), then min-size and slide bounds are enforced.
// A rotated element resizes along its own axes (see resizeRotated).
export function resizeElement(el, handle, dx, dy, { grid = GRID, min = MIN_SIZE, bounds = { w: SLIDE_W, h: SLIDE_H } } = {}) {
  const edge = HANDLE_EDGES[handle] || {};
  if (el.rot) return resizeRotated(el, edge, dx, dy, grid, min);
  // A line's height is its stroke thickness — it floors lower than other elements
  // so a rule can be thinned to a hairline. Width still uses the normal min.
  const wMin = widthMin(el, min);
  const hMin = heightMin(el, min);
  const right = el.x + el.w, bottom = el.y + el.h;
  let { x, y, w, h } = el;

  // Edge→dimension mapping — keep in sync with resizeRotated above.
  // For a moving start-edge, clamp the edge FIRST (into [0, opposite - min]) and
  // derive the size from the anchored opposite edge — so the opposite edge never
  // drifts, even when dragged past the slide boundary. For an end-edge, clamp the
  // size into [min, bounds - start]. Height uses hMin (the line floor).
  if (edge.l) { x = clamp(snap(el.x + dx, grid), 0, right - wMin); w = right - x; }
  else if (edge.r) { w = clamp(snap(el.w + dx, grid), wMin, bounds.w - el.x); }
  if (edge.t) { y = clamp(snap(el.y + dy, grid), 0, bottom - hMin); h = bottom - y; }
  else if (edge.b) { h = clamp(snap(el.h + dy, grid), hMin, bounds.h - el.y); }

  return { ...el, x, y, w, h };
}

// Clamp an element's geometry to the slide bounds + min size (no snapping) —
// used to sanitize direct numeric edits from the Properties panel.
export function clampElement(el, { bounds = { w: SLIDE_W, h: SLIDE_H }, min = MIN_SIZE } = {}) {
  // A line's height is its stroke thickness — a real dimension (model == visual
  // == export), just floored lower than other elements so a rule can be a
  // hairline. Width always honors the normal min/bounds.
  const w = clamp(el.w, widthMin(el, min), bounds.w);
  const h = clamp(el.h, heightMin(el, min), bounds.h);
  const out = {
    ...el,
    w,
    h,
    x: clamp(el.x, 0, bounds.w - w),
    y: clamp(el.y, 0, bounds.h - h),
  };
  if (el.opacity != null) {
    const o = Number(el.opacity);
    out.opacity = Number.isFinite(o) ? clamp(o, 0, 100) : 100;
  }
  if (el.rot != null) {
    const r = Number(el.rot);
    out.rot = Number.isFinite(r) ? ((r % 360) + 360) % 360 : 0;
  }
  return out;
}

// The interactive hit/selection box for an element: at least `min` in each
// dimension, centred on the element, so a thin rule stays grabbable and shows a
// visible selection outline while its VISUAL still renders at el.w/el.h. Pure
// (un-rotated) geometry — the caller applies the element's rotation to it.
export function hitBox(el, min = HIT_MIN) {
  const w = Math.max(el.w, min);
  const h = Math.max(el.h, min);
  return { x: el.x - (w - el.w) / 2, y: el.y - (h - el.h) / 2, w, h };
}

// Mint a fresh unique id on each AI-authored element (`genId` injected, so it's
// deterministic in tests and minted outside any reducer → StrictMode-safe). Runs
// on the RAW elements BEFORE the validation gate — adding an id can't launder a
// bad geometry value, so the gate still validates raw x/y/w/h strictly; the
// validated elements are clamped separately (clampElement) afterwards. A
// non-object entry (LLM junk) passes through untouched for the gate to reject.
export function assignElementIds(elements, genId) {
  return elements.map((el) =>
    el && typeof el === 'object' && !Array.isArray(el) ? { ...el, id: genId() } : el,
  );
}

// The elements the Co-pilot neither authors nor replaces: an image (it can't round-trip the data URL) and a
// table (the user's cells are not in its vocabulary).
export const isProtectedOverlay = (el) => el?.type === 'image' || el?.type === 'table';

// Merge an AI-authored overlay (`incoming`) over the slide's existing elements, PRESERVING the existing
// protected elements (images and tables) and dropping any in `incoming`. Protected elements keep their stack
// position — `slide.elements` order is paint order, so an image the user brought to the front must stay in
// front. They hold their slots while the incoming text/shape/line elements fill the other slots in order; any
// extras land on top (end). Protected elements are never lost or duplicated.
export function mergeOverlay(existing, incoming) {
  // Coerce non-array inputs to [] (a malformed deck/MCP write could leave a
  // slide's `elements` as {} or a string) — matches how the renderer/exporter
  // tolerate it, so a merge can't throw on bad stored data.
  const ex = Array.isArray(existing) ? existing : [];
  const inc = Array.isArray(incoming) ? incoming : [];
  const replaceable = inc.filter((el) => !isProtectedOverlay(el));
  // A slide holding only protected elements (e.g. a lone image from the image button) has no overlay they were
  // deliberately fronted over, so a new overlay is visible content — paint it on top of them, not behind.
  if (ex.every(isProtectedOverlay)) return [...ex, ...replaceable];
  // Otherwise foreground protected elements — the trailing run — stay frontmost: a growing overlay must fill in
  // behind them, never on top. Split them off the tail.
  let cut = ex.length;
  while (cut > 0 && isProtectedOverlay(ex[cut - 1])) cut--;
  const out = [];
  let ni = 0;
  for (const el of ex.slice(0, cut)) {
    if (isProtectedOverlay(el)) out.push(el);                        // keep a mid-stack protected element at its slot
    else if (ni < replaceable.length) out.push(replaceable[ni++]);   // fill a former replaceable slot
  }
  while (ni < replaceable.length) out.push(replaceable[ni++]);       // extras → top of the overlay, still behind the foreground run
  return [...out, ...ex.slice(cut)];                                 // the trailing (foreground) run stays frontmost
}
