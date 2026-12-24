// The text measure cache (Phase K2, ADR 0001): officeview's measurer, memoised
// on everything a measurement depends on, so laying a slide out measures each
// word once. Real canvas metrics, so this runs in the chromium project.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createTextBodyMeasurer } from '../vendor/officeview/drawing/text-paint.ts';
import { canvasFont } from '../canvas/paint.js';
import { createMeasureCache, CONTEXT_SETTINGS } from './measureCache.js';
import textMetricsSource from '../vendor/officeview/core/text-metrics.ts?raw';

const context = () => document.createElement('canvas').getContext('2d');
const style = (extra = {}) => ({ fontSizePt: 24, fontFamily: 'Arial', ...extra });
// Every real measurement, wherever officeview makes it (its local identity canvas).
const countMeasures = () => vi.spyOn(CanvasRenderingContext2D.prototype, 'measureText');

afterEach(() => vi.restoreAllMocks());

describe('createMeasureCache', () => {
  it('returns exactly what the uncached measurer returns', () => {
    const ctx = context(), measure = createMeasureCache().measurer(ctx, canvasFont), plain = createTextBodyMeasurer(ctx, canvasFont);
    for (const [text, s] of [['quarterly', style()], ['revenue', style({ bold: true })], ['grew', style({ italic: true, fontSizePt: 11 })], ['ﺍﻟﻌﺮﺑﻴﺔ', style({ characterSpacingPt: 2 })], ['spaced', style({ characterSpacingPt: 3 })]]) {
      expect(measure(text, s)).toEqual(plain(text, s));
      expect(measure(text, s)).toEqual(plain(text, s)); // and again, from the cache
    }
  });

  it('measures a repeated word once, across measurers sharing the cache', () => {
    const cache = createMeasureCache(), spy = countMeasures();
    cache.measurer(context(), canvasFont)('roadmap', style());
    const first = spy.mock.calls.length;
    expect(first).toBeGreaterThan(0);
    cache.measurer(context(), canvasFont)('roadmap', style());
    cache.measurer(context(), canvasFont)('roadmap', { ...style() }); // an equal style, not the same object
    expect(spy.mock.calls.length).toBe(first);
    expect(cache.stats()).toMatchObject({ hits: 2, misses: 1, entries: 1 });
  });

  it('keys on every input a measurement depends on', () => {
    const cache = createMeasureCache(), ctx = context(), measure = cache.measurer(ctx, canvasFont);
    const base = measure('margins', style());
    expect(measure('margins', style({ bold: true })).width).not.toBe(base.width);
    expect(measure('margins', style({ fontSizePt: 48 })).width).not.toBe(base.width);
    expect(measure('margins', style({ fontFamily: 'Courier New' })).width).not.toBe(base.width);
    expect(measure('margins', style({ characterSpacingPt: 4 })).width).not.toBe(base.width);
    measure('margins', style({ language: 'ja-JP' }));
    measure('margins', style()); // the original again: a hit
    expect(cache.stats()).toMatchObject({ misses: 6, hits: 1 });
  });

  it('keys on the context\'s own text settings, and its canvas\'s inherited language', () => {
    const cache = createMeasureCache(), spaced = context(), plain = context();
    spaced.wordSpacing = '20px';
    const wide = cache.measurer(spaced, canvasFont)('held steady', style());
    const narrow = cache.measurer(plain, canvasFont)('held steady', style());
    expect(wide.width).toBeGreaterThan(narrow.width);
    const holder = document.createElement('div');
    holder.lang = 'ja';
    const japanese = document.createElement('canvas');
    holder.append(japanese);
    cache.measurer(japanese.getContext('2d'), canvasFont)('held steady', style());
    expect(cache.stats().misses).toBe(3);
  });

  it('measures afresh after clear() (a new font epoch: metrics taken with a fallback face are dropped)', () => {
    const cache = createMeasureCache(), spy = countMeasures();
    cache.measurer(context(), canvasFont)('shipped', style());
    const first = spy.mock.calls.length;
    cache.clear();
    expect(cache.stats().entries).toBe(0);
    cache.measurer(context(), canvasFont)('shipped', style());
    expect(spy.mock.calls.length).toBeGreaterThan(first);
    expect(cache.stats()).toMatchObject({ entries: 1, misses: 2 });
  });

  it('copies the same context settings officeview\'s measuring canvas does (guards a re-sync)', () => {
    const copied = textMetricsSource.match(/for \(const name of \[([^\]]*)\]\)/)[1].match(/'([^']+)'/g).map((q) => q.slice(1, -1));
    // lang and letterSpacing are written per run by officeview's settings step, and keyed from the run.
    expect(copied.filter((name) => name !== 'lang' && name !== 'letterSpacing').sort()).toEqual([...CONTEXT_SETTINGS].sort());
  });

  it('holds at most `limit` entries, dropping the least recently used', () => {
    const cache = createMeasureCache({ limit: 2 }), measure = cache.measurer(context(), canvasFont), spy = countMeasures();
    measure('a', style()); measure('b', style({ bold: true }));
    measure('a', style()); // a is now the most recent
    measure('c', style()); // drops b
    expect(cache.stats().entries).toBe(2);
    const n = spy.mock.calls.length;
    measure('a', style()); measure('c', style());
    expect(spy.mock.calls.length).toBe(n); // still cached
    measure('b', style({ bold: true }));
    expect(spy.mock.calls.length).toBeGreaterThan(n); // dropped
  });

  it('drops the least recently used word across fonts, not the oldest word of the least recent font', () => {
    const cache = createMeasureCache({ limit: 3 }), measure = cache.measurer(context(), canvasFont), spy = countMeasures();
    measure('a1', style()); measure('a2', style()); // body text, long ago
    measure('x', style({ bold: true })); // a heading word, just now
    measure('a3', style()); // full: drops a1, not x
    const n = spy.mock.calls.length;
    measure('x', style({ bold: true }));
    expect(spy.mock.calls.length).toBe(n);
    measure('a1', style());
    expect(spy.mock.calls.length).toBeGreaterThan(n);
  });

  it('also bounds the text it holds: long strings (a line\'s growing prefixes) evict by characters', () => {
    // Strings long enough that each key's style prefix (~100 characters) doesn't matter.
    const cache = createMeasureCache({ limit: 100, maxChars: 5000 }), measure = cache.measurer(context(), canvasFont), spy = countMeasures();
    const first = 'a'.repeat(3000), second = 'b'.repeat(3000);
    measure(first, style());
    measure(second, style()); // together over 5000, so the first goes
    expect(cache.stats()).toMatchObject({ entries: 1 });
    const n = spy.mock.calls.length;
    measure(second, style());
    expect(spy.mock.calls.length).toBe(n);
    measure('c'.repeat(6000), style());
    expect(cache.stats().entries).toBe(0); // never held: it alone exceeds the budget
  });

  it('counts the whole key against the character budget, so a long font family cannot slip past it', () => {
    const cache = createMeasureCache({ limit: 100, maxChars: 500 }), measure = cache.measurer(context(), canvasFont);
    measure('x', style({ fontFamily: 'F'.repeat(600) }));
    expect(cache.stats().entries).toBe(0);
  });

  it('rejects a limit that is not a positive integer', () => {
    expect(() => createMeasureCache({ limit: 0 })).toThrow(/limit/);
    expect(() => createMeasureCache({ limit: 1.5 })).toThrow(/limit/);
    expect(() => createMeasureCache({ maxChars: 0 })).toThrow(/limit/);
  });

  it('hands out metrics that cannot be changed under the cache', () => {
    const measure = createMeasureCache().measurer(context(), canvasFont);
    expect(Object.isFrozen(measure('on time', style()))).toBe(true);
  });
});
