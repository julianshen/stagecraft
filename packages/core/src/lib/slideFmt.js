// Per-field text formatting overrides for template slide fields (titles, bullets,
// …). A slide carries `fmt`, a map from a field's path-key to a flat record of
// formatting props; the renderer merges these over the field's template style.
// Single source of truth for the key encoding and the prop→CSS mapping, shared
// by the renderer, the floating toolbar, and the validation gate.
//
// Part of a field is formatted by its record's `runs`, a text box's (richText.js): the field's words, each run with the
// props it has of its own over the record's. The words themselves stay in the field, and the runs count only while they
// spell them, so whoever changes a field without knowing of its runs leaves plain words, not old ones.
import { isParagraphs, normalizeParagraphs, retypeText, setBoxStyle, toPlain, withParagraphs } from './richText.js';
import { shown, squeeze } from './chartGraphic.js';
import { chartData } from './chartSpec.js';
import { isHexColor } from './color.js';
import { fieldPatch } from './fieldPatch.js';
import { jsonEqual } from './jsonEqual.js';
import { roadmapModel } from './roadmapSpec.js';
import { oneLineRuns } from './tableData.js';

// The fixed top-level text fields that can carry formatting — the single-segment
// fields the renderer edits via E(). One part of the "what is formattable"
// vocabulary (the other is the per-item fields below), shared by the renderer
// (which tags/styles these) and the patch gate (which rejects fmt for anything
// else, so an AI patch can't report an unrenderable fmt key as applied).
export const FORMATTABLE_FIELDS = new Set([
  'title', 'subtitle', 'sub', 'body', 'eyebrow', 'kicker', 'note',
]);

// Per-item formattable fields: collection → the object sub-fields the renderer
// formats per item (exactly the per-item paths `E()` emits). `items` is special
// — agenda items are objects with these leaves, list items are primitives
// (`items.N`, no leaf). `columns.N` (table header) and `rows.N.M` (table cell)
// are index-only. Keep this in lockstep with the renderer's per-item `E([...])`
// calls and the patch gate (which validates fmt keys against it). Per-item fmt
// is index-keyed: stable through inline edits (no item reorder/add UI), and an
// AI wholesale item replacement re-applies it by position (acceptable).
const ITEM_FIELDS = {
  items: ['n', 't', 'd'],
  kpis: ['label', 'delta', 'val', 'target'],
  stats: ['lbl', 'val'],
};
const isIndexNum = (v) => Number.isInteger(v) && v >= 0;
const isIndexStr = (v) => /^(0|[1-9]\d*)$/.test(v);

// Is `leaf` a formattable sub-field of the object collection `coll`? Own-property
// guard before the lookup: `coll` can be an untrusted key (a stored fmt key is
// JSON-parsed, so `__proto__`/`constructor`/`toString`/`hasOwnProperty` arrive as
// own keys), and indexing ITEM_FIELDS with one would resolve up its prototype
// chain to a non-array and throw on `.includes`. Shared by both validators below.
const isItemLeaf = (coll, leaf) =>
  Object.prototype.hasOwnProperty.call(ITEM_FIELDS, coll) && ITEM_FIELDS[coll].includes(leaf);

// Is `path` (a render path — indices are NUMBERS) a formattable field? Used by
// the renderer's `E()`; works on the array so the hot read-only render needn't
// build the dotted key.
export function isFormattablePath(path) {
  if (path.length === 1) return FORMATTABLE_FIELDS.has(path[0]);
  const [coll, i, leaf] = path;
  if (!isIndexNum(i)) return false;
  if (path.length === 2) return coll === 'items' || coll === 'columns'; // primitive item / header
  if (path.length === 3) return coll === 'rows' ? isIndexNum(leaf) : isItemLeaf(coll, leaf);
  return false;
}

// Is `key` (a stored fmt key — `path.join('.')`, indices are DIGIT strings) a
// formattable field? Used by the patch gate so it accepts exactly what the
// renderer styles — no looser (an unrenderable key would report as applied).
export function isFormattableKey(key) {
  if (FORMATTABLE_FIELDS.has(key)) return true;
  const [coll, i, leaf, ...rest] = key.split('.');
  if (rest.length || !isIndexStr(i)) return false;
  if (leaf === undefined) return coll === 'items' || coll === 'columns';
  return coll === 'rows' ? isIndexStr(leaf) : isItemLeaf(coll, leaf);
}

// The stable map key for a field, derived from its render path. Joining with
// dots keeps it a primitive (so it survives the slide-patch validation as an
// object key) and matches the path the toolbar/renderer already know.
//   fmtKey(['title']) -> 'title'   fmtKey(['items', 2, 't']) -> 'items.2.t'
export function fmtKey(path) {
  return path.join('.');
}

// A valid formatting record: a plain object carrying only the known props, each
// with the right type — the validation analog of `fmtStyle`'s reads below. The
// own-property guard before the lookup keeps a prototype key (`__proto__`,
// `toString`) from a JSON-parsed fmt out of the table. Single source for "what is
// a valid fmt value", shared by the patch gate (`isFmtMap`) and the remappers
// below (which drop any entry it rejects, so their output stays gate-valid — the
// gate rejects the whole map if any one value is junk).
const isPlainObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const FMT_PROP_OK = {
  bold: (v) => typeof v === 'boolean',
  italic: (v) => typeof v === 'boolean',
  underline: (v) => typeof v === 'boolean',
  fontSize: (v) => Number.isFinite(v) && v > 0, // positive: ≤0 renders invisibly on the canvas and breaks the export (negative/zero pt), like element fontSize
  color: (v) => typeof v === 'string',
  runs: (v) => isRuns(v),
};
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
// A text box's runs, with the props a field can have.
const isRuns = (v) => isParagraphs([{ runs: v }]) && v.every((run) => Object.keys(run).every((k) => k === 'text' || (k !== 'runs' && has(FMT_PROP_OK, k))));
export function isFmtRecord(e) {
  return isPlainObject(e)
    && Object.entries(e).every(([k, v]) =>
      has(FMT_PROP_OK, k) && FMT_PROP_OK[k](v));
}

/**
 * Whether `v` is a map of records by the keys of formattable fields, or by those that `isKey` takes. One bad entry
 * rejects the map: a key nothing draws, or a junk record, would be kept as an edit that shows nothing.
 */
export const isFmtMap = (v, isKey = isFormattableKey) => isPlainObject(v)
  && Object.entries(v).every(([key, record]) => isKey(key) && isFmtRecord(record));

// A record as the text box it formats a field like, and back.
const asText = ({ runs, ...whole }) => ({ type: 'text', ...whole, paragraphs: [{ runs }] });
const asRecord = ({ type, content, paragraphs, ...whole }) => (paragraphs ? { ...whole, runs: paragraphs[0].runs } : whole);

/** A record's runs, if they spell `value`, what the field shows; else undefined. */
export function fmtRuns(record, value) {
  if (!isPlainObject(record) || !isRuns(record.runs)) return undefined;
  return toPlain([record]) === shown(value) ? record.runs : undefined;
}

/** A record with these runs, or none if nothing in them is formatted. */
export const withFmtRuns = ({ runs: _, ...whole } = {}, runs) => asRecord(withParagraphs(whole, [{ runs }]));

/** A slide's `fmt` with a prop set for a whole field: no run of it keeps its own. */
export function setFieldFmt(fmt, key, prop, value) {
  const record = isPlainObject(fmt?.[key]) ? fmt[key] : {};
  return { ...fmt, [key]: isRuns(record.runs) ? asRecord(setBoxStyle(asText(record), { [prop]: value })) : { ...record, [prop]: value } };
}

/** What a record says of a whole field, as far as it can be drawn. */
export const drawnFmt = (record) => (!isPlainObject(record) ? {} : {
  ...(Number.isFinite(record.fontSize) && record.fontSize > 0 && { fontSize: record.fontSize }),
  ...(isHexColor(record.color) && { color: record.color }),
  ...Object.fromEntries(['bold', 'italic', 'underline'].filter((k) => record[k]).map((k) => [k, true])),
});

/** Runs as a line of a page shows their words (`collapse`), and in capitals if `upper`. */
export function shownRuns(runs, upper) {
  let open = true; // at the start, or after a space: another one is not shown
  const out = runs.map((r) => {
    let text = squeeze(r.text);
    if (open) text = text.replace(/^ /, '');
    if (text) open = text.endsWith(' ');
    return { ...r, text: upper ? text.toUpperCase() : text };
  }).filter((r) => r.text);
  if (out.length && open) out[out.length - 1] = { ...out.at(-1), text: out.at(-1).text.slice(0, -1) };
  return out.filter((r) => r.text);
}

/** Runs with the words changed to `text`: one paragraph still, whatever lines are typed in it. `caret` is retypeText's. */
export const retypeRuns = (runs, text, caret) => retypeText([{ runs }], text, caret)
  .flatMap((p, i) => (i ? [{ ...p.runs[0], text: `\n${p.runs[0].text}` }, ...p.runs.slice(1)] : p.runs));

/** What a slide has at a field's key. */
export const wordsAt = (slide, key) => key.split('.').reduce((value, k) => value?.[k], slide);

// A slide's formatting without what the gate refuses: it refuses the whole map for one bad entry, and a loaded deck may hold one.
export const soundFmt = (slide) => Object.fromEntries(Object.entries(isPlainObject(slide.fmt) ? slide.fmt : {}).filter(([key, record]) => isFormattableKey(key) && isFmtRecord(record)));
// A map with a field's record in the place of the one it has; a field with nothing to say has none.
function withRecord(fmt, key, record) {
  const { [key]: _, ...others } = fmt;
  return Object.keys(record).length ? { ...fmt, [key]: record } : others;
}

/**
 * A slide patch from someone typing in its fields, with the formatting of what they typed in: the runs take the new
 * words as formatted text does (retypeText). The same patch if no formatted field changes, or it has a `fmt` of its own.
 * `before` is what the field typed in showed, which one with no words of its own takes from elsewhere, and `typed` the
 * runs its edits left one by one, if they are known.
 */
export function retypeFmt(slide, patch, before, typed) {
  if (!patch || 'fmt' in patch || !isPlainObject(slide.fmt)) return patch;
  const next = { ...slide, ...patch };
  let fmt = soundFmt(slide), changed = false;
  for (const [key, record] of Object.entries(fmt)) {
    const was = wordsAt(slide, key), now = wordsAt(next, key);
    if (now === was || typeof now !== 'string') continue;
    const runs = fmtRuns(record, was == null || was === '' ? before ?? was : was);
    if (!runs) continue;
    fmt = withRecord(fmt, key, withFmtRuns(record, fmtRuns({ runs: typed }, now) ?? retypeRuns(runs, now)));
    changed = true;
  }
  return changed ? { ...patch, fmt } : patch;
}

/**
 * A slide after a write, without the runs of words the write replaced: whoever did not know of them left the old words
 * there to be read. The same goes for the cells of its table elements. Runs that came with a field left empty may spell what it shows in place of none (an undo brings them
 * back), and stay. `before` is the slide it was; the same slide if there are none.
 */
export function retireRuns(before, after) {
  const tables = Array.isArray(after.elements) && Array.isArray(before.elements) ? after.elements.map((el) => {
    const was = el?.type === 'table' && before.elements.find((e) => e?.id === el.id);
    return was ? withoutStale(was, el) : el;
  }) : [];
  const next = withoutStale(before, after);
  return tables.some((el, i) => el !== after.elements[i]) ? { ...next, elements: tables } : next;
}
function withoutStale(before, after) {
  if (!isPlainObject(after.fmt)) return after;
  const stale = Object.entries(after.fmt).filter(([key, record]) => {
    if (!isPlainObject(record) || !('runs' in record)) return false;
    const now = wordsAt(after, key);
    return now !== wordsAt(before, key) && !fmtRuns(record, now)
      && (shown(now) !== '' || jsonEqual(record, before.fmt?.[key]));
  });
  if (!stale.length) return after;
  return { ...after, fmt: stale.reduce((fmt, [key, { runs, ...whole }]) => withRecord(fmt, key, whole), after.fmt) };
}

// ---- Typing in a field as it is drawn ----

// A chart's or a roadmap's label is one of what is drawn, which has defaults for what the slide does not say: typing in
// one writes all of it. For any other field, nothing.
const modelOf = (slide, [root]) => (root === 'chart' ? { chart: chartData(slide) } : root === 'months' || root === 'lanes' ? roadmapModel(slide) : {});
const filled = (slide, path) => ({ ...slide, ...modelOf(slide, path) });

// The lists a field is in, by their lengths: with others, its place is another's.
const placeIn = (slide, path) => path.slice(0, -1).map((_, i) => wordsAt(slide, path.slice(0, i + 1).join('.'))?.length ?? null);
// The lists whose items a field is in, outermost first (a milestone's: the lanes, and its lane's items), each { list, i, leaf }:
// the item's place there, and what of the item the field is, or is in. (A cell's is its row.)
function itemsOf(slide, path) {
  const steps = path.flatMap((k, at) => (typeof k === 'number' ? [at] : [])).slice(0, path[0] === 'rows' ? 1 : undefined);
  return steps.map((at) => ({ list: wordsAt(slide, path.slice(0, at).join('.')), i: path[at], leaf: path[at + 1] }));
}

/**
 * What typing in a field of a slide starts from: { path, initial, paragraphs, record, plain, … }, the words it shows as one
 * formatted paragraph, over the `record` of what is set for the whole field. `field` is one of a compiled layout's
 * (slideLayouts.js): { path, words, closed }, or a table's cell (tableText.js), which shows its words `exact`, every space
 * of them, and nothing in place of none. A `plain` one cannot be formatted: a label of a chart or a roadmap.
 */
export function openField(given, { path, words, closed, exact }) {
  const slide = filled(given, path);
  const { runs: _, ...whole } = soundFmt(slide)[fmtKey(path)] ?? {};
  // (Runs spell the field's own words, which the page shows with their spaces run together, or those it shows in place of none.)
  const own = shown(wordsAt(slide, fmtKey(path)));
  const spelled = fmtRuns(slide.fmt?.[fmtKey(path)], own || words) ?? [{ text: words }];
  const seen = exact ? oneLineRuns(spelled) : shownRuns(spelled);
  const runs = seen.length ? seen : [{ text: '' }];
  // (A run holds no colour but one that is drawn, which a whole field's need not be.)
  const { color, ...others } = whole;
  const drawn = isHexColor(color) ? whole : others;
  const paragraphs = [{ runs: closed ? runs.map((r) => ({ ...drawn, ...r })) : runs }];
  return { path, paragraphs, initial: toPlain(paragraphs), record: closed ? {} : whole, closed: Boolean(closed), plain: !isFormattablePath(path), exact: Boolean(exact), layout: slide.layout, place: placeIn(slide, path), lists: itemsOf(slide, path).map(({ list }) => list) };
}

// How much of an item (or a row) another one has: the parts that are the same, blank ones aside but for the field's own.
function likeness(item, other, leaf) {
  if (leaf === undefined) return jsonEqual(item, other) ? 1 : 0;
  return Object.entries(item ?? {}).filter(([k, v]) => jsonEqual(v, other?.[k]) && (shown(v) || k === String(leaf))).length;
}

// Whether the item of a list at index i is the one that was there in `was`, by what it says, as items have no ids. It may
// have been edited; it is another one's place if one that is no longer at its own is as much like it.
function sameItem(was, now, i, leaf) {
  if (jsonEqual(was[i], now[i])) return true;
  const alike = likeness(was[i], now[i], leaf);
  return alike > 0 && !was.some((item, j) => !jsonEqual(item, now[j]) && !jsonEqual(item, was[i]) && likeness(item, now[i], leaf) >= alike);
}

// Whether a list has the entries it had, but for the one at index i. A table's cell is then the same one, whatever it says now,
// and so is a list around the field's own.
const othersSame = (was, now, i) => was.length === now?.length && was.every((item, j) => j === i || jsonEqual(item, now[j]));

/** Whether the field that typing was opened on is still there: in a list, that its item is, and any that one is in. */
export function hasField(given, open) {
  if (given.layout !== open.layout) return false;
  const slide = filled(given, open.path);
  if (!jsonEqual(placeIn(slide, open.path), open.place)) return false;
  return itemsOf(slide, open.path).every(({ list, i, leaf }, at, { length }) => {
    const was = open.lists[at];
    return !Array.isArray(was) || ((open.exact || at < length - 1) && othersSame(was, list, i)) || sameItem(was, list, i, leaf);
  });
}

/** The slide with what is typed in an open field in it, to be drawn. */
export function fieldSlide(given, { path, record, plain }, typed) {
  const slide = filled(given, path);
  return { ...slide, ...fieldPatch(slide, path, toPlain(typed)), fmt: plain ? given.fmt : withRecord(soundFmt(slide), fmtKey(path), withFmtRuns(record, typed[0].runs)) };
}

// A field's record with these runs, where what all of them have is the field's own: it stays when the words are changed
// by somebody who knows nothing of runs. Bold taken off stays with them, as the layout itself may set the field bold.
function settled(record, runs) {
  const whole = { ...record };
  let rest = normalizeParagraphs([{ runs }])[0].runs;
  if (!toPlain([{ runs: rest }])) return whole;
  for (const prop of Object.keys(FMT_PROP_OK)) {
    const value = rest[0][prop];
    if (prop === 'runs' || value === undefined || !rest.every((r) => r[prop] === value)) continue;
    if (value === false) delete whole[prop]; else whole[prop] = value;
    if (value !== false || prop !== 'bold') rest = rest.map(({ [prop]: _, ...r }) => r);
  }
  return withFmtRuns(whole, rest);
}

/**
 * The slide patch that writes what was typed in an open field (openField): `typed`, its paragraph now, and whether it was
 * `formatted` too. Null if nothing changed, or the slide has changed so that the field is not where it was. Formatting that
 * changed meanwhile stays, and takes the words that were typed, unless they were formatted.
 */
export function typedFieldPatch(given, { typed, formatted, ...open }) {
  if (jsonEqual(typed, open.paragraphs) || !hasField(given, open)) return null;
  const { path } = open, slide = filled(given, path);
  if (open.plain) return { ...modelOf(given, path), ...fieldPatch(slide, path, toPlain(typed)) };
  const key = fmtKey(path), text = toPlain(typed), stored = shown(wordsAt(slide, key));
  const fmt = soundFmt(slide), now = openField(slide, { path, words: stored || (open.exact ? '' : open.initial), closed: open.closed, exact: open.exact });
  const kept = formatted || (jsonEqual(now.paragraphs, open.paragraphs) && jsonEqual(now.record, open.record));
  const record = kept ? settled(open.record, typed[0].runs) : settled(now.record, retypeRuns(now.paragraphs[0].runs, text));
  const next = withRecord(fmt, key, record);
  return {
    // Runs count only while they spell the field's words.
    ...((text !== open.initial || ((stored || open.exact) && stored !== text)) && fieldPatch(slide, path, text)),
    ...(!jsonEqual(next, fmt) && { fmt: next }),
  };
}

// Remap a slide's index-keyed `fmt` when a per-item `collection` is reordered or
// an item is deleted, so formatting follows its item. `newOrder[newIndex] =
// oldIndex`; an old index absent from `newOrder` was deleted, so its keys are
// dropped. Only keys under `collection` (`items.0`, `items.0.t`, …) are rewritten
// — other collections and top-level fields pass through untouched. Splits the key
// like the gate's `isFormattableKey` ({collection}.{index}[.{leaf}]) and rejoins
// with the new index. Returns a new map (or the falsy input as-is).
export function remapCollectionFmt(fmt, collection, newOrder) {
  if (!fmt) return fmt;
  const out = {};
  for (const [key, val] of Object.entries(fmt)) {
    if (!isFmtRecord(val)) continue; // malformed value → drop (gate rejects the whole map)
    const [coll, idx, ...leaf] = key.split('.');
    if (coll !== collection) {
      if (isFormattableKey(key)) out[key] = val; // a valid other-collection / top-level key — preserve
      continue;
    }
    const newIdx = newOrder.indexOf(Number(idx)); // item's new position; -1 once deleted
    if (newIdx === -1) continue;
    const newKey = [collection, newIdx, ...leaf].join('.');
    if (isFormattableKey(newKey)) out[newKey] = val; // drop a malformed (e.g. bad-leaf) key
  }
  return out;
}

// Remap a table slide's 2D `fmt` when rows/columns are reordered or deleted:
// `columns.C` (header) and `rows.R.C` (cell). `rowOrder[newRow] = oldRow`,
// `colOrder[newCol] = oldCol`; an old index absent from its order was deleted, so
// its keys drop. A row op passes an identity `colOrder` (and vice-versa), so the
// untouched axis maps each index to itself. Because this REBUILDS the key, it
// matches only the exact `isFormattableKey` table shapes ({columns}.{i} /
// {rows}.{r}.{c}, index parts only) before remapping. A malformed key (extra
// segment, non-index part) is DROPPED — not "repaired" into a valid one (which
// would resurrect stale formatting), and not passed through (the gate's `isFmtMap`
// rejects the whole map if any key is unformattable, which would drop the valid
// remap with it). Valid non-table keys (a top-level field) pass through.
export function remapTableFmt(fmt, rowOrder, colOrder) {
  if (!fmt) return fmt;
  const out = {};
  for (const [key, val] of Object.entries(fmt)) {
    if (!isFmtRecord(val)) continue; // malformed value → drop (gate rejects the whole map)
    const parts = key.split('.');
    const [coll, a, b] = parts;
    if (coll === 'columns' && parts.length === 2 && isIndexStr(a)) {
      const nc = colOrder.indexOf(Number(a)); // columns.C
      if (nc !== -1) out[`columns.${nc}`] = val;
    } else if (coll === 'rows' && parts.length === 3 && isIndexStr(a) && isIndexStr(b)) {
      const nr = rowOrder.indexOf(Number(a)); // rows.R.C — remap both axes
      const nc = colOrder.indexOf(Number(b));
      if (nr !== -1 && nc !== -1) out[`rows.${nr}.${nc}`] = val;
    } else if (isFormattableKey(key)) {
      out[key] = val; // a valid non-table key (e.g. a top-level field) — preserve
    } // else: a malformed/unrenderable key — drop, keeping the output gate-valid
  }
  return out;
}

// Translate a formatting record into a CSS style object, emitting ONLY the props
// that are set. A toggle stored as `false` (or absent) contributes nothing, so
// un-bolding a field returns it to the template's baseline weight rather than
// forcing 400 — formatting is relative to the field, not absolute.
export function fmtStyle(fmt) {
  if (!fmt || typeof fmt !== 'object') return {}; // a string has a `bold` of its own: String.prototype.bold
  const style = {};
  if (fmt.bold) style.fontWeight = 700;
  if (fmt.italic) style.fontStyle = 'italic';
  if (fmt.underline) style.textDecoration = 'underline';
  // A bare number renders as px — matching the slide's fixed 1920×1080 px space
  // (a future PPTX consumer will need px→pt at the export boundary).
  if (fmt.fontSize != null) style.fontSize = fmt.fontSize;
  if (fmt.color != null) style.color = fmt.color;
  return style;
}
