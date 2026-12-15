import { isFormattableKey, isFmtRecord } from './slideFmt.js';
import { shapeDef } from './shapes.js';
import { isHexColor } from './color.js';
import { isTableData } from './tableData.js';
import { STROKE_DASHES, TEXT_VALIGNS, IMAGE_FITS } from './elements.js';
import { normalizeSlide } from './normalizeDeck.js';

export function getFlatSlideIds(deck) {
  if (!deck) return [];
  const flat = [];
  (deck.sections || []).forEach(sec => (sec?.slides || []).forEach(sid => flat.push(sid)));
  return flat;
}

/**
 * Decide which slide should be selected after the deck changes.
 *
 * @param flat     flattened slide-id order of the new deck (getFlatSlideIds)
 * @param curId    the currently-selected slide id (or null)
 * @param deleting { id, idx } when the change was the editor deleting `id` at
 *                 flat position `idx`, else null
 * @returns the slide id to select (or null)
 *
 * - On a local delete of the selected slide, keep the position (the slide that
 *   slid into `idx`, else the previous one).
 * - If the selected slide vanished for any other reason — e.g. a live MCP/agent
 *   edit removed it — fall back to the first slide.
 * - Otherwise leave the selection unchanged.
 */
// Keys a slide patch may never set: the immutable id and prototype-pollution
// vectors. The patch is untrusted LLM output, so we sanitize before merging.
const UNSAFE_PATCH_KEYS = new Set(['id', '__proto__', 'constructor', 'prototype']);

// Slide fields that must be arrays. A patch that sets one of these to a truthy
// non-array (e.g. `items: "one\ntwo"`) is dropped so the malformed shape never
// persists and breaks a downstream consumer (renderer, PPTX export). `rows` is
// stricter: each row must itself be an array of cells (the renderer/exporter do
// `row.map(...)`), so a flat `['North','South']` is rejected too.
// items/kpis/stats hold per-layout objects or strings, so only their array-ness
// is checked. `rows`/`columns` (table) and every scalar field render directly as
// React children, so their leaf values must be primitives.
// The discriminated-union layouts the renderer/exporter understand. An AI patch
// setting `layout` to anything else would fall through to the default render
// path and silently lose the slide's content, so it's rejected.
export const SLIDE_LAYOUTS = new Set([
  'cover', 'agenda', 'divider', 'kpi', 'chart', 'split',
  'table', 'text', 'roadmap', 'risks', 'list', 'thanks',
  // PowerPoint's "Blank": no template — only the elements overlay (+ bgColor).
  // Imported .pptx slides land here (lib/pptxImport.js).
  'blank',
]);
// Slide-transition kinds the Animate panel offers ('none' = an instant cut). A
// transition is { type, duration(ms) } — the presenter plays it on advance
// (lib/transitions.js maps it to a CSS entrance).
export const TRANSITION_TYPES = new Set(['none', 'fade', 'slide', 'morph']);
// Per-element build (entrance) animations the Animate panel offers; played per
// click-advance within a slide (presenter playback is a follow-up).
export const BUILD_TYPES = new Set(['fadeIn', 'riseIn', 'zoomIn']);
// The slide fields an AI patch may set — exactly what the renderer/exporter
// read (id is immutable; num/total/sectionName are injected at render time). A
// plausible-but-unsupported field (speakerNotes, headline, content…) is rejected
// so it can't persist and be falsely reported as applied while nothing renders.
const SLIDE_FIELDS = new Set([
  'layout', 'title', 'subtitle', 'sub', 'body', 'eyebrow', 'kicker',
  'chapter', 'note', 'notes', 'bg', 'bgColor', 'chartType',
  'items', 'kpis', 'stats', 'rows', 'columns',
  'chart', 'lanes', 'months', 'todayIndex', 'fmt', 'elements', 'transition', 'builds',
]);
const isPrimitive = (x) => x === null || typeof x !== 'object';
// A flat record: a non-array object whose own values are all primitives. Used
// for agenda/risk items and kpi/stat entries, which the renderer reads field by
// field (it.t, k.label, st.val) — a nested object would render as a React child.
const isFlatRecord = (x) => x !== null && typeof x === 'object' && !Array.isArray(x) && Object.values(x).every(isPrimitive);
const isPlainObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
// transition: { type ∈ TRANSITION_TYPES, duration: positive ms } — same strict
// shape as isShadow/isGradient (both fields present + valid, no extras): the panel
// always sends both, a typed-but-duration-less value has no timing, and rejecting
// extras keeps the presenter consumer reading a clean { type, duration }.
const TRANSITION_FIELD_OK = {
  type: (v) => typeof v === 'string' && TRANSITION_TYPES.has(v),
  duration: (v) => Number.isFinite(v) && v > 0,
};
const isValidTransition = (v) => isPlainObject(v)
  && Object.entries(TRANSITION_FIELD_OK).every(([k, ok]) => ok(v[k]))           // both present + valid
  && Object.keys(v).every((k) => Object.prototype.hasOwnProperty.call(TRANSITION_FIELD_OK, k)); // no extras
// chart: { categories: primitive[], series: { name?, values: primitive[] }[] }
// — exactly what chartData (canvas + export) reads. Both keys are REQUIRED:
// the patch replaces the whole object, so a plausible-but-different shape
// (e.g. { labels, datasets }) would silently blank the chart into the demo
// fallback while the Co-pilot claims the edit applied.
const isChartShape = (v) => isPlainObject(v)
  // non-empty required: chartData treats empty arrays as missing and falls
  // back to the demo data — an "applied" edit would show fabricated numbers.
  && Array.isArray(v.categories) && v.categories.length > 0 && v.categories.every(isPrimitive)
  && Array.isArray(v.series) && v.series.length > 0 && v.series.every((s) =>
    isPlainObject(s) && Array.isArray(s.values) && s.values.every(isPrimitive)
    && (s.name === undefined || isPrimitive(s.name)));
// lane: { name?, items: flat-record[] } — what roadmapModel reads; `items` is
// REQUIRED for the same replace-not-merge reason ({ title, tasks } would
// normalize to an empty lane and blank the roadmap). Item positions t/d must
// be numbers when present — roadmapModel normalizes a string "3" to t:0/d:1,
// silently misplacing the bar while the edit reports as applied.
const isLaneItem = (it) => isFlatRecord(it)
  && (it.t === undefined || Number.isFinite(it.t))
  && (it.d === undefined || Number.isFinite(it.d));
const isLane = (l) => isPlainObject(l)
  && (l.name === undefined || isPrimitive(l.name))
  && Array.isArray(l.items) && l.items.every(isLaneItem);

// Validate `v` against the validator at `table[k]`, but only when `k` is an OWN
// key of `table`. A JSON-parsed AI patch can carry own `__proto__`/`constructor`/
// `toString` keys; indexing a lookup table with one would resolve up the
// prototype chain to Object.prototype (not callable → throw) or a function (a
// truthy return → an unrenderable key wrongly accepted). The own-property guard
// makes every such key reject cleanly. Shared by the fmt-prop and element-field
// gates — the single place this whole file indexes a validator table by key.
const ownValidate = (table, k, v) =>
  Object.prototype.hasOwnProperty.call(table, k) && table[k](v) === true;

// fmt: a map from a field path-key to a formatting record. Keys must be fields
// the renderer actually formats (`isFormattableKey`: the fixed top-level fields
// plus the per-item index paths E() emits, e.g. `items.0.t`, `rows.1.4`) and each
// value must be a valid record (`isFmtRecord`: only the known props, right type).
// A key the renderer ignores (a collection root, an unknown leaf, an invented
// name) or a junk value would persist as an "applied" edit that renders nothing,
// so reject the whole map if any entry fails. `isFmtRecord` is single-sourced in
// slideFmt and reused by the fmt remappers, so the gate and they can't drift.
const isFmtMap = (v) => isPlainObject(v)
  && Object.entries(v).every(([k, e]) => isFormattableKey(k) && isFmtRecord(e));

// A free-form canvas element (`slide.elements[]`, the overlay layer). An AI
// patch may set the whole array; each entry must be renderable, so validate it
// against exactly what ElementView draws. Type single-sources through the shared
// shape registry (`shapeDef`) — a line/shape the renderer knows, plus text/image
// — so the gate can't drift from the renderer. Every key must be known and
// correctly typed (an unknown/wrong-typed field would persist as dead data or
// feed the renderer a bad value); a non-finite x/y/w/h would break layout/export.
const isFinite_ = Number.isFinite;
const isPosFinite = (v) => isFinite_(v) && v > 0; // a size that must render (font px); ≤0 breaks export (negative pt)
const isNonNeg = (v) => isFinite_(v) && v >= 0;   // a width where 0 means "off" (e.g. no stroke)
const isStr = (v) => typeof v === 'string';
const isBool = (v) => typeof v === 'boolean';
// build: { type ∈ BUILD_TYPES } — the same strict shape as the transition gate
// (present + valid, no extras). v1 is type-only (don't gate fields the editor can't
// set yet); timing (delay/duration), per-element targeting, a stable id, and
// presenter playback are follow-ups that add their fields here alongside a control.
const BUILD_FIELD_OK = {
  type: (v) => isStr(v) && BUILD_TYPES.has(v),
};
const isValidBuild = (b) => isPlainObject(b)
  && Object.entries(BUILD_FIELD_OK).every(([k, ok]) => ok(b[k]))
  && Object.keys(b).every((k) => Object.prototype.hasOwnProperty.call(BUILD_FIELD_OK, k));
const isKnownElementType = (t) => typeof t === 'string' && (t === 'text' || t === 'image' || t === 'path' || t === 'table' || !!shapeDef(t));
// An overlay image must be an embedded data URL — the app never fetches remote
// images (privacy/offline), and the exporter passes `src` straight to addImage.
// A remote/other URL would trigger a network load on the canvas and break export.
const isDataImage = (v) => typeof v === 'string' && v.startsWith('data:image/');
// A freehand path's geometry: ≥2 points, each a finite [x, y] pair (normalized
// 0..1 to the element box — see pathFromStroke). The renderer draws a polyline
// and the export a custGeom path from these, so a non-pair / <2 points would
// render/export nothing or a NaN coordinate.
const isPoints = (v) => Array.isArray(v) && v.length >= 2
  && v.every((p) => Array.isArray(p) && p.length === 2 && isFinite_(p[0]) && isFinite_(p[1]));
// A drop shadow: { color: hex, blur: ≥0 px, x/y: finite px offsets } — every key
// required + correctly typed, and no extra keys (junk would persist and render/
// export nothing useful). The softness is a fixed shared opacity, not stored.
const SHADOW_FIELD_OK = { color: isHexColor, blur: isNonNeg, x: isFinite_, y: isFinite_ };
const isShadow = (v) => isPlainObject(v)
  && Object.entries(SHADOW_FIELD_OK).every(([k, ok]) => ok(v[k]))           // all present + valid
  && Object.keys(v).every((k) => Object.prototype.hasOwnProperty.call(SHADOW_FIELD_OK, k)); // no extras
// A 2-stop linear gradient fill: hex stops + a finite angle (degrees). Same
// strict shape as isShadow — see isRenderableGradient (elements.js) for the
// looser predicate the canvas/export render on.
const GRADIENT_FIELD_OK = { from: isHexColor, to: isHexColor, angle: isFinite_ };
const isGradient = (v) => isPlainObject(v)
  && Object.entries(GRADIENT_FIELD_OK).every(([k, ok]) => ok(v[k]))         // all present + valid
  && Object.keys(v).every((k) => Object.prototype.hasOwnProperty.call(GRADIENT_FIELD_OK, k)); // no extras
// The element FIELD vocabulary. Unlike `type` (single-sourced via shapeDef),
// these keys are scattered across the renderer's style object and the exporter's
// options, so there's no registry to derive from — keep this in sync with the
// fields `ElementView` (SlideRenderer.jsx) reads, `addElements` (pptxExport.js)
// exports, and `clampElement` (elements.js) normalizes. A new author-facing field
// also belongs in the `editSlide` prompt (llmClient.js) so the Co-pilot can author
// it. A field missing here is silently stripped from AI patches (manual edits bypass this gate). `fill` is
// gated to a hex (renders identically on canvas + export) and `src` to a data
// URL (no remote fetch) — a plausible-but-unsafe string would otherwise persist.
const ELEMENT_FIELD_OK = {
  id: isStr, type: isKnownElementType,
  x: isFinite_, y: isFinite_, w: isFinite_, h: isFinite_,
  fill: isHexColor, color: isHexColor, content: isStr, src: isDataImage,
  // A shape outline: hex colour (canvas border == export line) + a non-negative
  // px width (0 = no outline). Rendered/exported only for box shapes (see
  // `isStrokeableShape`); the gate accepts the fields on any element.
  stroke: isHexColor, strokeWidth: isNonNeg, shadow: isShadow, gradient: isGradient,
  // A shape-outline / pen-stroke dash style — the renderer's vocabulary (single-sourced).
  strokeDash: (v) => STROKE_DASHES.includes(v),
  // A freehand path's polyline: ≥2 [x,y] pairs, normalized 0..1 to the box.
  points: isPoints,
  // A group membership tag (a canvas-editing relationship; absent = ungrouped).
  // The renderer/export ignore it — selecting/moving a member acts on the group,
  // but each element still exports at its own absolute geometry.
  groupId: isStr,
  fontSize: isPosFinite, lineSpacing: isPosFinite, rot: isFinite_, opacity: isFinite_,
  // Mirroring in the element's own frame (before its rotation), as in OOXML.
  flipH: isBool, flipV: isBool,
  bold: isBool, italic: isBool, underline: isBool,
  // align is an enum the renderer maps to flex/textAlign (anything else falls
  // back to left); constrain it so canvas and export agree. fontFamily is
  // open-ended (both surfaces fall back per-font, like the browser).
  align: (v) => v === 'left' || v === 'center' || v === 'right', fontFamily: isStr,
  // Vertical text anchor (PowerPoint's top/middle/bottom); absent = middle.
  valign: (v) => TEXT_VALIGNS.includes(v),
  // An image's fit mode (absent = cover).
  fit: (v) => IMAGE_FITS.includes(v),
  // A table's cells. A field check sees one key at a time; isValidTable checks the two together.
  columns: Array.isArray, rows: Array.isArray,
};
// A table carries its cells and its box, nothing else: rotation, flips, opacity, shadow, fill and stroke have no
// counterpart in the exported PowerPoint table, so they are not stored on one.
const TABLE_KEYS = new Set(['id', 'type', 'x', 'y', 'w', 'h', 'groupId', 'columns', 'rows']);
const isValidTable = (el) => isTableData(el) && el.w > 0 && el.h > 0
  && Object.keys(el).every((k) => TABLE_KEYS.has(k));
// Own-guarded lookup into the element-field table (see ownValidate) — a
// JSON-parsed patch can carry an own `__proto__`/`constructor` key that must
// reject, not resolve up the prototype chain.
const ownFieldOk = (k, v) => ownValidate(ELEMENT_FIELD_OK, k, v);
// Every coloured element needs an explicit hex colour: a colour-less element's
// canvas default diverges from the export (a shape renders indigo vs #15171C;
// text/line render the editor theme's `--ink` — light under the dark theme — vs
// #15171C). A shape (line included) is coloured by its `fill`; text by its ink
// `color` (its `fill` is reserved for a text-box fill, which doesn't render yet,
// so it's rejected rather than persisted invisibly). image carries a `src` and
// path is stroked, not filled. Exported so the inspector's Fill control and this
// gate share one rule (single-sourced, like the shape predicates).
export const requiresFill = (type) => isKnownElementType(type) && type !== 'image' && type !== 'path' && type !== 'text' && type !== 'table';
export const isValidElement = (el) => isPlainObject(el)
  && isStr(el.id)                                                 // id required — every consumer keys/selects by it
  && isKnownElementType(el.type)                                  // type present + known
  && isFinite_(el.x) && isFinite_(el.y) && isFinite_(el.w) && isFinite_(el.h) // geometry present + finite
  && (!requiresFill(el.type) || isHexColor(el.fill))              // shapes carry a hex fill (canvas == export)
  && (el.type === 'text' ? isHexColor(el.color) && el.fill === undefined : el.color === undefined) // text ink is `color`, and only text has one
  && (el.type !== 'text' || (isStr(el.content) && el.content.length > 0)) // a text element needs visible content
  && (el.type !== 'path' || (isPoints(el.points) && isHexColor(el.stroke))) // a path needs a valid polyline + a stroke colour (its only colour; canvas == export)
  && (el.type === 'table' ? isValidTable(el) : el.columns === undefined && el.rows === undefined) // cells belong to a table, and a table is whole
  && Object.entries(el).every(([k, v]) => ownFieldOk(k, v));      // every key known (own) + correctly typed

// Accept a patch field only if its value matches the slide schema's shape for
// the target layout — a value of the wrong shape (e.g. `title: { text }`, a
// table cell of `{ text }`, primitive `kpis`, or object items in a `list`)
// would crash React or render blank, so it's dropped before it can persist.
function fieldOk(key, value, layout) {
  if (!SLIDE_FIELDS.has(key)) return false;
  if (key === 'layout') return typeof value === 'string' && SLIDE_LAYOUTS.has(value);
  if (key === 'rows') return Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every(isPrimitive));
  if (key === 'columns') return Array.isArray(value) && value.every(isPrimitive);
  // `list` renders items as plain text (primitives); agenda/risks render object
  // fields, so for any other layout items must be flat records.
  if (key === 'items') return Array.isArray(value) && value.every(layout === 'list' ? isPrimitive : isFlatRecord);
  // kpis/stats are always object-backed (k.label/k.val, st.lbl/st.val).
  if (key === 'kpis' || key === 'stats') return Array.isArray(value) && value.every(isFlatRecord);
  // The data fields below only render on their own layout (the effective
  // layout includes a same-patch switch) — accepting them elsewhere would
  // persist an invisible "applied" edit.
  if (key === 'chart') return layout === 'chart' && isChartShape(value);
  if (key === 'lanes') return layout === 'roadmap' && Array.isArray(value) && value.every(isLane);
  if (key === 'months') return layout === 'roadmap' && Array.isArray(value) && value.every(isPrimitive);
  // roadmapModel only honors finite numbers (explicit null = "no marker");
  // a string "3" would pass as a primitive but silently render nothing.
  if (key === 'todayIndex') return layout === 'roadmap' && (value === null || Number.isFinite(value));
  // A blank slide's solid background (canvas == export) — hex only.
  if (key === 'bgColor') return layout === 'blank' && isHexColor(value);
  // fmt is layout-agnostic — any template field on any layout can be formatted.
  if (key === 'fmt') return isFmtMap(value);
  // elements overlay any layout; the whole array is replaced, so reject it
  // entirely if any entry isn't renderable (an empty array clears the overlay).
  if (key === 'elements') return Array.isArray(value) && value.every(isValidElement);
  // `notes` is speaker-notes text; resolveNotes only honours a string (any other
  // primitive silently falls back to the bundled note), so reject non-strings to
  // keep the gate aligned with the renderer rather than persisting an inert value.
  if (key === 'notes') return typeof value === 'string';
  // transition: { type, duration } config (presenter playback is a follow-up) —
  // gate the shape so a malformed value can't persist (or mislead the Co-pilot).
  if (key === 'transition') return isValidTransition(value);
  // builds: an array of per-element entrance animations — the whole array is
  // replaced, so reject it entirely if any entry is malformed (matches `elements`).
  if (key === 'builds') return Array.isArray(value) && value.every(isValidBuild);
  return isPrimitive(value);
}

/**
 * Merge a partial-slide `patch` into the slide `curId` (used to apply AI edits).
 * The slide id is immutable, unsafe keys and malformed (non-array) collection
 * fields are dropped; every other field overrides. Returns a new deck
 * (immutable) or the deck unchanged when there's nothing to do.
 */
/**
 * Return the subset of `patch` that is safe to merge — drops the immutable id,
 * prototype-pollution keys, and any field whose value doesn't match the slide
 * schema's shape. Exposed so the Co-pilot can tell what an edit will actually
 * change (and avoid claiming success for a fully-rejected patch).
 */
export function sanitizeSlidePatch(patch, currentLayout) {
  const safe = {};
  if (!patch || typeof patch !== 'object') return safe;
  // A patch is a partial slide: a model (or an older client) may still author
  // legacy fields — upgrade it to the current model before validating.
  patch = normalizeSlide(patch);
  // The effective layout is the (valid) one the patch switches to, else the
  // slide's current layout — it decides layout-specific field shapes.
  const layout = typeof patch.layout === 'string' && SLIDE_LAYOUTS.has(patch.layout) ? patch.layout : currentLayout;
  for (const [k, v] of Object.entries(patch)) {
    if (UNSAFE_PATCH_KEYS.has(k)) continue;
    if (!fieldOk(k, v, layout)) continue;
    safe[k] = v;
  }
  return safe;
}

const COLLECTION_FIELDS = ['items', 'kpis', 'stats', 'rows', 'columns'];

function mergeSlide(slide, safe) {
  const merged = { ...slide, ...safe };
  // On a layout change, clear pre-existing collections that don't fit the new
  // layout (e.g. agenda object items left on a slide switched to `list`), so the
  // renderer doesn't show blank cards from carried-over content.
  if (safe.layout && safe.layout !== slide.layout) {
    for (const key of COLLECTION_FIELDS) {
      if (key in merged && !(key in safe) && !fieldOk(key, merged[key], merged.layout)) {
        delete merged[key];
      }
    }
  }
  return merged;
}

export function applySlidePatch(deck, curId, patch) {
  if (!deck || !curId || !patch) return deck;
  const current = (deck.slides || []).find((s) => s.id === curId);
  const safe = sanitizeSlidePatch(patch, current?.layout);
  return {
    ...deck,
    slides: (deck.slides || []).map((s) => (s.id === curId ? mergeSlide(s, safe) : s)),
  };
}

export function reconcileCurId(flat, curId, deleting) {
  if (deleting && curId === deleting.id) {
    return flat[deleting.idx] ?? flat[deleting.idx - 1] ?? flat[0] ?? null;
  }
  if (curId && !flat.includes(curId)) {
    return flat[0] ?? null;
  }
  return curId;
}
