// Rich text (F-TXT-3): a text element's `paragraphs`, each a list of runs with a style of their own. Pure.
//
//   paragraphs: [{ runs: [{ text, ...run style }], ...paragraph properties }]
//
// The element's own type fields (fontSize, color, align, …) are the defaults that runs and paragraphs override, as in
// PowerPoint. `content` holds the same words with no formatting, a line per paragraph: `normalizeElement` writes it
// from the paragraphs, so what reads only `content` (search, the outline, a label) is right without knowing runs.
// A text element with nothing formatted has no `paragraphs` at all.
//
// A position is { p, o }: a paragraph, and an offset in its text (UTF-16, as a string's). A range is
// { start, end }, in either order. An operation gives back new paragraphs and leaves those it was given alone.
import { isHexColor, toHex } from './color.js';
import { INK } from './elements.js';
import { jsonEqual } from './jsonEqual.js';

const FONT_SIZE = 48; // a text box's with none of its own

const isBool = (v) => typeof v === 'boolean';
const isPositive = (v) => Number.isFinite(v) && v > 0;
const isNonNegative = (v) => Number.isFinite(v) && v >= 0;
const isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
// Every key known (and its own, so a parsed `__proto__` is refused) and of its type.
const fits = (record, fields) => isRecord(record) && Object.entries(record).every(([k, v]) => has(fields, k) && fields[k](v));

export const MAX_LEVEL = 8;

// ---- Bullets ----
const letters = (n) => {
  let s = '';
  for (let i = n; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(97 + ((i - 1) % 26)) + s;
  return s;
};
const ROMAN = [['m', 1000], ['cm', 900], ['d', 500], ['cd', 400], ['c', 100], ['xc', 90], ['l', 50], ['xl', 40], ['x', 10], ['ix', 9], ['v', 5], ['iv', 4], ['i', 1]];
const roman = (n) => {
  let s = '', left = n;
  for (const [sign, value] of ROMAN) while (left >= value) { s += sign; left -= value; }
  return s;
};
// The number schemes, by their PowerPoint names: a way of counting, and what stands round the number.
const upper = (count) => (n) => count(n).toUpperCase();
const COUNTS = { arabic: String, alphaLc: letters, alphaUc: upper(letters), romanLc: roman, romanUc: upper(roman) };
const AROUND = { Period: (s) => `${s}.`, ParenR: (s) => `${s})`, ParenBoth: (s) => `(${s})` };
const SCHEMES = { arabicPlain: String, ...Object.fromEntries(Object.entries(COUNTS).flatMap(([name, count]) => (
  Object.entries(AROUND).map(([end, around]) => [name + end, (n) => around(count(n))])))) };
/** Whether numbers can be counted this way. */
export const isNumberScheme = (v) => typeof v === 'string' && has(SCHEMES, v);
/** Whether a numbered list can start at this. */
export const isListStart = (v) => Number.isInteger(v) && v >= 1 && v <= 32767;
const BULLET_FIELDS = {
  kind: (v) => v === 'none' || v === 'char' || v === 'number',
  char: (v) => typeof v === 'string' && v.length > 0,
  scheme: isNumberScheme,
  startAt: isListStart,
};
const hasBullet = (paragraph) => paragraph.bullet !== undefined && paragraph.bullet.kind !== 'none';

// ---- The shape ----
const isStr = (v) => typeof v === 'string';
/** The type fields a text element has for all of its text and a run or a paragraph for its own, checked alike on each. */
export const RUN_TYPE = Object.freeze({
  bold: isBool, italic: isBool, underline: isBool, color: isHexColor,
  fontSize: isPositive, fontFamily: isStr, letterSpacing: Number.isFinite,
});
export const PARAGRAPH_TYPE = Object.freeze({
  align: (v) => v === 'left' || v === 'center' || v === 'right', lineSpacing: isPositive,
});
const RUN_FIELDS = {
  ...RUN_TYPE, text: isStr,
  strike: isBool, highlight: isHexColor, baseline: (v) => v === 'super' || v === 'sub',
};
const PARAGRAPH_FIELDS = {
  ...PARAGRAPH_TYPE,
  runs: (v) => Array.isArray(v) && v.length > 0 && v.every(isRun),
  level: (v) => Number.isInteger(v) && v >= 0 && v <= MAX_LEVEL,
  bullet: (v) => fits(v, BULLET_FIELDS) && has(v, 'kind'),
  indent: isNonNegative, hanging: isNonNegative,
  spaceBefore: isNonNegative, spaceAfter: isNonNegative,
};
const isRun = (v) => fits(v, RUN_FIELDS) && has(v, 'text');

/** Whether `v` is a text element's `paragraphs`: at least one, of at least one run each, with no unknown field. */
export const isParagraphs = (v) => Array.isArray(v) && v.length > 0 && v.every((p) => fits(p, PARAGRAPH_FIELDS) && has(p, 'runs'));

/** Whether an element is a text box with readable paragraphs; without, it shows its plain `content`. */
export const isRichText = (el) => el?.type === 'text' && isParagraphs(el.paragraphs);

const textOf = (paragraph) => paragraph.runs.map((r) => r.text).join('');

/** A text element's paragraphs: its own, or its plain content's lines as unformatted ones. */
export const paragraphsOf = (el) => (isRichText(el) ? el.paragraphs : (isStr(el.content) ? el.content : '').split(/\r\n?|\n/).map((text) => ({ runs: [{ text }] })));

/** The same with every line break as a text field has it, so that a place in one is the same place in the other (retypeText). */
export const fieldParagraphs = (el) => paragraphsOf(el).map((p) => (
  p.runs.some((r) => r.text.includes('\r')) ? { ...p, runs: p.runs.map((r) => ({ ...r, text: r.text.replace(/\r\n?/g, '\n') })) } : p));

/** How long each paragraph's text is. */
export const paragraphLengths = (paragraphs) => paragraphs.map((p) => textOf(p).length);

/** The words alone, a line per paragraph. */
export const toPlain = (paragraphs) => paragraphs.map(textOf).join('\n');

const styleOf = ({ text, ...style }) => style;

function normalizeRuns(runs) {
  const out = [];
  for (const r of runs) {
    if (!r.text) continue;
    const last = out.at(-1);
    if (last && jsonEqual(styleOf(last), styleOf(r))) out[out.length - 1] = { ...last, text: last.text + r.text };
    else out.push(r);
  }
  if (!out.length) out.push(runs[0]); // an empty paragraph keeps the style it is typed in
  return out.length === runs.length ? runs : out;
}

/** Neighbouring runs of one style as one, and no empty runs but an empty paragraph's one. The same array if it is so already. */
export function normalizeParagraphs(paragraphs) {
  const next = paragraphs.map((p) => { const runs = normalizeRuns(p.runs); return runs === p.runs ? p : { ...p, runs }; });
  return next.some((p, i) => p !== paragraphs[i]) ? next : paragraphs;
}

const isUnformatted = (paragraphs) => paragraphs.every((p) => Object.keys(p).length === 1 && p.runs.every((r) => Object.keys(r).length === 1));

/** A text element with these paragraphs and the words they hold; a plain one if nothing in them is formatted. */
export function withParagraphs(el, paragraphs) {
  const { paragraphs: _, ...plain } = el;
  const next = normalizeParagraphs(paragraphs);
  return { ...plain, content: toPlain(next), ...(!isUnformatted(next) && { paragraphs: next }) };
}

// A record with a patch laid over it, where undefined takes a property off.
const patched = (record, patch) => Object.fromEntries(Object.entries({ ...record, ...patch }).filter(([, v]) => v !== undefined));

/** A text element with type fields set for all of its text: no run or paragraph keeps its own value of them. */
export function setBoxStyle(el, patch) {
  const next = { ...el, ...patch };
  if (!isRichText(el)) return next;
  const cleared = Object.fromEntries(Object.keys(patch).map((k) => [k, undefined]));
  return withParagraphs(next, el.paragraphs.map(({ runs, ...props }) => ({ ...patched(props, cleared), runs: runs.map((r) => patched(r, cleared)) })));
}

/**
 * A slide patch with the words that were written to the `content` of formatted text alone. `content` is written from
 * the paragraphs, so a caller that does not know them (an agent, an older client) and sends them back as they were would
 * have its new words undone: such an element is plain text from here on. `slides` are the deck's before the patch, which
 * may be to a copy of one of them; `slideId` is the slide it is to. An element is held to the one it was: that of its id on
 * its slide, or else on any slide, or else, without its id, to every one there is.
 */
export function withTextEdits(slides, patch, slideId = patch?.id) {
  if (!Array.isArray(patch?.elements) || !Array.isArray(slides)) return patch;
  const elementsOf = (s) => (Array.isArray(s?.elements) ? s.elements.filter(Boolean) : []);
  const stored = slides.flatMap(elementsOf), own = slides.filter((s) => s?.id === slideId).flatMap(elementsOf);
  const elements = patch.elements.map((el) => {
    if (!isRichText(el) || !isStr(el.content) || el.content === toPlain(el.paragraphs)) return el;
    const before = [own, stored].map((list) => list.filter((e) => e.id === el.id)).find((list) => list.length) ?? stored;
    // Its paragraphs are as they were, and its content is not.
    if (!before.some((e) => jsonEqual(e.paragraphs, el.paragraphs)) || before.some((e) => e.content === el.content)) return el;
    const { paragraphs, ...plain } = el;
    return plain;
  });
  return elements.some((el, i) => el !== patch.elements[i]) ? { ...patch, elements } : patch;
}

// ---- What is drawn ----
/** Each paragraph's bullet or number, or null. Numbers count on at a level until something else at it, or above it, breaks the list. */
export function bulletLabels(paragraphs) {
  const counts = []; // by level: the list being counted there
  return paragraphs.map((p) => {
    const level = p.level ?? 0;
    if (!textOf(p)) { // PowerPoint neither marks nor counts an empty paragraph, but one said not to be numbered ends the list
      if (p.bullet && p.bullet.kind !== 'number') counts[level] = null;
      return null;
    }
    counts.length = Math.min(counts.length, level + 1);
    const { kind, char = '•', scheme = 'arabicPeriod', startAt = 1 } = p.bullet ?? {};
    if (kind !== 'number') { counts[level] = null; return kind === 'char' ? char : null; }
    const list = counts[level];
    const n = list && list.scheme === scheme && list.startAt === startAt ? list.n + 1 : startAt;
    counts[level] = { scheme, startAt, n };
    return SCHEMES[scheme](n);
  });
}

// A superscript or subscript: its size, and how far it is raised, in ems of the type it is set in.
const SCRIPT_SIZE = 2 / 3;
const RAISE = { super: 0.3, sub: -0.25 };
const LEVEL_INDENT = 60; // slide px a level sets its text in by
const HANGING = { char: 1, number: 1.8 }; // the room for a bullet, in ems of the text it stands before
const LABEL_GAP = 0.25; // and what is kept between a wider one and that text

/**
 * A text element's paragraphs as they are drawn, formatted or not: `runs`, each a text element's type
 * fields (the box's, with the run's own over them), its `text`, and how far it is raised off the line (`raise`: a
 * superscript or subscript, whose `fontSize` is already the smaller one); `size`, the smallest type in it; `align` and `lineSpacing`; `left`, where its lines
 * start in the box, and `firstLine`, how far from there the first one does; `label`, its bullet, which starts
 * `hanging` before the first line, whose text starts `gap` after it at the least; and the space `before` and `after` it. Lengths are slide px.
 */
export function textParagraphs(el) {
  const paragraphs = paragraphsOf(el);
  const { paragraphs: _, content, x, y, w, h, ...box } = el;
  const labels = bulletLabels(paragraphs);
  return paragraphs.map((p, i) => {
    const sizes = p.runs.map((r) => r.fontSize ?? box.fontSize ?? FONT_SIZE);
    const runs = p.runs.map((r, k) => ({
      ...box, ...r, fontSize: sizes[k] * (r.baseline ? SCRIPT_SIZE : 1), raise: r.baseline ? RAISE[r.baseline] * sizes[k] : 0,
    }));
    const bullet = hasBullet(p);
    const hanging = p.hanging ?? (bullet ? HANGING[p.bullet.kind] * sizes[0] : 0);
    return {
      runs,
      size: sizes.reduce((a, b) => Math.min(a, b)),
      align: p.align ?? box.align,
      lineSpacing: p.lineSpacing ?? box.lineSpacing,
      left: Math.max(p.indent ?? (p.level ?? 0) * LEVEL_INDENT + hanging, hanging), // no line, nor its bullet, starts outside the box
      firstLine: bullet ? 0 : -hanging,
      hanging,
      label: labels[i],
      gap: LABEL_GAP * runs[0].fontSize,
      before: i ? p.spaceBefore ?? 0 : 0,
      after: i < paragraphs.length - 1 ? p.spaceAfter ?? 0 : 0,
    };
  });
}

// ---- Editing ----
const clamp = (v, max) => Math.max(0, Math.min(v, max));
function place(paragraphs, { p, o }) {
  if (p < 0) return { p: 0, o: 0 };
  const last = paragraphs.length - 1;
  return p > last ? { p: last, o: textOf(paragraphs[last]).length } : { p, o: clamp(o, textOf(paragraphs[p]).length) };
}
function ordered(paragraphs, { start, end }) {
  const a = place(paragraphs, start), b = place(paragraphs, end);
  return a.p < b.p || (a.p === b.p && a.o <= b.o) ? [a, b] : [b, a];
}

// The part of the runs between two offsets.
/** The runs of a stretch of their text. */
export function sliceRuns(runs, from, to = Infinity) {
  let start = 0;
  return runs.flatMap((r) => {
    const text = r.text.slice(Math.max(0, from - start), Math.max(0, to - start));
    start += r.text.length;
    return text ? [{ ...r, text }] : [];
  });
}

// The style typing takes at an offset: the character's before it, or the first one's at the start.
function styleAt(paragraph, o) {
  let end = 0;
  return styleOf(paragraph.runs.find((r) => { end += r.text.length; return end >= Math.max(o, 1); }) ?? paragraph.runs.at(-1));
}

const withRuns = (paragraph, runs) => ({ ...paragraph, runs: normalizeRuns(runs) });
const splice = (paragraphs, from, count, ...next) => [...paragraphs.slice(0, from), ...next, ...paragraphs.slice(from + count)];

/** Types `text` at a position, in `style` or that of the text before it; each line break starts a paragraph. Gives { paragraphs, at }, `at` after the text. */
export function insertText(paragraphs, position, text, style) {
  const { p, o } = place(paragraphs, position);
  const paragraph = paragraphs[p], typed = style ?? styleAt(paragraph, o);
  const lines = text.split(/\r\n|\r|\n/), last = lines.length - 1;
  const next = lines.map((line, i) => withRuns(paragraph, [
    ...(i === 0 ? sliceRuns(paragraph.runs, 0, o) : []),
    { ...typed, text: line },
    ...(i === last ? sliceRuns(paragraph.runs, o) : []),
  ]));
  return { paragraphs: splice(paragraphs, p, 1, ...next), at: { p: p + last, o: (last ? 0 : o) + lines[last].length } };
}

/** Starts a new paragraph at a position, like the one it was in. */
export const splitParagraph = (paragraphs, position) => insertText(paragraphs, position, '\n');

/** Deletes a range, joining the paragraphs at its ends into one like the first, or like the last if that alone has text left. Gives { paragraphs, at }. */
export function deleteRange(paragraphs, range) {
  const [start, end] = ordered(paragraphs, range);
  const first = paragraphs[start.p], last = paragraphs[end.p];
  const runs = [
    ...sliceRuns(first.runs, 0, start.o),
    { ...styleAt(first, start.o), text: '' }, // what is typed in the paragraph if no text is left
    ...sliceRuns(last.runs, end.o),
  ];
  const like = start.o === 0 && end.o < textOf(last).length ? last : first;
  return { paragraphs: splice(paragraphs, start.p, end.p - start.p + 1, withRuns(like, runs)), at: start };
}

/** A place in the plain words (toPlain), as a position. A break can also stand inside a run. */
export function positionAt(paragraphs, offset) {
  let p = 0, o = offset;
  for (; p < paragraphs.length - 1; p += 1) {
    const { length } = textOf(paragraphs[p]);
    if (o <= length) break;
    o -= length + 1;
  }
  return { p, o };
}

function sharedStart(a, b, most) {
  let n = 0;
  while (n < most && a[n] === b[n]) n += 1;
  return n > 0 && /[\uD800-\uDBFF]/.test(b[n - 1]) ? n - 1 : n; // not half an emoji
}
function sharedEnd(a, b, most) {
  let n = 0;
  while (n < most && a[a.length - 1 - n] === b[b.length - 1 - n]) n += 1;
  return n > 0 && /[\uDC00-\uDFFF]/.test(b[b.length - n]) ? n - 1 : n;
}

/**
 * The paragraphs (fieldParagraphs) with their words changed to `text`, as a field that holds the plain words (toPlain) gives them after
 * an edit; `caret` is the field's caret then, which tells a letter typed before one like it from one typed after. Only
 * what changed is touched: what replaces a text takes the style of its first character, and what is typed that of the
 * text before it.
 */
export function retypeText(paragraphs, text, caret = text.length) {
  const before = toPlain(paragraphs);
  if (before === text) return paragraphs;
  const shorter = Math.min(before.length, text.length);
  const change = (tail) => ({ tail, start: sharedStart(before, text, shorter - tail) });
  const least = change(sharedEnd(before, text, shorter - sharedStart(before, text, shorter)));
  const typed = before.endsWith(text.slice(caret)) && text.length - caret <= shorter ? change(text.length - caret) : least;
  const { start, tail } = typed.start + typed.tail >= least.start + least.tail ? typed : least;
  const from = positionAt(paragraphs, start), to = positionAt(paragraphs, before.length - tail);
  const replaced = start < before.length - tail && from.o < textOf(paragraphs[from.p]).length ? styleAt(paragraphs[from.p], from.o + 1) : undefined;
  const rest = deleteRange(paragraphs, { start: from, end: to }).paragraphs;
  const words = text.slice(start, text.length - tail);
  return words ? insertText(rest, from, words, replaced).paragraphs : rest;
}

/** Lays a run style over a range's text (undefined takes a property off): a patch, or what gives a run's. A caret has no text to style. */
export function applyRunStyle(paragraphs, range, patch) {
  const [start, end] = ordered(paragraphs, range);
  if (start.p === end.p && start.o === end.o) return paragraphs;
  return paragraphs.map((paragraph, i) => {
    if (i < start.p || i > end.p) return paragraph;
    const { runs } = paragraph;
    const restyle = (r) => patched(r, typeof patch === 'function' ? patch(r) : patch);
    if (!textOf(paragraph)) return withRuns(paragraph, runs.map(restyle));
    const from = i === start.p ? start.o : 0, to = i === end.p ? end.o : Infinity;
    return withRuns(paragraph, [...sliceRuns(runs, 0, from), ...sliceRuns(runs, from, to).map(restyle), ...sliceRuns(runs, to)]);
  });
}

// The type of a text element's run, as far as the format bar goes: the element's own, or the usual, under the run's.
const USUAL = { bold: false, italic: false, underline: false, fontSize: FONT_SIZE, color: INK };
const typeIn = (el, run) => Object.fromEntries(Object.entries(USUAL).map(([k, usual]) => [k, run[k] ?? el[k] ?? usual]));
// Whether two values of a style are one: a colour can be written in several ways.
const sameValue = (a, b) => a === b || (isHexColor(a) && isHexColor(b) && toHex(a) === toHex(b));

/**
 * What a range of an element's text has in common: { bold, italic, underline, fontSize, color }, each undefined where the
 * text differs in it. For a caret, or line breaks alone, what would be typed there.
 */
export function rangeStyle(el, paragraphs, range) {
  const [start, end] = ordered(paragraphs, range);
  const runs = paragraphs.slice(start.p, end.p + 1).flatMap((paragraph, i, all) => (
    sliceRuns(paragraph.runs, i === 0 ? start.o : 0, i === all.length - 1 ? end.o : Infinity)));
  const [first, ...others] = (runs.length ? runs : [styleAt(paragraphs[start.p], start.o)]).map((r) => typeIn(el, r));
  return Object.fromEntries(Object.entries(first).map(([k, v]) => [k, others.every((r) => sameValue(r[k], v)) ? v : undefined]));
}

/** The same of all of it. */
export const styleOfAll = (el, paragraphs) => rangeStyle(el, paragraphs, { start: { p: 0, o: 0 }, end: { p: paragraphs.length - 1, o: Infinity } });

/** Formats a range of an element's text: `change` gives a patch of the above from what a run has. What the element has already is left to it. */
export const styleRange = (el, paragraphs, range, change) => applyRunStyle(paragraphs, range, patchOver(el, change));
/** The same for all of it, one with no words yet too: what is typed in it has the formatting. */
export function styleAll(el, paragraphs, change) {
  const patch = patchOver(el, change);
  return paragraphs.map((p) => withRuns(p, p.runs.map((r) => patched(r, patch(r)))));
}
function patchOver(el, change) {
  const usual = typeIn(el, {});
  return (r) => Object.fromEntries(Object.entries(change(typeIn(el, r))).map(([k, v]) => [k, sameValue(v, usual[k]) ? undefined : v]));
}

// The paragraphs a range touches, changed.
function changeParagraphs(paragraphs, range, change) {
  const [start, end] = ordered(paragraphs, range);
  return paragraphs.map((p, i) => (i < start.p || i > end.p ? p : change(p)));
}

/** Lays properties over the paragraphs a range touches (undefined takes one off). */
export const setParagraphProps = (paragraphs, range, patch) => changeParagraphs(paragraphs, range, (p) => patched(p, patch));

/** Gives the paragraphs a range touches this bullet, or none if all of them have one of its kind. */
export function toggleBullets(paragraphs, range, bullet = { kind: 'char' }) {
  const [start, end] = ordered(paragraphs, range);
  const all = paragraphs.slice(start.p, end.p + 1).every((p) => p.bullet?.kind === bullet.kind);
  return setParagraphProps(paragraphs, range, { bullet: all ? undefined : bullet });
}

/** Moves the paragraphs a range touches in (`by` 1) or out (-1) a level. */
export const shiftLevel = (paragraphs, range, by) => changeParagraphs(paragraphs, range,
  (p) => patched(p, { level: clamp((p.level ?? 0) + by, MAX_LEVEL) || undefined }));
