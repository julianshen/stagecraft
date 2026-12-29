// Upgrade a deck written by an older version of the model to the current one.
// Pure and idempotent: anything already current comes back as the same object,
// so callers can normalize on every write without churning references (the
// sync loop compares decks by identity). Every way a deck enters the store —
// the persisted snapshot, PUT/POST bodies, MCP slide writes, AI patches —
// runs through here, so the renderer and exporter only ever see the current
// shape.
//
// Migrations:
// - A text element's ink moved from `fill` to `color` (A3), freeing `fill` to
//   mean the text box's own fill, as on every other shape. A `fill` without a
//   `color` is legacy ink and becomes the `color`. With both, the `fill` is a
//   box fill, which nothing renders or exports yet (F-TXT-2), so it's dropped —
//   matching the gate, which rejects a text `fill` until then.
// - A rich text element's `content` is the words its `paragraphs` hold (F-TXT-3),
//   whatever was written there, and paragraphs with nothing formatted are plain
//   text. Paragraphs that can't be read are left for the gate to refuse.
//
// A whole deck also has its elements completed (`completeElement`). A slide on its own does not: an AI patch is one, and
// the gate is to refuse what the model left out.
import { cssHex } from './color.js';
import { INK, SLIDE_W, lineSpacingOf } from './elements.js';
import { estimatedMetrics } from './estimatedMetrics.js';
import { isRichText, withParagraphs } from './richText.js';
import { shapeDef } from './shapes.js';

const SHAPE_FILL = cssHex('oklch(0.62 0.17 265)'); // what the HTML slide shows a shape without one in

function upgradeInk(el) {
  if (el.fill === undefined) return el;
  const { fill, ...rest } = el;
  return rest.color === undefined ? { ...rest, color: fill } : rest;
}

function deriveContent(el) {
  if (!isRichText(el)) return el;
  const next = withParagraphs(el, el.paragraphs);
  return next.paragraphs === el.paragraphs && next.content === el.content ? el : next;
}

const withWords = (el) => (typeof el.content === 'number' ? { ...el, content: String(el.content) } : el);

// The size of a text box or picture that lacks some: a text box goes to the slide's right edge, as tall as its lines; a
// picture is 16:9, and whole in it. (A shape without one shows nothing in HTML either.)
function sizeOf(el, x) {
  const w = Number.isFinite(el.w) ? el.w : null, h = Number.isFinite(el.h) ? el.h : null;
  if (w !== null && h !== null) return null;
  if (el.type === 'text') {
    const box = { ...el, content: typeof el.content === 'string' ? el.content : '', fontSize: el.fontSize > 0 ? el.fontSize : 48 };
    box.w = w ?? Math.max(SLIDE_W - x, box.fontSize);
    return { w: box.w, h: h ?? Math.round((estimatedMetrics.lineSizes(box).reduce((sum, size) => sum + size, 0) || box.fontSize) * lineSpacingOf(el)) };
  }
  if (el.type !== 'image') return null;
  return { w: w ?? (h === null ? 640 : (h * 16) / 9), h: h ?? ((w ?? 640) * 9) / 16, fit: el.fit ?? 'contain' };
}

function withBox(el) {
  const x = Number.isFinite(el.x) ? el.x : 0, y = Number.isFinite(el.y) ? el.y : 0;
  const size = sizeOf(el, x);
  return size || x !== el.x || y !== el.y ? { ...el, x, y, ...size } : el;
}

function withFill(el) {
  const def = shapeDef(el.type);
  return def && !el.fill ? { ...el, fill: def.line ? INK : SHAPE_FILL } : el;
}

/**
 * An element with what an agent or a host left out, which the HTML slide made do with and nothing else can: its box, a
 * shape's fill, and words given as a number. (A table with a box that cannot be drawn has one of its own: tableDisplay.)
 */
export function completeElement(el) {
  if (!el || typeof el !== 'object' || el.type === 'table') return el;
  return withBox(el.type === 'text' ? withWords(el) : withFill(el));
}

export function normalizeElement(el) {
  return el && typeof el === 'object' && el.type === 'text' ? deriveContent(upgradeInk(el)) : el;
}

function withElements(slide, change) {
  if (!slide || !Array.isArray(slide.elements)) return slide;
  const elements = slide.elements.map(change);
  return elements.some((el, i) => el !== slide.elements[i]) ? { ...slide, elements } : slide;
}

export const normalizeSlide = (slide) => withElements(slide, normalizeElement);
const completeSlide = (slide) => withElements(slide, (el) => completeElement(normalizeElement(el)));

export function normalizeDeck(deck) {
  if (!deck || !Array.isArray(deck.slides)) return deck;
  const slides = deck.slides.map(completeSlide);
  return slides.some((s, i) => s !== deck.slides[i]) ? { ...deck, slides } : deck;
}
