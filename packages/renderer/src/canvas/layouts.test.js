// The layout compilers' rules, with fake text metrics (tests/helpers/fakeTextMetrics.js). Where each block lands
// against the DOM renderer is pinned in headless Chromium by tests/layout-scene.browser.test.jsx.
import { describe, it, expect } from 'vitest';
import { layoutElements, layoutBackground, COMPILED_LAYOUTS } from './layouts.js';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';
import { isValidElement } from '@stagecraft/core/lib/deckUtils.js';
import { fakeMetrics as metrics } from '../../../../tests/helpers/fakeTextMetrics.js';

const deck = { title: 'Deck', author: 'Ada', subtitle: 'Sub' };
const context = { deck, sectionName: 'Intro', num: 3, total: 12 };
const compile = (slide, ctx = context) => layoutElements({ id: 's', ...slide }, ctx, metrics);
const texts = (els) => els.filter((el) => el.type === 'text');
const byContent = (els, content) => els.find((el) => el.content === content);

describe('layoutElements', () => {
  it('compiles nothing for a layout it does not cover, or for no slide', () => {
    for (const layout of ['kpi', 'chart', 'blank', 'nope']) expect(compile({ layout })).toEqual([]);
    expect(layoutElements(undefined, context, metrics)).toEqual([]);
  });

  it('turns every sample slide of a compiled layout into valid elements with their own ids', () => {
    const slides = SAMPLE_DECK.slides.filter((s) => COMPILED_LAYOUTS.has(s.layout));
    expect(new Set(slides.map((s) => s.layout))).toEqual(COMPILED_LAYOUTS);
    for (const slide of slides) {
      const els = layoutElements(slide, { deck: SAMPLE_DECK, num: 1, total: 2 }, metrics);
      expect(els.length).toBeGreaterThan(0);
      for (const el of els) expect(isValidElement(el), JSON.stringify(el)).toBe(true);
      expect(new Set(els.map((el) => el.id)).size).toBe(els.length);
      expect(els.every((el) => el.id.startsWith(`${slide.id}-layout-`))).toBe(true);
    }
  });

  it('applies a field\'s formatting: colour, size, bold, italic and underline', () => {
    const els = compile({ layout: 'text', title: 'T', body: 'B', fmt: { title: { color: '#ff0000', fontSize: 50, italic: true, underline: true }, body: { bold: true } } });
    expect(byContent(els, 'T')).toMatchObject({ color: '#ff0000', fontSize: 50, italic: true, underline: true, weight: 600, bold: true });
    expect(byContent(els, 'B')).toMatchObject({ weight: 700, bold: true, color: '#333333' });
  });

  it('ignores formatting it could not draw: a colour that is not hex, a size that is not positive', () => {
    const title = byContent(compile({ layout: 'text', title: 'T', fmt: { title: { color: 'red', fontSize: -4 } } }), 'T');
    expect(title).toMatchObject({ color: '#0a0a0b', fontSize: 84 });
  });

  it('sizes titles by the deck\'s heading scale', () => {
    const title = byContent(compile({ layout: 'text', title: 'T' }, { ...context, deck: { ...deck, headingScale: 1.5 } }), 'T');
    expect(title.fontSize).toBe(126);
  });

  it('stacks blocks: a title that wraps pushes what follows down by its extra lines', () => {
    const one = compile({ layout: 'text', title: 'Short', body: 'Body' });
    const two = compile({ layout: 'text', title: 'A title much too long for one line of fifteen hundred px at this size', body: 'Body' });
    const title = byContent(two, 'A title much too long for one line of fifteen hundred px at this size');
    expect(title.h).toBe(2 * 84);
    expect(byContent(two, 'Body').y - byContent(one, 'Body').y).toBe(84);
  });

  it('grows a box set tighter than its glyphs by the overhang and centres the lines in it', () => {
    const title = byContent(compile({ layout: 'agenda', title: 'T' }), 'T'); // line-height 1, glyphs 1 em: no overhang
    expect(title).toMatchObject({ valign: 'top', h: 96 });
    const cover = byContent(compile({ layout: 'cover', title: 'Big' }), 'Big'); // line-height 0.95
    expect(cover.valign).toBe('middle');
    expect(cover.h).toBe(140);
  });

  it('collapses white space as HTML does, and leaves out a field with nothing to show', () => {
    const els = compile({ layout: 'text', title: '  Two\n  words ', body: '   ' });
    expect(byContent(els, 'Two words')).toBeDefined();
    expect(texts(els).map((el) => el.content)).not.toContain('');
    expect(texts(els)).toHaveLength(6); // chrome ×2, foot ×2, eyebrow (section), title
  });

  it('draws the chrome and foot on white layouts: deck title and section, author and page number', () => {
    const els = compile({ layout: 'text', title: 'T' });
    expect(byContent(els, 'DECK')).toMatchObject({ x: 60, y: 40, opacity: 45, fontFamily: 'JetBrains Mono' });
    const intro = byContent(els, 'Intro'); // at the row's right end
    expect(intro.x + intro.w).toBeCloseTo(1860, 1);
    expect(byContent(els, 'Ada')).toMatchObject({ y: 1080 - 40 - 14, opacity: 35 });
    expect(byContent(els, '03 / 12')).toBeDefined();
  });

  it('copes with a slide that has no context: no deck, section or numbers', () => {
    const els = layoutElements({ id: 's', layout: 'text', title: 'T' }, undefined, metrics);
    expect(texts(els).map((el) => el.content)).toEqual(['T']);
  });

  it('falls back to each layout\'s defaults for missing fields', () => {
    expect(texts(compile({ layout: 'cover' }, { deck: {} })).map((el) => el.content)).toEqual(['DECK', 'CONFIDENTIAL', 'Untitled']);
    expect(texts(compile({ layout: 'agenda' })).map((el) => el.content)).toEqual(expect.arrayContaining(['AGENDA · 4 PARTS', "What we'll cover"]));
    expect(texts(compile({ layout: 'list' })).map((el) => el.content)).toContain('OUTLOOK');
    expect(texts(compile({ layout: 'thanks' }, {})).map((el) => el.content)).toEqual(['END OF REVIEW', 'Thanks.']);
  });

  it('numbers list items by position, skipping missing ones, and draws an object item as just its number', () => {
    const els = compile({ layout: 'list', title: 'L', items: ['a', null, { x: 1 }, 'b'] });
    expect(texts(els).map((el) => el.content)).toEqual(expect.arrayContaining(['01', 'a', '03', '04', 'b']));
    expect(byContent(els, '02')).toBeUndefined();
    expect(els.filter((el) => el.type === 'rect')).toHaveLength(3);
  });

  it('lays agenda items out two to a row, each row as tall as its taller item, with a rule under each', () => {
    const items = [{ n: '01', t: 'A', d: 'a' }, { n: '02', t: 'B', d: 'b' }, null, { n: '03', t: 'C' }];
    const els = compile({ layout: 'agenda', title: 'T', items });
    const [a, b, c] = ['A', 'B', 'C'].map((t) => byContent(els, t));
    expect(a.y).toBe(b.y);
    expect(b.x - a.x).toBe(890);
    expect(c.x).toBe(a.x);
    expect(c.y).toBeGreaterThan(a.y);
    expect(els.filter((el) => el.type === 'rect')).toHaveLength(3);
    expect(compile({ layout: 'agenda', items: 'nope' }).some((el) => el.type === 'rect')).toBe(false);
  });

  it('draws a formatted thanks title as its own run, with the full stop after it in the heading\'s style', () => {
    const els = compile({ layout: 'thanks', title: 'Hi', fmt: { title: { fontSize: 58, color: '#ff0000' } } });
    const [hi, stop] = [byContent(els, 'Hi'), byContent(els, '.')];
    expect(hi).toMatchObject({ fontSize: 58, color: '#ff0000', letterSpacing: -11 });
    expect(stop).toMatchObject({ fontSize: 220, color: '#f8f8f6' });
    // The stop starts where the run's advance ends, and the two share a baseline.
    expect(stop.x).toBeCloseTo(hi.x + metrics.lastLineWidth(hi), 2);
    const baseline = (el) => { const { ascent, descent } = metrics.font(el); return el.y + (el.h - ascent - descent) / 2 + ascent; };
    expect(baseline(hi)).toBeCloseTo(baseline(stop), 1);
  });

  it('gives the cover eyebrow and subtitle the 1840 px their blocks can grow to, as the layout does', () => {
    const subtitle = `${'x'.repeat(56)} ${'x'.repeat(56)}`; // 113 × 16 px at 32 px (mono): 1808
    const eyebrow = `${'y'.repeat(63)} ${'y'.repeat(63)}`; // 127 × (10 + 4) px: 1778
    const els = compile({ layout: 'cover', title: 'T', subtitle, eyebrow });
    for (const content of [subtitle, eyebrow]) {
      const el = byContent(els, content);
      expect([el.w, metrics.lines(el)]).toEqual([1840, 1]);
    }
  });

  it('gives the thanks eyebrow and subtitle the 1840 px the block can grow to, as the layout does', () => {
    const subtitle = `${'x'.repeat(56)} ${'x'.repeat(56)}`; // 113 × 16 px at 32 px: 1808
    const eyebrow = `${'y'.repeat(63)} ${'y'.repeat(63)}`; // 127 × (10 + 4) px: 1778
    const els = compile({ layout: 'thanks', title: 'T', subtitle, eyebrow });
    for (const content of [subtitle, eyebrow]) {
      const el = byContent(els, content);
      expect([el.w, metrics.lines(el)]).toEqual([1840, 1]);
    }
  });

  it('collapses only the white space HTML collapses: a no-break or em space stays', () => {
    const els = compile({ layout: 'text', title: ' A\u00a0B \t\n C\u2003D\f', body: 'x' });
    expect(byContent(els, 'A\u00a0B C\u2003D')).toBeTruthy();
    expect(compile({ layout: 'text', title: '\u00a0', body: 'x' }).some((el) => el.content === '\u00a0')).toBe(true);
  });

  it('sets every line of a smaller formatted thanks title at the heading\'s line, as the layout does', () => {
    const els = compile({ layout: 'thanks', title: 'Thank you '.repeat(12), fmt: { title: { color: '#ff0000', fontSize: 58 } } });
    const stop = byContent(els, '.');
    const run = els.find((el) => el.fontSize === 58);
    expect(metrics.lines(run)).toBeGreaterThan(1);
    expect(run.lineSpacing * run.fontSize).toBeCloseTo(stop.lineSpacing * stop.fontSize, 1);
    // The stop sits on the run's last line: as far below its first as on a one-line title, plus the lines between.
    const one = compile({ layout: 'thanks', title: 'Thank you', fmt: { title: { color: '#ff0000', fontSize: 58 } } });
    const offset = byContent(one, '.').y - one.find((el) => el.fontSize === 58).y;
    expect(stop.y - run.y).toBeCloseTo(offset + (metrics.lines(run) - 1) * stop.lineSpacing * stop.fontSize, 1);
  });

  it('keeps the stop after a formatted thanks title on the slide: when it would pass the edge, the last word starts a line', () => {
    // At 220 px a fake glyph (or space) is 110 px less 11 px of spacing: 99. The heading's line is 1840 px.
    const fmt = { title: { color: '#ff0000' } };
    const fits = compile({ layout: 'thanks', title: 'xxxxxxxx xxxxxxxx', fmt }); // 17 + the stop: 1782
    expect(byContent(fits, '.').x).toBeCloseTo(80 + 17 * 99, 1);
    const full = compile({ layout: 'thanks', title: 'xxxxxxxx xxxxxxxxx', fmt }); // 18 + the stop: 1881
    const [run, stop] = [byContent(full, 'xxxxxxxx\nxxxxxxxxx'), byContent(full, '.')];
    expect(stop.x).toBeCloseTo(80 + 9 * 99, 1);
    expect(stop.y).toBeCloseTo(run.y + 0.9 * 220, 0); // on the run's second line
    // A last word alone on its line has nowhere to go: the stop runs past the edge after it, as in the layout.
    const alone = compile({ layout: 'thanks', title: 'x'.repeat(18), fmt });
    expect(byContent(alone, '.').x).toBeCloseTo(80 + 18 * 99, 1);
  });

  it('lays the white layouts\' chrome and foot out as flex rows: a long label takes what the short one leaves', () => {
    const title = 'D'.repeat(150); // 1200 px at 16 px: past the 900 px half
    const author = 'A'.repeat(180); // 1260 px at 14 px
    const els = compile({ layout: 'text', title: 'T', body: 'b' }, { deck: { title, author }, sectionName: 'S', num: 1, total: 2 });
    const [top, section] = [byContent(els, title), byContent(els, 'S')];
    expect([top.x, top.w, metrics.lines(top)]).toEqual([60, 1200, 1]);
    expect(section.x + section.w).toBeCloseTo(1860, 1);
    const [foot, page] = [byContent(els, author), byContent(els, '01 / 02')];
    expect([foot.x, foot.w, metrics.lines(foot)]).toEqual([60, 1260, 1]);
    expect(page.x + page.w).toBeCloseTo(1860, 1);
    expect(foot.y + foot.h).toBeCloseTo(1080 - 40, 1);
    // Labels that cannot both fit shrink in proportion and wrap; the shorter one is centred on the row, as
    // align-items: center sets it.
    const wide = compile({ layout: 'text', title: 'T', body: 'b' }, { deck: { title: `${'D'.repeat(100)} ${'D'.repeat(100)}` }, sectionName: 'S'.repeat(60) });
    const [l, r] = [wide.find((el) => el.content.startsWith('DDD')), wide.find((el) => el.content.startsWith('SSS'))];
    expect(l.w + r.w).toBeLessThanOrEqual(1800.02);
    expect(metrics.lines(l)).toBe(2);
    expect(metrics.lines(r)).toBe(1);
    expect(r.y + r.h / 2).toBeCloseTo(l.y + l.h / 2, 1);
    expect(l.y).toBe(40);
    // The right label's box sits at the row's end; its lines keep the default left alignment inside it.
    expect(r.align).toBeUndefined();
    expect(compile({ layout: 'cover', title: 'T', kicker: 'K' }).find((el) => el.content === 'K').align).toBeUndefined();
  });

  it('gives the top row\'s labels what each needs, as a flex row does: a long one runs past the middle', () => {
    const long = 'K'.repeat(120); // 1080 px
    const els = compile({ layout: 'cover', title: 'T', kicker: long }, { deck: { title: 'D' } });
    const right = byContent(els, long);
    expect(right.x + right.w).toBeCloseTo(1840, 0);
    expect(right.w).toBeGreaterThanOrEqual(1080);
    expect(byContent(els, 'D').w).toBeGreaterThanOrEqual(9);
    expect(metrics.lines(right)).toBe(1);
    // Two that cannot both fit share the row in proportion to what each needs, and wrap.
    const both = compile({ layout: 'cover', title: 'T', kicker: long }, { deck: { title: 'L'.repeat(120) } });
    expect(byContent(both, 'L'.repeat(120)).w + byContent(both, long).w).toBeLessThanOrEqual(1760 + 0.01);
    expect(byContent(both, 'L'.repeat(120)).w).toBeCloseTo(880, 0);
    // A divider of a deck with no title has no right label; its chapter keeps the width of its line.
    const divider = compile({ layout: 'divider', chapter: '02', title: 'T' }, { deck: {} });
    expect(byContent(divider, 'CHAPTER 02').w).toBeCloseTo(10 * 9, 1);
    expect(divider.filter((el) => el.y === 60)).toHaveLength(1);
  });

  it('draws the decorative circles of the cover and thanks over their backgrounds', () => {
    const cover = compile({ layout: 'cover', title: 'T', bg: 'dark' }).filter((el) => el.type === 'circle');
    expect(cover.map((el) => [el.x, el.y, el.w])).toEqual([[1480, 370, 340], [1560, 450, 180], [1600, 524, 80]]);
    expect(cover[0]).toMatchObject({ fill: '#0c0e12', strokeWidth: 2 });
    expect(compile({ layout: 'thanks' }).filter((el) => el.type === 'circle')).toHaveLength(2);
  });
});

describe('a slide that is not 1080 px tall', () => {
  it('anchors bottom blocks to its foot and centres middle blocks on its height', () => {
    const at = (layout, height, content, extra = {}) => byContent(compile({ layout, title: 'T', ...extra }, { ...context, height }), content);
    expect(at('text', 1440, 'Ada').y - at('text', 1080, 'Ada').y).toBe(360); // the foot
    expect(at('cover', 1440, 'T').y - at('cover', 1080, 'T').y).toBe(360); // the title sits 160 above the foot
    expect(at('thanks', 1440, 'T.').y - at('thanks', 1080, 'T.').y).toBe(180); // the block is centred
    expect(at('divider', 1440, 'T', { chapter: '01' }).y - at('divider', 1080, 'T', { chapter: '01' }).y).toBe(180);
    const circles = (height) => compile({ layout: 'cover', title: 'T' }, { ...context, height }).filter((el) => el.type === 'circle').map((el) => el.y);
    expect(circles(1440).map((y, i) => y - circles(1080)[i])).toEqual([180, 180, 180]);
  });
});

describe('the see-through rings of the cover and thanks', () => {
  it('lies under the text: it is see-through in the layout, so a title that runs under it still shows', () => {
    const els = compile({ layout: 'cover', title: 'T' });
    const ring = els.findIndex((el) => el.type === 'circle' && el.stroke);
    expect(ring).toBeLessThan(els.findIndex((el) => el.content === 'T'));
    // The filled dots paint over it, as the layout's do.
    expect(els.findLastIndex((el) => el.type === 'circle')).toBeGreaterThan(els.findIndex((el) => el.content === 'T'));
  });

  it('lie under the thanks text too, so a title that wraps up into the ring still shows', () => {
    const els = compile({ layout: 'thanks', title: 'T' });
    const ring = els.findIndex((el) => el.type === 'circle' && el.stroke);
    expect(ring).toBeLessThan(els.findIndex((el) => el.content === 'T.'));
    expect(els.findLastIndex((el) => el.type === 'circle')).toBeGreaterThan(els.findIndex((el) => el.content === 'T.'));
  });
});

describe('layoutBackground', () => {
  it('is the colour of the layout\'s background class, white for anything unknown', () => {
    expect(layoutBackground({ layout: 'text' })).toBe('#ffffff');
    expect(layoutBackground({ layout: 'thanks' })).toBe('#15171c');
    expect(layoutBackground({ layout: 'divider' })).toBe('#15171c');
    expect(layoutBackground({ layout: 'divider', bg: 'dark' })).toBe('#0c0e12');
    expect(layoutBackground({ layout: 'cover', bg: 'cream' })).toBe('#f5f1ea');
    expect(layoutBackground({ layout: 'cover', bg: 'accent' })).toBe('#537feb');
    expect(layoutBackground({ layout: 'cover', bg: 'toString' })).toBe('#ffffff');
  });
});
