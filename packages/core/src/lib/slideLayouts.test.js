// The layout compilers' rules, with fake text metrics (tests/helpers/fakeTextMetrics.js). Where each block lands
// is recorded by slideLayouts.golden.test.js.
import { describe, it, expect } from 'vitest';
import { compileLayout, layoutElements, layoutBackground, COMPILED_LAYOUTS, GRAPHIC_LAYOUTS } from './slideLayouts.js';
import { fieldSlide, openField } from './slideFmt.js';
import { SAMPLE_DECK } from '../data/deck.js';
import { isValidElement } from './deckUtils.js';
import { fakeMetrics as metrics } from '../../../../tests/helpers/fakeTextMetrics.js';

const deck = { title: 'Deck', author: 'Ada', subtitle: 'Sub' };
const context = { deck, sectionName: 'Intro', num: 3, total: 12 };
const compile = (slide, ctx = context) => layoutElements({ id: 's', ...slide }, ctx, metrics);
const texts = (els) => els.filter((el) => el.type === 'text');
const byContent = (els, content) => els.find((el) => el.content === content);

describe('layoutElements', () => {
  it('compiles nothing for a Blank slide, or for no slide', () => {
    expect(compile({ layout: 'blank' })).toEqual([]);
    expect(layoutElements(undefined, context, metrics)).toEqual([]);
  });

  it('draws a layout it does not know as a Text slide', () => {
    const words = { title: 'Gen', body: 'The body' };
    for (const layout of ['nope', 'toString', undefined]) {
      expect(compile({ layout, ...words })).toEqual(compile({ layout: 'text', ...words }));
    }
    expect(compile({ layout: 'nope', title: 'Gen', subtitle: 'The body' })).toEqual(compile({ layout: 'text', ...words }));
    expect(compile({ layout: 'nope', ...words, subtitle: 'Sub' })).toEqual(compile({ layout: 'text', ...words }));
    expect(byContent(compile({ layout: 'nope' }), 'Untitled')).toBeTruthy();
    expect(compileLayout({ layout: 'nope', title: 'T' }, context, metrics).fields.map((f) => f.key)).toEqual(['title', 'body']);
    expect(compileLayout({ layout: 'nope', subtitle: 'S' }, context, metrics).fields.map((f) => f.key)).toEqual(['title', 'subtitle']);
  });

  it('keeps the field that is typed in when it is emptied, with the other one there or not', () => {
    const keys = (slide, typing) => compileLayout({ layout: 'nope', title: 'T', ...slide }, { ...context, typing }, metrics).fields.map((f) => f.key);
    expect(keys({ subtitle: '' }, 'subtitle')).toEqual(['title', 'subtitle']);
    expect(keys({ body: '', subtitle: 'S' }, 'body')).toEqual(['title', 'body']);
    expect(keys({ title: '', subtitle: 'S' }, 'title')).toEqual(['title', 'subtitle']);
  });

  it('turns every sample slide of a compiled layout into valid elements with their own ids', () => {
    const slides = SAMPLE_DECK.slides.filter((s) => COMPILED_LAYOUTS.has(s.layout));
    expect(new Set(slides.map((s) => s.layout))).toEqual(COMPILED_LAYOUTS);
    for (const slide of slides) {
      const els = layoutElements(slide, { deck: SAMPLE_DECK, num: 1, total: 2 }, metrics);
      expect(els.length).toBeGreaterThan(0);
      // A chart or roadmap is drawn as a graphic, which no deck element is (the layout keeps it locked).
      expect(GRAPHIC_LAYOUTS.has(slide.layout), slide.layout).toBe(els.some((el) => el.type === 'graphic'));
      for (const el of els) expect(el.type === 'graphic' || isValidElement(el), JSON.stringify(el)).toBe(true);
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

  it('draws a formatted thanks title and the full stop after it, in the heading\'s style, as one text', () => {
    const els = compile({ layout: 'thanks', title: ' Hi ', fmt: { title: { fontSize: 58, color: '#ff0000' } } });
    const title = byContent(els, 'Hi .');
    expect(title).toMatchObject({ fontSize: 220, color: '#f8f8f6', letterSpacing: -11, lineSpacing: 0.9 });
    expect(title.paragraphs).toEqual([{ runs: [{ text: 'Hi ', fontSize: 58, color: '#ff0000' }, { text: '.' }] }]);
    expect(byContent(compile({ layout: 'thanks', title: '  ', fmt: { title: { bold: true } } }), '.')).not.toHaveProperty('paragraphs');
  });

  describe('text formatted in part', () => {
    const runs = [{ text: 'Big ' }, { text: 'news', fontSize: 168, color: '#ff0000' }];

    it('is a box of runs over the field\'s own type', () => {
      const title = byContent(compile({ layout: 'text', title: 'Big news', fmt: { title: { italic: true, runs } } }), 'Big news');
      expect(title).toMatchObject({ fontSize: 84, italic: true, color: '#0a0a0b', paragraphs: [{ runs }] });
      expect(byContent(compile({ layout: 'text', title: 'Old news', fmt: { title: { runs } } }), 'Old news')).not.toHaveProperty('paragraphs');
    });

    it('is shown as the field is: white space collapsed across runs, and in capitals', () => {
      const eyebrow = (text) => ({ layout: 'list', title: 'T', eyebrow: text.map((r) => r.text).join(''), fmt: { eyebrow: { runs: text } } });
      const el = byContent(compile(eyebrow([{ text: ' a \n' }, { text: '  b', bold: true }, { text: ' ', italic: true }])), 'A B');
      expect(el.paragraphs).toEqual([{ runs: [{ text: 'A ' }, { text: 'B', bold: true }] }]);
    });

    it('makes each line as high as the largest type on it, and moves what is under it', () => {
      const y = (fmt) => byContent(compile({ layout: 'text', title: 'Big news', body: 'B', fmt }), 'B').y;
      expect(y({ title: { runs } }) - y()).toBeCloseTo(84, 1); // one line of 168 in place of 84, at line-height 1
      // A word that wraps onto a line of its own makes only that line higher.
      const long = [{ text: `${'x'.repeat(40)} ` }, { text: 'y'.repeat(20), fontSize: 168 }], title = long.map((r) => r.text).join('');
      const at = (fmt) => byContent(compile({ layout: 'text', title, body: 'B', fmt }), 'B').y;
      expect(at({ title: { runs: long } }) - at()).toBeCloseTo(84, 1);
    });

    it('keeps the lines of a cell that starts small at their own height', () => {
      const words = `${'s '.repeat(80)}`, big = 'word '.repeat(40).trim();
      const cell = byContent(compile({ layout: 'table', columns: ['A', 'B'], rows: [['x', words + big]], fmt: { 'rows.0.1': { runs: [{ text: words, fontSize: 12 }, { text: big }] } } }), words + big);
      const plain = byContent(compile({ layout: 'table', columns: ['A', 'B'], rows: [['x', big]] }), big);
      expect(cell.lineSpacing).toBe(plain.lineSpacing);
    });

    it('does not split an enlarged word in a crowded row', () => {
      const runs = [{ text: 'Quarterly ' }, { text: 'Performance', fontSize: 160 }], title = 'Quarterly Performance';
      const el = byContent(compile({ layout: 'kpi', title, note: 'a long note beside it '.repeat(8), kpis: [], fmt: { title: { runs } } }), title);
      expect(metrics.lineSizes(el)).toEqual([72, 160]);
    });

    it('does without a host\'s lineSizes, each line then as high as the largest type', () => {
      const { lineSizes, ...host } = metrics;
      const slide = { id: 's', layout: 'text', title: 'Big news', body: 'B', fmt: { title: { runs } } };
      expect(layoutElements(slide, { deck: {} }, host)).toEqual(layoutElements(slide, { deck: {} }, metrics));
    });

    it('sits a table cell on its row\'s baseline by its largest type', () => {
      const cell = (fmt) => byContent(compile({ layout: 'table', columns: ['A', 'B'], rows: [['x', 'y z']], fmt }), 'y z');
      const rich = cell({ 'rows.0.1': { runs: [{ text: 'y ' }, { text: 'z', fontSize: 52 }] } });
      const whole = cell({ 'rows.0.1': { fontSize: 52 } });
      expect([rich.y, rich.h]).toEqual([whole.y, whole.h]);
    });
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

  it('shows nothing for a boolean field, as React renders none', () => {
    const table = compile({ layout: 'table', columns: ['Flag', 'B'], rows: [[false, true]] });
    expect(texts(table).map((el) => el.content)).not.toEqual(expect.arrayContaining(['false']));
    expect(texts(table).map((el) => el.content)).not.toEqual(expect.arrayContaining(['true']));
    const kpi = compile({ layout: 'kpi', title: true, kpis: [{ label: false, val: 1 }] });
    expect(texts(kpi).map((el) => el.content)).toEqual(expect.arrayContaining(['1']));
    expect(texts(kpi).some((el) => el.content === 'true' || el.content === 'FALSE')).toBe(false);
  });

  it('lets a hyphenated label shrink to the piece after a hyphen, where CSS may break, keeping its sibling on the slide', () => {
    const title = 'Quarter-over-quarter-'.repeat(4);
    const els = compile({ layout: 'kpi', title, note: 'FY26' });
    expect(byContent(els, 'FY26').x + byContent(els, 'FY26').w).toBeLessThanOrEqual(1840);
    expect(byContent(els, title).x + byContent(els, title).w).toBeLessThanOrEqual(1840);
  });

  it('lets text with no spaces shrink to an ideograph in a flex row, where CSS may break between them', () => {
    const cjk = '\u6f22'.repeat(120); // one ideograph of 9 px, 120 times: 1080 px
    const both = compile({ layout: 'cover', title: 'T', kicker: cjk }, { deck: { title: Array(40).fill('LL').join(' ') } });
    expect(byContent(both, cjk).w).toBeLessThan(1080);
    expect(byContent(both, cjk).x + byContent(both, cjk).w).toBeCloseTo(1840, 0);
  });

  it('collapses only the white space HTML collapses: a no-break or em space stays', () => {
    const els = compile({ layout: 'text', title: ' A\u00a0B \t\n C\u2003D\f', body: 'x' });
    expect(byContent(els, 'A\u00a0B C\u2003D')).toBeTruthy();
    expect(compile({ layout: 'text', title: '\u00a0', body: 'x' }).some((el) => el.content === '\u00a0')).toBe(true);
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
    const words = (ch) => Array(40).fill(ch.repeat(2)).join(' '); // 1071 px
    const both = compile({ layout: 'cover', title: 'T', kicker: words('k') }, { deck: { title: words('l') } });
    const [l, k] = [byContent(both, words('L')), byContent(both, words('k'))];
    expect(l.w + k.w).toBeLessThanOrEqual(1760 + 0.01);
    expect(l.w).toBeCloseTo(880, 0);
    expect(metrics.lines(l)).toBe(2);
    // …but neither shrinks below its longest word: two that cannot shrink run past the row's end, one after the other.
    const solid = compile({ layout: 'cover', title: 'T', kicker: long }, { deck: { title: 'L'.repeat(120) } });
    expect(byContent(solid, 'L'.repeat(120))).toMatchObject({ x: 80, w: 1080 });
    expect(byContent(solid, long)).toMatchObject({ x: 1160, w: 1080 });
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

// The boxed layouts (K3.2). With the fake metrics a line of `normal` height is one em, its baseline 0.8 em down.
const shapes = (els) => els.filter((el) => el.type !== 'text');
const at = (el) => [el.x, el.y, el.w, el.h];

describe('the kpi layout', () => {
  const kpis = [
    { label: 'L', val: '1', delta: 'up', target: 't', good: true },
    { label: 'M', val: '2', delta: '', good: false },
    null,
    { label: 'N', val: '3', delta: 'x' },
    { label: 'O', val: '4', delta: 'y', good: false },
  ];
  const els = compile({ layout: 'kpi', title: 'T', note: 'n', kpis });

  it('sets the title and the note on one baseline, the note at the row\'s right end', () => {
    expect(byContent(els, 'SCORECARD')).toMatchObject({ x: 80, y: 140 });
    const [title, note] = [byContent(els, 'T'), byContent(els, 'n')];
    expect(title).toMatchObject({ x: 80, y: 182, fontSize: 72, weight: 600, letterSpacing: -2.16 });
    expect(note.y + 16).toBe(title.y + 58);
    expect(note.x + note.w).toBeCloseTo(1840, 1);
    expect(note).toMatchObject({ fontFamily: 'JetBrains Mono', fontSize: 20, color: '#888888' });
  });

  it('lays the cards out three to a row, 24 apart, each stretched to its row\'s tallest, skipping missing ones', () => {
    const cards = shapes(els).filter((el) => el.stroke);
    expect(cards.map(at)).toEqual([
      [80, 314, 570.67, 194], [674.67, 314, 570.67, 194], [1269.33, 314, 570.67, 194], [80, 532, 570.67, 178], // alone on its row, with no target
    ]);
    expect(cards[0]).toMatchObject({ type: 'shape', fill: '#ffffff', stroke: '#e8e5df', strokeWidth: 1 });
  });

  it('fills a card: label and delta on one row, then the value and the target', () => {
    expect(byContent(els, 'L')).toMatchObject({ x: 113, y: 344, fontSize: 16, letterSpacing: 1.28, color: '#888888' });
    expect(byContent(els, '1')).toMatchObject({ x: 113, y: 381, w: 504.67, fontSize: 68, lineSpacing: 1, letterSpacing: -2.04 });
    expect(byContent(els, 't')).toMatchObject({ x: 113, y: 463, fontSize: 16, color: '#888888' });
  });

  it('draws the delta as a pill at the row\'s right end, coloured by whether it is good', () => {
    const up = byContent(els, 'up');
    const pill = els[els.indexOf(up) - 1];
    expect(at(pill)).toEqual([587.67, 343, 30, 18]);
    expect(pill).toMatchObject({ type: 'shape', fill: '#daf7e3' });
    expect(up).toMatchObject({ x: 595.67, y: 345, fontSize: 14, color: '#006a2f' });
    const colours = (content) => { const t = byContent(els, content); return [els[els.indexOf(t) - 1].fill, t.color]; };
    expect(colours('x')).toEqual(['#f0ede8', '#666666']);
    expect(colours('y')).toEqual(['#ffe5e1', '#b32228']);
  });

  it('draws an empty delta as the bare pill its padding makes, centred on the row', () => {
    const second = shapes(els).filter((el) => !el.stroke)[1];
    expect(at(second)).toEqual([1196.33, 349, 16, 4]);
    // Its 4 px corners are as round as it is tall: an ellipse.
    expect(second).toMatchObject({ type: 'circle', fill: '#ffe5e1' });
  });

  it('draws the elements in the layout\'s order, each card before what is in it', () => {
    const first = els.indexOf(shapes(els).find((el) => el.stroke));
    expect(els.slice(first, first + 6).map((el) => el.content ?? el.type)).toEqual(['shape', 'L', 'shape', 'up', '1', 't']);
  });

  it('keeps the note from shrinking below its longest word, as a flex item is kept, the title taking the rest', () => {
    const long = compile({ layout: 'kpi', title: Array(40).fill('Word').join(' '), note: 'a note' });
    const note = byContent(long, 'a note');
    expect(note.w).toBe(40); // 'note': four 10 px glyphs
    expect(note.x).toBe(1800);
    expect(byContent(long, Array(40).fill('Word').join(' ')).w).toBe(1720);
  });

  it('moves the target up into an empty value\'s place, the value\'s margin collapsing into the row\'s', () => {
    const els = compile({ layout: 'kpi', kpis: [{ label: 'L', target: 't' }] });
    const card = shapes(els).find((el) => el.stroke);
    expect([card.y, card.h]).toEqual([242, 110]);
    expect(byContent(els, 't').y).toBe(242 + 29 + 16 + 20);
  });

  it('draws no cards for kpis that are not a list', () => {
    expect(shapes(compile({ layout: 'kpi', kpis: 'nope' }))).toEqual([]);
  });
});

describe('the split layout', () => {
  const els = compile({ layout: 'split', title: 'T', body: 'B', stats: [{ lbl: 'a', val: '+1' }, null, { lbl: 'b', val: '-2' }] });

  it('stacks eyebrow, title and body in the left column, the body 760 px wide', () => {
    expect(byContent(els, 'SCORECARD')).toMatchObject({ x: 80, y: 160, w: 840 });
    expect(byContent(els, 'T')).toMatchObject({ x: 80, y: 202, w: 840, lineSpacing: 1 });
    expect(byContent(els, 'B')).toMatchObject({ x: 80, y: 314, w: 760, fontSize: 28, lineSpacing: 1.5, color: '#333333' });
  });

  it('stacks the stats in the right column, 24 apart, label and value on one baseline at the card\'s two ends', () => {
    expect(shapes(els).map(at)).toEqual([[1000, 160, 840, 144], [1000, 328, 840, 144]]);
    expect(shapes(els)[0]).toMatchObject({ type: 'shape', fill: '#f8f5ee' });
    const [lbl, val] = [byContent(els, 'A'), byContent(els, '+1')];
    expect(lbl).toMatchObject({ x: 1040, y: 238, fontSize: 20, letterSpacing: 1, color: '#555555', fontFamily: 'JetBrains Mono' });
    expect(val).toMatchObject({ y: 196, fontSize: 72, weight: 600, color: '#006a2f' });
    expect(val.x + val.w).toBeCloseTo(1800, 1);
  });

  it('colours a value that starts with a minus red', () => {
    expect(byContent(els, '-2').color).toBe('#c53637');
  });

  it('keeps the body\'s own margin when it is set larger than the title\'s', () => {
    const big = compile({ layout: 'split', title: 'T', body: 'B', fmt: { body: { fontSize: 60 } } });
    expect(byContent(big, 'B').y).toBe(202 + 72 + 60);
  });
});

describe('the risks layout', () => {
  const els = compile({ layout: 'risks', title: 'T', items: [{ sev: 'high', t: 'A', d: 'a' }, null, { sev: 'odd', t: 'B' }, { t: 'C' }] });

  it('draws each item as a white box with a rule round it, the left one thick in its severity\'s colour', () => {
    const [box, top, right, bottom, left] = shapes(els);
    expect(box).toMatchObject({ type: 'shape', fill: '#ffffff' });
    expect(box.stroke).toBeUndefined();
    expect(at(box)).toEqual([80, 334, 1760, 136]);
    expect([top, right, bottom, left].map(at)).toEqual([[80, 334, 1760, 1], [1839, 334, 1, 136], [80, 469, 1760, 1], [80, 334, 6, 136]]);
    expect([top, right, bottom, left].map((el) => el.fill)).toEqual(['#eeeeee', '#eeeeee', '#eeeeee', '#cc272e']);
    expect([top, right, bottom, left].map((el) => el.type)).toEqual(['rect', 'rect', 'rect', 'rect']);
  });

  it('sets the severity, the title and the description in the item\'s two columns', () => {
    expect(byContent(els, 'HIGH RISK')).toMatchObject({ x: 122, y: 373, w: 160, fontSize: 18, weight: 600, letterSpacing: 1.44, color: '#cc272e' });
    expect(byContent(els, 'A')).toMatchObject({ x: 322, y: 367, w: 1481, fontSize: 36, weight: 600 });
    expect(byContent(els, 'a')).toMatchObject({ x: 322, y: 413, fontSize: 24, color: '#555555' });
  });

  it('stacks the items 28 apart, skipping missing ones; an unknown severity takes the fallback colour', () => {
    const boxes = shapes(els).filter((el) => el.type === 'shape');
    expect(boxes.map((el) => [el.y, el.h])).toEqual([[334, 136], [498, 112], [638, 112]]);
    expect(byContent(els, 'ODD RISK').color).toBe('#aaaaaa');
    expect(byContent(els, 'RISK').color).toBe('#aaaaaa'); // no severity: just the word
  });
});

// Where column `i` of an `n`-column table starts: the six-column template's widths, or equal ones.
const columnX = (n, i) => (n === 6 ? [1.4, 1, 0.7, 0.6, 0.7, 0.8] : Array(n).fill(1)).slice(0, i).reduce((x, f, _, all) => x + f * (1698 / (n === 6 ? 5.2 : n)), 111);

describe('the table layout', () => {
  const els = compile({ layout: 'table', title: 'T', columns: ['A', 'B'], rows: [['x', '-1'], ['y', '+2']] });

  it('draws the table as a white box with a rule round it, the header a cream band over a rule', () => {
    const [box, band, rule] = shapes(els);
    expect(box).toMatchObject({ type: 'shape', fill: '#ffffff', stroke: '#eeeeee', strokeWidth: 1 });
    expect(at(box)).toEqual([80, 304, 1760, 230]);
    expect(band).toMatchObject({ type: 'rect', fill: '#f8f5ee' });
    expect(at(band)).toEqual([81, 305, 1758, 63]);
    expect(rule).toMatchObject({ type: 'rect', fill: '#eeeeee' });
    expect(at(rule)).toEqual([81, 367, 1758, 1]);
  });

  it('sets the headers in equal columns, mono and upper case', () => {
    expect(byContent(els, 'A')).toMatchObject({ x: 111, y: 327, w: 849, fontSize: 18, letterSpacing: 0.9, color: '#666666', fontFamily: 'JetBrains Mono' });
    expect(byContent(els, 'B')).toMatchObject({ x: 960, y: 327 });
  });

  it('sets the first column in the sans at 600 and the rest in mono, a signed number red or green', () => {
    expect(byContent(els, 'x')).toMatchObject({ x: 111, y: 396, fontSize: 26, weight: 600 });
    expect(byContent(els, 'x').fontFamily).toBeUndefined();
    expect(byContent(els, '-1')).toMatchObject({ x: 960, y: 396, weight: 400, fontFamily: 'JetBrains Mono', color: '#c53637' });
    expect(byContent(els, '+2')).toMatchObject({ y: 479, color: '#006a2f' });
  });

  it('rules every row off but the last', () => {
    expect(shapes(els).slice(3).map(at)).toEqual([[81, 450, 1758, 1]]);
  });

  it('gives a six-column table its own column widths, and the last column\'s cells a badge', () => {
    const columns = ['a', 'b', 'c', 'd', 'e', 'f'];
    const six = compile({ layout: 'table', columns, rows: [['1', '2', '3', '4', '5', 'Ready']] });
    const unit = 1698 / 5.2;
    const xs = [1.4, 1, 0.7, 0.6, 0.7].reduce((acc, f) => [...acc, acc.at(-1) + f * unit], [111]);
    columns.forEach((c, i) => expect(byContent(six, c.toUpperCase()).x).toBeCloseTo(xs[i], 1));
    const ready = byContent(six, 'Ready');
    const badge = six[six.indexOf(ready) - 1];
    expect(badge).toMatchObject({ type: 'shape', fill: '#f5eee0' });
    expect(at(badge)).toEqual([Math.round(xs[5] * 100) / 100, 303, 69, 26]);
    // On the cell's 26 px line, its baseline 21 down: the badge's text box takes the line, 3 px over its own.
    expect(ready).toMatchObject({ x: Math.round((xs[5] + 12) * 100) / 100, y: 303, h: 26, fontSize: 18, color: '#555555' });
  });

  it('sets a cell formatted larger on a taller row, and one formatted smaller on the row\'s own baseline', () => {
    const big = compile({ layout: 'table', columns: ['A', 'B'], rows: [['x', 'y']], fmt: { 'rows.0.1': { fontSize: 52 } } });
    expect(byContent(big, 'y')).toMatchObject({ y: 300, h: 52, fontSize: 52 });
    expect(byContent(big, 'x').y).toBe(300 + 13); // centred on the taller row
    const small = compile({ layout: 'table', columns: ['A', 'B'], rows: [['x', 'y']], fmt: { 'rows.0.1': { fontSize: 13 } } });
    expect(byContent(small, 'y')).toMatchObject({ y: 300 + 4.5, h: 26, lineSpacing: 2 });
  });

  it('makes a row as tall as its cell that wraps, moving the rows after it down', () => {
    const long = Array(30).fill('word').join(' '); // 149 glyphs of 13 px: three lines in an 849 px column
    const els = compile({ layout: 'table', columns: ['A', 'B'], rows: [[long, 'x'], ['y', 'z']] });
    expect(byContent(els, long)).toMatchObject({ y: 300, h: 78 });
    expect(byContent(els, 'x').y).toBe(300 + 26); // centred on the three lines
    expect(byContent(els, 'y').y).toBe(272 + 28 + 78 + 28 + 1 + 28);
    expect(at(shapes(els)[0])).toEqual([80, 208, 1760, 1 + 63 + 134 + 1 + 82 + 1]);
  });

  it('leaves an empty cell out, but still draws an empty badge, as its padding', () => {
    const six = compile({ layout: 'table', columns: ['a', 'b', 'c', 'd', 'e', 'f'], rows: [['', '', '', '', '', '']] });
    const badge = shapes(six).find((el) => el.fill === '#f5eee0');
    expect(at(badge)).toEqual([Math.round(columnX(6, 5) * 100) / 100, 303, 24, 26]);
    expect(texts(six).filter((el) => el.y > 290 && el.y < 400)).toEqual([]); // the row's line
    expect(at(shapes(six)[0])).toEqual([80, 208, 1760, 1 + 63 + 56 + 26 + 1]); // the badge's line keeps the row open
  });

  it('lays a table with no columns out as one, and draws no rows for rows that are not a list', () => {
    const one = compile({ layout: 'table', rows: [['a', 'b']] });
    expect(byContent(one, 'b')).toMatchObject({ x: 111, w: 1698 });
    expect(byContent(one, 'b').y - byContent(one, 'a').y).toBe(26);
    const none = compile({ layout: 'table', columns: 'nope', rows: 'nope' });
    expect(shapes(none).map(at)).toEqual([[80, 208, 1760, 47], [81, 209, 1758, 45], [81, 253, 1758, 1]]);
  });

  it('wraps a row\'s extra cells onto a line of their own, and draws a row that is not a list as an empty one', () => {
    const ragged = compile({ layout: 'table', columns: ['A', 'B'], rows: [['x', 'y', 'z'], 'nope'] });
    expect(byContent(ragged, 'z')).toMatchObject({ x: 111, y: 300 + 26 }); // an untitled table starts at 208
    expect(shapes(ragged).slice(3).map(at)).toEqual([[81, 380, 1758, 1]]);
    expect(at(shapes(ragged)[0])).toEqual([80, 208, 1760, 1 + 63 + 108 + 1 + 56 + 1]);
  });
});

describe('the chart layout', () => {
  const els = compile({ layout: 'chart', title: 'T', chart: { categories: ['a', 'b'], series: [{ values: [1, 2] }] } });

  it('sets the eyebrow, the title and the chart type under it, mono and grey', () => {
    expect(byContent(els, 'SCORECARD')).toMatchObject({ x: 80, y: 140 });
    expect(byContent(els, 'T')).toMatchObject({ y: 182, fontSize: 72 });
    expect(byContent(els, 'Line chart')).toMatchObject({ x: 80, y: 262, fontSize: 22, color: '#888888', fontFamily: 'JetBrains Mono' });
    expect(byContent(compile({ layout: 'chart', title: 'T', sub: 'Mine', chartType: 'bar' }), 'Mine')).toBeTruthy();
    expect(byContent(compile({ layout: 'chart', title: 'T', chartType: 'bar' }), 'Bar chart')).toBeTruthy();
  });

  it('frames the chart in a white box with a rule round it, the graphic inside its 30 px of padding at its own aspect', () => {
    const [frame, graphic] = shapes(els);
    expect(frame).toMatchObject({ type: 'shape', fill: '#ffffff', stroke: '#eeeeee', strokeWidth: 1 });
    expect(at(frame)).toEqual([80, 324, 1760, 656.3]);
    expect(graphic).toMatchObject({ type: 'graphic', graphic: { w: 1600, h: 560 } });
    expect(at(graphic)).toEqual([111, 355, 1698, 594.3]);
    expect(graphic.graphic.items.some((it) => it.text === 'a')).toBe(true);
  });

  it('gives a donut its own, squarer box', () => {
    const [frame, graphic] = shapes(compile({ layout: 'chart', title: 'T', chartType: 'donut' }));
    expect(at(graphic)).toEqual([111, 355, 1698, 792.4]);
    expect(frame.h).toBe(854.4);
  });
});

describe('the roadmap layout', () => {
  const els = compile({ layout: 'roadmap', title: 'T' });

  it('sets the roadmap the full width under the title', () => {
    expect(byContent(els, 'PRODUCT')).toMatchObject({ y: 140 });
    const graphic = els.find((el) => el.type === 'graphic');
    expect(at(graphic)).toEqual([80, 304, 1760, 594]);
    expect(graphic.graphic).toMatchObject({ w: 1600, h: 540 });
  });

  it('lists the states under it: a swatch and a name each, 28 apart', () => {
    const names = ['Shipped', 'In-flight', 'At risk', 'Planned'].map((n) => byContent(els, n));
    expect(names.map((t) => [t.x, t.y, t.fontSize, t.fontFamily, t.color])).toEqual([
      [104, 922, 18, 'JetBrains Mono', '#0a0a0b'], [219, 922, 18, 'JetBrains Mono', '#0a0a0b'],
      [352, 922, 18, 'JetBrains Mono', '#0a0a0b'], [467, 922, 18, 'JetBrains Mono', '#0a0a0b'],
    ]);
    const swatches = els.filter((el) => el.type === 'rect' && el.w === 14);
    expect(swatches.map((r) => [r.x, r.y, r.h, r.fill])).toEqual([
      [80, 924, 14, '#349d62'], [195, 924, 14, '#537feb'], [328, 924, 14, '#e85854'], [443, 924, 14, '#dddddd'],
    ]);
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

it('writes a deck title that is not a string as text', () => {
  expect(byContent(compile({ layout: 'cover', title: 'T' }, { deck: { title: 2026 } }), '2026')).toBeTruthy();
});

it('ignores a field format that is not an object', () => {
  const plain = compile({ layout: 'text', title: 'T', body: 'B' });
  expect(compile({ layout: 'text', title: 'T', body: 'B', fmt: { body: 'bold' } })).toEqual(plain);
});

describe('for the PPTX export', () => {
  it('takes another accent for the eyebrows, dots and accent background', () => {
    const accent = '#2ecc71';
    expect(byContent(compile({ layout: 'list', title: 'T', eyebrow: 'E' }, { ...context, accent }), 'E').color).toBe(accent);
    expect(layoutBackground({ layout: 'cover', bg: 'accent' }, accent)).toBe(accent);
    expect(layoutBackground({ layout: 'cover', bg: 'ink' }, accent)).toBe('#15171c');
    expect(compile({ layout: 'thanks' }, { ...context, accent }).at(-1).fill).toBe(accent);
    expect(JSON.stringify(compile({ layout: 'cover', bg: 'accent', title: 'T' }, { ...context, accent }))).not.toContain('#537feb');
  });

  it('gives the Table layout as one grid instead of boxes and text, for a surface with tables of its own', () => {
    const slide = { layout: 'table', title: 'T', columns: ['A', 'B'], rows: [['1', '2', '3'], []] };
    const drawn = compile(slide);
    const grid = compile(slide, { ...context, marks: true, grid: true }).at(-1);
    const box = drawn.find((el) => el.type === 'shape');
    expect(grid).toMatchObject({ type: 'grid', x: box.x, y: box.y, w: box.w, h: box.h });
    expect(grid.colW.reduce((a, b) => a + b)).toBeCloseTo(box.w, 1);
    expect(grid.rows.reduce((a, r) => a + r.h, 0)).toBeCloseTo(box.h, 1);
    expect(grid.rows.map((r) => r.cells.map((c) => c?.content ?? null))).toEqual([['A', 'B'], ['1', '2'], ['3', null], [null, null]]);
    expect(grid.rows.map((r) => r.fill)).toEqual(['#f8f5ee', '#ffffff', '#ffffff', '#ffffff']);
    // The padding over and under a row, which only its first and last lines have; none inside it.
    expect(grid.rows.map((r) => [r.head, r.padTop, r.padBottom])).toEqual([[true, 22, 22], [false, 28, 0], [false, 0, 28], [false, 28, 28]]);
    // The heading over it is the same either way.
    expect(byContent(compile(slide, { ...context, marks: true, grid: true }), 'T')).toEqual(byContent(drawn, 'T'));
  });

  it('gives a table with nothing in it one empty header cell', () => {
    const grid = compile({ layout: 'table', title: 'T' }, { ...context, marks: true, grid: true }).at(-1);
    expect(grid.rows.map((r) => r.cells)).toEqual([[null]]);
    expect(grid.colW).toEqual([1760]);
  });
});

describe('the fields of a layout', () => {
  const fieldsOf = (slide, extra) => compileLayout({ id: 's', ...slide }, { ...context, ...extra }, metrics).fields;
  const keys = (slide) => fieldsOf(slide).map((f) => f.path.join('.'));

  it('are told in reading order, with the words each shows and where it is drawn', () => {
    const slide = { id: 's', layout: 'cover', title: 'Plan', fmt: { title: { bold: true } } };
    const { elements, fields } = compileLayout(slide, context, metrics);
    expect(fields.map((f) => [f.path.join('.'), f.words])).toEqual([['kicker', 'CONFIDENTIAL'], ['eyebrow', ''], ['title', 'Plan'], ['subtitle', 'Sub']]);
    expect(fields[2].el).toBe(elements.find((el) => el.content === 'Plan'));
    expect(fields[1].el).toBeNull(); // nothing to show
    expect(keys({ layout: 'kpi', title: 'T', kpis: [{ label: 'a', val: 1 }] })).toEqual(['eyebrow', 'title', 'note', 'kpis.0.label', 'kpis.0.delta', 'kpis.0.val', 'kpis.0.target']);
    expect(keys({ layout: 'agenda', items: [{ n: '1', t: 'One' }] })).toEqual(['eyebrow', 'title', 'items.0.n', 'items.0.t', 'items.0.d']);
    expect(keys({ layout: 'table', title: 'T', columns: ['a'], rows: [['b']] })).toEqual(['eyebrow', 'title', 'columns.0', 'rows.0.0']);
    expect(fieldsOf({ layout: 'thanks' }).find((f) => f.path[0] === 'title')).toMatchObject({ words: 'Thanks', closed: true });
    expect(compileLayout({ layout: 'blank' }, context, metrics)).toEqual({ elements: [], fields: [] });
  });

  const typing = (slide, key) => fieldsOf(slide, { typing: key }).find((f) => f.path.join('.') === key).el;

  it('show what is typed in one letter for letter: every space, capitals of the same length, none of the layout\'s words', () => {
    expect(typing({ layout: 'text', title: 'a  b ' }, 'title').content).toBe('a  b ');
    expect(typing({ layout: 'text', title: 'a\tb\nc' }, 'title').content).toBe('a b c');
    expect(typing({ layout: 'kpi', eyebrow: 'stra\u00dfe x ' }, 'eyebrow').content).toBe('STRA\u00dfE X ');
    expect(typing({ layout: 'thanks', title: 'So long ' }, 'title').content).toBe('So long .');
    expect(typing({ layout: 'text', title: 'ab ', fmt: { title: { runs: [{ text: 'a', bold: true }, { text: 'b ' }] } } }, 'title').paragraphs[0].runs.map((r) => r.text)).toEqual(['a', 'b ']);
  });

  it('keep a line for one that is empty while it is typed in, in place of the layout\'s words', () => {
    const el = typing({ layout: 'cover', title: '' }, 'title');
    expect(el).toMatchObject({ content: '', type: 'text' });
    expect(el.h).toBeGreaterThan(100);
    expect(typing({ layout: 'thanks', title: '' }, 'title').content).toBe('.');
    // …at the size of what is typed in it, and so in a row of two.
    expect(typing({ layout: 'text', title: '', fmt: { title: { runs: [{ text: '', fontSize: 300 }] } } }, 'title').h).toBeGreaterThan(290);
    expect(typing({ layout: 'kpi', title: 'T', note: '' }, 'note').w).toBeGreaterThanOrEqual(0);
    expect(typing({ layout: 'table', title: 'T', columns: ['a'], rows: [['']] }, 'rows.0.0').h).toBeGreaterThan(0);
  });

  it('move what follows them as they grow, while they are typed in too', () => {
    const slide = { layout: 'text', title: 'A long title '.repeat(12), body: 'Body' };
    const y = (s) => fieldsOf(s, { typing: 'title' }).find((f) => f.path[0] === 'body').el.y;
    expect(y(slide)).toBeGreaterThan(y({ ...slide, title: 'A' }) + 100);
  });

  describe('of a chart and a roadmap', () => {
    const roadmap = { layout: 'roadmap', title: 'T', months: ['Jan', 'Feb'], lanes: [{ name: 'App', items: [{ t: 0, d: 1, lbl: 'Beta', state: 'done' }] }, { name: '', items: [] }] };
    const graphicOf = (slide, extra) => compile(slide, { ...context, ...extra }).find((el) => el.type === 'graphic').graphic;
    const labels = (slide, extra) => graphicOf(slide, extra).items.filter((it) => it.kind === 'text').map((it) => it.text);

    it('are the labels drawn in it, after the heading', () => {
      const chart = { layout: 'chart', chartType: 'bar', chart: { categories: ['N', 'S'], series: [{ name: 'A', values: [1, 2] }, { name: 'B', values: [2, 1] }] } };
      expect(keys(chart)).toEqual(['eyebrow', 'title', 'sub', 'chart.categories.0', 'chart.categories.1', 'chart.series.0.name', 'chart.series.1.name']);
      expect(keys({ ...chart, chartType: 'donut' }).slice(3)).toEqual(['chart.categories.0', 'chart.categories.1']);
      expect(keys(roadmap).slice(2)).toEqual(['months.0', 'months.1', 'lanes.0.name', 'lanes.0.items.0.lbl', 'lanes.1.name']);
      expect(fieldsOf(roadmap).find((f) => f.key === 'lanes.0.items.0.lbl')).toMatchObject({ words: 'Beta', closed: false });
    });

    it('are each a text box of one line where the label is drawn, that the layout does not draw itself', () => {
      const { elements, fields } = compileLayout({ id: 's', ...roadmap }, context, metrics);
      const graphic = elements.find((el) => el.type === 'graphic'), scale = graphic.w / graphic.graphic.w;
      for (const { key, el } of fields.slice(2)) {
        expect(elements).not.toContain(el);
        const { nowrap, ...box } = el;
        expect(isValidElement({ ...box, content: 'x' }), key).toBe(true);
        expect(nowrap, key).toBe(true);
      }
      const { el } = fields.find((f) => f.key === 'months.1'), it = graphic.graphic.items.find((i) => i.text === 'Feb');
      expect(el).toMatchObject({ content: 'Feb', color: '#888888', fontFamily: 'JetBrains Mono' });
      expect(el.fontSize).toBeCloseTo(16 * scale, 1);
      expect(el.x).toBeCloseTo(graphic.x + it.x * scale, 1);
      const { ascent } = metrics.font(el);
      expect(el.y + ascent + (el.h - ascent - metrics.font(el).descent) / 2).toBeCloseTo(graphic.y + it.y * scale, 0);
      // A centred one is centred on the point it is drawn round, and a bar's is in its own colour.
      const bar = compileLayout({ id: 's', layout: 'chart', chartType: 'bar' }, context, metrics);
      const drawn = bar.elements.find((e) => e.type === 'graphic'), q1 = bar.fields.find((f) => f.key === 'chart.categories.0').el;
      expect(q1.align).toBe('center');
      expect(q1.x + q1.w / 2).toBeCloseTo(drawn.x + (drawn.graphic.items.find((i) => i.text === 'Q1').x * drawn.w) / drawn.graphic.w, 1);
      expect(fields.find((f) => f.key === 'lanes.0.items.0.lbl').el.color).toBe('#ffffff');
    });

    it('are left out of the drawing while they are typed in, letter for letter', () => {
      const slide = { ...roadmap, months: ['Jan ', 'Feb'] };
      expect(labels(slide)).toEqual(['Jan', 'Feb', 'App', 'Beta', '']);
      expect(labels(slide, { typing: 'months.0' })).toEqual(['Feb', 'App', 'Beta', '']);
      expect(typing(slide, 'months.0').content).toBe('Jan ');
      expect(typing({ ...roadmap, months: ['', 'Feb'] }, 'months.0')).toMatchObject({ content: '' });
      // Not the name a series without one is drawn with.
      expect(typing({ layout: 'chart', chart: { categories: ['a'], series: [{ name: '', values: [1] }, { name: 'B', values: [1] }] } }, 'chart.series.0.name').content).toBe('');
      expect(typing({ layout: 'chart', chart: { categories: [2024], series: [] } }, 'chart.categories.0').content).toBe('2024');
    });
  });

  it('of true or false shows nothing, whatever runs spell the word', () => {
    const els = compile({ layout: 'table', title: 'T', columns: ['a'], rows: [[false]], fmt: { 'rows.0.0': { runs: [{ text: 'false', bold: true }] } } });
    expect(byContent(els, 'false')).toBeUndefined();
  });

  const typedIn = (slide, field, text) => fieldSlide(slide, openField(slide, field), [{ runs: [{ text }] }]);
  it('are all drawn, letter for letter, while they are typed in, with words or without', () => {
    const slides = [...SAMPLE_DECK.slides, { id: 'k', layout: 'kpi', title: 'T', kpis: [{}] }, { id: 'r', layout: 'risks', items: [{}] }, { id: 'b', layout: 'chart' }, { id: 'e', layout: 'table', columns: ['', ''], rows: [['', '']] }];
    for (const slide of slides.filter((s) => COMPILED_LAYOUTS.has(s.layout))) {
      for (const field of fieldsOf(slide)) {
        const { path } = field;
        for (const words of ['', 'A  b ']) {
          const { nowrap: _, ...el } = typing(typedIn(slide, field, words), path.join('.'));
          expect(el?.content.toLowerCase().startsWith(words.toLowerCase()), `${slide.layout} ${path}`).toBe(true);
          expect(words ? isValidElement(el) : el.w > 0 && el.h > 0, `${slide.layout} ${path} ${JSON.stringify(el)}`).toBe(true);
        }
      }
    }
  });

  it('stay where they are when typing in them starts', () => {
    for (const slide of SAMPLE_DECK.slides.filter((s) => COMPILED_LAYOUTS.has(s.layout))) {
      for (const field of fieldsOf(slide).filter((f) => f.el)) {
        expect(typing(typedIn(slide, field, field.words), field.path.join('.')), `${slide.layout} ${field.path}`).toEqual(field.el);
      }
    }
  });
});
