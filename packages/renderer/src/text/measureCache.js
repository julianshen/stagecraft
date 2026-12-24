// The text measure cache (Phase K2, ADR 0001). Laying text out is dominated by
// measureText: officeview measures every word, and every candidate break,
// through a canvas. A slide repeats words heavily, and its boxes are laid out
// again when they resize or fonts arrive, so a measurer memoised on everything
// a measurement depends on makes a cold slide several times cheaper.
//
// A measurement depends on:
// - the font shorthand the measurer sets (style, family stack, size);
// - the run's language and tracking;
// - the context's other text settings, which officeview copies onto its
//   identity measuring canvas (direction, kerning, word spacing, …);
// - the language the canvas inherits from its element when the run has none;
// - and the text itself.
// Faces change when fonts load: the owner calls `clear()` at each font epoch.
import { createTextBodyMeasurer, fontShorthand } from '../vendor/officeview/drawing/text-paint.ts';
import { inheritedCanvasLang } from '../vendor/officeview/core/text-metrics.ts';

// The settings officeview's local measurer copies from the context, besides the
// font, lang and letterSpacing its own settings step writes from the run.
// `measureCache.paint.test.js` checks this list against the vendored source.
export const CONTEXT_SETTINGS = ['direction', 'fontKerning', 'fontStretch', 'fontVariantCaps', 'wordSpacing', 'textRendering'];
const SEP = '\u0000';

/**
 * A bounded cache of text metrics, shared by every layout made with its
 * measurers. `measurer(ctx, resolveFont)` is a drop-in for officeview's
 * `createTextBodyMeasurer(ctx, resolveFont)`. Metrics are grouped by
 * everything but the text (one map per font and settings); at most `limit`
 * are kept, the least recently used dropped first.
 */
export function createMeasureCache({ limit = 20_000 } = {}) {
  if (!Number.isInteger(limit) || limit < 1) throw new Error('measure cache limit must be a positive integer');
  const groups = new Map(); // style key → Map(text → metrics); both in recency order, oldest first
  let size = 0, hits = 0, misses = 0;

  const clear = () => { groups.clear(); size = 0; };

  function evictOldest() {
    const [key, oldest] = groups.entries().next().value;
    oldest.delete(oldest.keys().next().value);
    if (!oldest.size) groups.delete(key);
    size--;
  }

  function measurer(ctx, resolveFont) {
    const measure = createTextBodyMeasurer(ctx, resolveFont);
    // Fixed for a layout: officeview writes only font, lang and letterSpacing while measuring.
    const inherited = inheritedCanvasLang(ctx.canvas) ?? '';
    const settings = CONTEXT_SETTINGS.map((name) => ctx[name] ?? '').join(SEP);
    const keys = new WeakMap(); // a layout passes each run's style object for all its words
    const styleKey = (style) => {
      let key = keys.get(style);
      if (key === undefined) {
        key = [fontShorthand(style, resolveFont), style.language ?? inherited, style.characterSpacingPt ?? 0, settings].join(SEP);
        keys.set(style, key);
      }
      return key;
    };
    return (text, style) => {
      const key = styleKey(style);
      let group = groups.get(key);
      if (group) groups.delete(key);
      else group = new Map();
      groups.set(key, group);
      let metrics = group.get(text);
      if (metrics) {
        hits++;
        group.delete(text);
      } else {
        misses++;
        size++;
        metrics = Object.freeze(measure(text, style));
      }
      group.set(text, metrics);
      if (size > limit) evictOldest();
      return metrics;
    };
  }

  return {
    measurer,
    clear,
    stats: () => ({ entries: size, hits, misses }),
  };
}
