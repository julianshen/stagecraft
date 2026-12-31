// Scene ↔ export parity (docs/CANVAS-EDITOR.md §6, decision 8): a template layout exports what the canvas compiles it
// to (core lib/slideLayouts.js), read back from the real pptxgenjs writer's XML: the same frames, text and run styles.
import { describe, expect, it } from 'vitest';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';
import { layoutElements, COMPILED_LAYOUTS } from '@stagecraft/core/lib/slideLayouts.js';
import { chartGraphic, roadmapGraphic } from '@stagecraft/core/lib/chartGraphic.js';
import { cssHex, pptxHex } from '@stagecraft/core/lib/color.js';
import { shapeDef } from '@stagecraft/core/lib/shapes.js';
import { fakeMetrics } from '../../../../tests/helpers/fakeTextMetrics.js';
import { A, P, EMU_PER_PX, all, exportedSlides } from '../../../../tests/helpers/pptxXml.js';

const THEME = { indigo: '#7C5FDC', emerald: '#2ECC71' };

const first = (node, ns, tag) => all(node, ns, tag)[0];
const attr = (node, name) => (node?.hasAttribute(name) ? Number(node.getAttribute(name)) : null);
const colorOf = (node) => first(node, A, 'srgbClr')?.getAttribute('val');
const childNamed = (node, tag) => [...node.children].find((c) => c.localName === tag);

const exportSlides = (deck, options) => exportedSlides(deck, { textMetrics: fakeMetrics, ...options });
const deckOf = (slide, over) => ({ title: 'Deck', author: 'Ada', theme: 'indigo', ...over, sections: [{ id: 's', name: 'Market', slides: [slide.id] }], slides: [slide] });
const exportOne = async (slide, over) => (await exportSlides(deckOf(slide, over)))[0];

// A drawn object as the file has it, in slide px.
function read(sp) {
  const xfrm = first(sp, A, 'xfrm') ?? first(sp, P, 'xfrm');
  const off = first(xfrm, A, 'off'), ext = first(xfrm, A, 'ext');
  const spPr = childNamed(sp, 'spPr'), bodyPr = first(sp, A, 'bodyPr'), rPr = first(sp, A, 'rPr');
  const fill = spPr && childNamed(spPr, 'solidFill'), ln = spPr && childNamed(spPr, 'ln');
  return {
    kind: sp.localName, x: attr(off, 'x') / EMU_PER_PX, y: attr(off, 'y') / EMU_PER_PX, w: attr(ext, 'cx') / EMU_PER_PX, h: attr(ext, 'cy') / EMU_PER_PX,
    preset: first(sp, A, 'prstGeom')?.getAttribute('prst'), adj: Number(/val (\d+)/.exec(first(sp, A, 'gd')?.getAttribute('fmla') ?? '')?.[1] ?? NaN),
    fill: fill && colorOf(fill), line: ln && colorOf(ln),
    alpha: attr(first(sp, A, 'alpha'), 'val'),
    text: all(sp, A, 't').map((t) => t.textContent).join(''),
    size: attr(rPr, 'sz'), bold: attr(rPr, 'b') === 1, italic: attr(rPr, 'i') === 1, underline: rPr?.getAttribute('u') === 'sng', spacing: attr(rPr, 'spc'),
    ink: rPr && colorOf(rPr), face: rPr && first(rPr, A, 'latin')?.getAttribute('typeface'),
    insets: ['lIns', 'tIns', 'rIns', 'bIns'].map((n) => attr(bodyPr, n)), anchor: bodyPr?.getAttribute('anchor'), wrap: bodyPr?.getAttribute('wrap'),
    lineSpacing: attr(first(sp, A, 'spcPct'), 'val'),
  };
}
const objects = (doc) => [...first(doc, P, 'spTree').children].filter((n) => ['sp', 'graphicFrame', 'cxnSp'].includes(n.localName)).map(read);

const near = (got, want, tol, what) => expect(Math.abs(got - want), `${what}: ${got} ≈ ${want}`).toBeLessThanOrEqual(tol);
function expectFrame(got, want) {
  for (const k of ['x', 'y', 'w', 'h']) near(got[k], want[k], 0.03, `${got.text || got.preset} ${k}`);
}
function expectText(got, box) {
  const el = { ...box, ...box.paragraphs?.[0].runs[0] }; // `got` has the type of its first run
  expect(got.text).toBe(el.content);
  near(got.size, el.fontSize * 37.5, 1, `${el.content} size`); // hundredths of a point, at 0.375 pt to the px
  expect(got).toMatchObject({ bold: el.bold, italic: !!el.italic, underline: !!el.underline, ink: pptxHex(el.color), face: el.fontFamily ? 'Courier New' : 'Inter' });
  near(got.spacing ?? 0, (el.letterSpacing ?? 0) * 37.5, 1, `${el.content} letter spacing`);
  near(got.alpha ?? 100000, (el.opacity ?? 100) * 1000, 1, `${el.content} opacity`);
}

const sample = (layout) => SAMPLE_DECK.slides.find((s) => s.layout === layout);
const SLIDES = [
  ...[...COMPILED_LAYOUTS].map(sample),
  { ...sample('cover'), id: 'accent', bg: 'accent' },
  { ...sample('cover'), id: 'cream', bg: 'cream', eyebrow: 'Board', kicker: 'Draft' },
  { ...sample('text'), id: 'fmt', fmt: { title: { color: '#ff0000', italic: true, underline: true }, body: { fontSize: 50, bold: true } } },
  { ...sample('kpi'), id: 'kpi-null', kpis: [null, ...sample('kpi').kpis], fmt: { 'kpis.1.val': { fontSize: 90 } } },
  { ...sample('thanks'), id: 'thanks-fmt', fmt: { title: { fontSize: 100 } } },
];

describe('a template layout exports its compiled scene', () => {
  it.each(SLIDES.map((s) => [s.layout, s.id, s]))('%s (%s): the same frames, text and shapes in the same order', async (_, __, slide) => {
    const deck = deckOf(slide, { theme: 'emerald' });
    const elements = layoutElements(slide, { deck, sectionName: 'Market', num: 1, total: 1, accent: THEME.emerald, marks: true, grid: true }, fakeMetrics);
    const got = objects(await exportOne(slide, { theme: 'emerald' }));
    const graphicAt = elements.findIndex((el) => el.type === 'graphic');
    // A roadmap is many shapes (its own test below); everything round it is one to one.
    const wide = slide.layout === 'roadmap' ? got.length - elements.length + 1 : 1;
    const one = graphicAt < 0 ? got : [...got.slice(0, graphicAt), null, ...got.slice(graphicAt + wide)];
    expect(one.length).toBe(elements.length);
    elements.forEach((el, i) => {
      const obj = one[i];
      if (!obj) return;
      expectFrame(obj, el);
      if (el.type === 'grid') { expect(obj.kind).toBe('graphicFrame'); return; }
      if (el.type === 'text') {
        expectText(obj, el);
        expect(obj.insets).toEqual([0, 0, 0, 0]);
        expect(obj.anchor).toBe(el.valign === 'middle' ? 'ctr' : 't');
        near(obj.lineSpacing, (el.lineSpacing / 1.2) * 100000, 1, 'line spacing'); // PowerPoint's 100 % is 1.2 em
        return;
      }
      const { radius, round } = shapeDef(el.type);
      expect(obj.preset).toBe(round ? 'ellipse' : radius ? 'roundRect' : 'rect');
      if (radius) near((obj.adj / 100000) * Math.min(el.w, el.h), Math.min(radius, el.w / 2, el.h / 2), 0.1, 'corner');
      expect(obj.fill).toBe(pptxHex(el.fill));
      expect(obj.line ?? undefined).toBe(el.stroke && pptxHex(el.stroke));
    });
  });

  it('paints the background the layout has, an accent slide in the deck theme\'s accent', async () => {
    const bgOf = async (slide, over) => colorOf(first(await exportOne(slide, over), P, 'bg'));
    expect(await bgOf(sample('text'))).toBe('FFFFFF');
    expect(await bgOf({ ...sample('cover'), bg: 'cream' })).toBe('F5F1EA');
    expect(await bgOf(sample('thanks'))).toBe('15171C');
    expect(await bgOf({ ...sample('cover'), bg: 'accent' }, { theme: 'emerald' })).toBe('2ECC71');
  });

  it('tints the accents with the deck theme, indigo for an unknown one', async () => {
    const eyebrow = async (theme) => objects(await exportOne({ id: 'l', layout: 'list', title: 'T', eyebrow: 'Mine' }, { theme })).find((o) => o.text === 'MINE').ink;
    expect(await eyebrow('emerald')).toBe('2ECC71');
    expect(await eyebrow('constructor')).toBe('7C5FDC');
  });

  it('numbers a slide by its place in the whole deck, when only a range is exported', async () => {
    const slides = ['a', 'b', 'c'].map((id) => ({ id, layout: 'text', title: id }));
    const deck = { title: 'Deck', sections: [{ id: 's', name: 'S', slides: ['a', 'b', 'c'] }], slides };
    const [only] = await exportSlides(deck, { range: { from: 2, to: 2 } });
    expect(objects(only).map((o) => o.text)).toContain('02 / 03');
  });

  it('keeps a label that fills its box on one line, and lets other text wrap', async () => {
    const got = objects(await exportOne({ id: 't', layout: 'text', title: 'Title', body: 'Body' }));
    expect(got.find((o) => o.text === 'DECK').wrap).toBe('none'); // a box as wide as its words
    expect(got.find((o) => o.text === 'Title').wrap).toBe('square');
    expect(got.find((o) => o.text === 'Body').wrap).toBe('square');
    // Text that happens to fill its own column still wraps: only a box sized to its words does not.
    const width = fakeMetrics.lastLineWidth({ x: 0, y: 0, w: 1e6, h: 0, content: 'x', fontSize: 32 });
    const full = 'x'.repeat(Math.floor(1450 / width));
    const body = objects(await exportOne({ id: 't', layout: 'text', title: 'Title', body: full })).find((o) => o.text === full);
    expect(body.wrap).toBe('square');
  });

  it('exports with built-in text metrics when the host gives none (Node has no canvas)', async () => {
    const [doc] = await exportSlides(deckOf(sample('text')), { textMetrics: undefined });
    const got = objects(doc);
    expect(got.map((o) => o.text)).toContain(sample('text').title);
    for (const o of got) for (const k of ['x', 'y', 'w', 'h']) expect(Number.isFinite(o[k])).toBe(true);
  });
});

it('numbers the slides of a fractional range by the slides it exports', async () => {
  const slides = ['a', 'b', 'c'].map((id) => ({ ...sample('text'), id }));
  const deck = { ...deckOf(slides[0]), sections: [{ id: 's', name: 'Market', slides: ['a', 'b', 'c'] }], slides };
  const docs = await exportSlides(deck, { range: { from: 2.5, to: 2.5 } });
  expect(docs).toHaveLength(1);
  expect(objects(docs[0]).map((o) => o.text)).toContain('02 / 03');
});

describe('a field formatted in part', () => {
  const runsOf = (parent) => all(parent, A, 'r').map((r) => {
    const rPr = first(r, A, 'rPr');
    return [first(r, A, 't').textContent, attr(rPr, 'sz') / 37.5, attr(rPr, 'b') === 1, colorOf(rPr), first(rPr, A, 'latin').getAttribute('typeface')];
  });
  const fields = { title: 'Big news', eyebrow: 'Now on', fmt: { title: { runs: [{ text: 'Big ' }, { text: 'news', color: '#ff0000', fontSize: 40, bold: false }] }, eyebrow: { runs: [{ text: 'Now ', bold: true }, { text: 'on' }] } } };

  it('goes out as the runs it is drawn with, whatever the slide\'s own elements are called', async () => {
    const slide = { ...sample('list'), id: 's1', ...fields, elements: [{ id: 's1-layout-4', type: 'text', x: 0, y: 0, w: 100, h: 50, content: 'Mine', color: '#000000' }] };
    const doc = await exportOne(slide);
    const bodies = all(doc, P, 'sp').map(runsOf);
    expect(bodies).toContainEqual([['Big ', 84, true, '0A0A0B', 'Inter'], ['news', 40, false, 'FF0000', 'Inter']]);
    expect(bodies.find((runs) => runs[0]?.[0] === 'NOW ')).toEqual([['NOW ', 18, true, expect.any(String), 'Courier New'], ['ON', 18, false, expect.any(String), 'Courier New']]);
    expect(bodies.at(-1).map(([text]) => text)).toEqual(['Mine']);
    const names = all(doc, P, 'cNvPr').map((n) => n.getAttribute('name'));
    expect(new Set(names).size).toBe(names.length);
  });

  it('does not give a cell\'s own style to a run without it', async () => {
    const doc = await exportOne({ ...sample('table'), id: 't', columns: ['A'], rows: [['one two']], fmt: { 'rows.0.0': { italic: true, runs: [{ text: 'one ', bold: false, italic: false }, { text: 'two' }] } } });
    const styles = all(all(doc, A, 'tc').at(-1), A, 'rPr').map((rPr) => [attr(rPr, 'b') === 1, attr(rPr, 'i') === 1]);
    expect(styles).toEqual([[false, false], [true, true]]);
  });

  it('does in a table\'s cell too', async () => {
    const doc = await exportOne({ ...sample('table'), id: 't', columns: ['A', 'B'], rows: [['x', 'c d']], fmt: { 'rows.0.1': { underline: true, runs: [{ text: 'c ', underline: false }, { text: 'd', color: '#ff0000', fontSize: 40 }] } } });
    const cell = all(doc, A, 'tc').at(-1);
    expect(runsOf(cell)).toEqual([['c ', 26, false, '0A0A0B', 'Courier New'], ['d', 40, false, 'FF0000', 'Courier New']]);
    expect(all(cell, A, 'rPr').map((rPr) => rPr.getAttribute('u') === 'sng')).toEqual([false, true]);
    expect(all(cell, A, 'p')).toHaveLength(1);
    expect(all(cell, A, 'pPr')).toHaveLength(1);
  });
});

describe('the Table layout', () => {
  const slide = {
    id: 't', layout: 'table', title: 'T', columns: ['Segment', 'Growth'], rows: [['A', '+4%'], ['B', '-2%'], ['C', '', 'extra'], []],
    fmt: { 'rows.1.0': { italic: true, underline: true, color: '#ff0000', fontSize: 40 } },
  };
  const gridOf = async (s) => {
    const doc = await exportOne(s);
    const frame = first(doc, P, 'graphicFrame');
    return {
      ...read(frame),
      columns: all(frame, A, 'gridCol').map((c) => attr(c, 'w') / EMU_PER_PX),
      rows: all(frame, A, 'tr').map((tr) => ({ h: attr(tr, 'h') / EMU_PER_PX, cells: all(tr, A, 'tc') })),
    };
  };

  it('stays one native, editable table, at the size the layout draws it', async () => {
    const grid = layoutElements(slide, { deck: deckOf(slide), marks: true, grid: true, sectionName: 'Market', num: 1, total: 1 }, fakeMetrics).find((el) => el.type === 'grid');
    const got = await gridOf(slide);
    expectFrame(got, grid);
    got.columns.forEach((w, i) => near(w, grid.colW[i], 0.03, 'column'));
    got.rows.forEach((r, i) => near(r.h, grid.rows[i].h, 0.03, 'row'));
    const textOf = (r) => r.cells.map((c) => all(c, A, 't').map((t) => t.textContent).join(''));
    // A cell past the last column wraps onto a line of its own, as the layout's grid sets it.
    expect(got.rows.map(textOf)).toEqual([['SEGMENT', 'GROWTH'], ['A', '+4%'], ['B', '-2%'], ['C', ''], ['extra', ''], ['', '']]);
  });

  it('rules between rows, not inside one whose cells run onto a second line', async () => {
    const { rows } = await gridOf(slide);
    const ruled = (r, side) => rows[r].cells.map((c) => !!first(first(first(c, A, 'tcPr'), A, side), A, 'solidFill'));
    expect([ruled(3, 'lnT'), ruled(3, 'lnB')]).toEqual([[true, true], [false, false]]); // C, and under it "extra"
    expect([ruled(4, 'lnT'), ruled(4, 'lnB')]).toEqual([[false, false], [true, true]]);
    expect([ruled(1, 'lnT'), ruled(1, 'lnB')]).toEqual([[true, true], [true, true]]);
    const pads = (r) => ['marT', 'marB'].map((k) => attr(first(rows[r].cells[0], A, 'tcPr'), k) / EMU_PER_PX);
    expect([pads(1), pads(3), pads(4)]).toEqual([[0, 0], [28, 0], [0, 28]]); // each line stays against the other
  });

  it('sets the header\'s cells at its top and a row\'s in its middle, as the canvas does', async () => {
    const { rows } = await gridOf(slide);
    const cell = (r) => first(rows[r].cells[0], A, 'tcPr');
    expect([cell(0).getAttribute('anchor'), attr(cell(0), 'marT') / EMU_PER_PX]).toEqual(['t', 22]);
    expect(cell(1).getAttribute('anchor')).toBe('ctr');
  });

  it('spaces a cell\'s lines as the layout does', async () => {
    const s = { ...slide, fmt: { 'rows.0.1': { fontSize: 12 } } };
    const cells = layoutElements(s, { deck: deckOf(s), marks: true, grid: true, sectionName: 'Market', num: 1, total: 1 }, fakeMetrics).find((el) => el.type === 'grid').rows.map((r) => r.cells);
    const { rows } = await gridOf(s);
    for (const [r, c] of [[0, 0], [1, 0], [1, 1]]) {
      near(attr(first(rows[r].cells[c], A, 'spcPct'), 'val'), (cells[r][c].lineSpacing / 1.2) * 100000, 1, `cell ${r},${c}`);
    }
  });

  it('sets each cell as the layout does: faces, colours by sign, and its own formatting', async () => {
    const { rows } = await gridOf(slide);
    const run = (r, c) => { const p = first(rows[r].cells[c], A, 'rPr'); return { ink: colorOf(p), size: attr(p, 'sz'), bold: attr(p, 'b') === 1, face: first(p, A, 'latin').getAttribute('typeface') }; };
    expect(run(0, 0)).toEqual({ ink: '666666', size: 675, bold: false, face: 'Courier New' });
    expect(run(1, 0)).toEqual({ ink: '0A0A0B', size: 975, bold: true, face: 'Inter' });
    expect(run(1, 1).ink).toBe('006A2F');
    expect(run(2, 1).ink).toBe('C53637');
    expect(run(2, 0)).toMatchObject({ ink: 'FF0000', size: 1500 });
    const styled = first(rows[2].cells[0], A, 'rPr');
    expect([styled.getAttribute('i'), styled.getAttribute('u')]).toEqual(['1', 'sng']);
    const fills = rows.map((r) => colorOf(childNamed(childNamed(r.cells[0], 'tcPr'), 'solidFill')));
    expect(fills).toEqual(['F8F5EE', 'FFFFFF', 'FFFFFF', 'FFFFFF', 'FFFFFF', 'FFFFFF']);
  });
});

describe('the Chart layout', () => {
  it('stays one native chart, where the layout draws the graphic', async () => {
    for (const chartType of ['line', 'bar', 'area', 'donut']) {
      const slide = { ...sample('chart'), chartType };
      const deck = deckOf(slide);
      const g = layoutElements(slide, { deck, sectionName: 'Market', num: 1, total: 1 }, fakeMetrics).find((el) => el.type === 'graphic');
      expect(g.graphic).toEqual(chartGraphic(slide));
      const frames = objects(await exportOne(slide)).filter((o) => o.kind === 'graphicFrame');
      expect(frames).toHaveLength(1);
      expectFrame(frames[0], { ...g, h: Math.min(g.h, 1040 - g.y) }); // a donut's drawing is taller than the slide has room for
    }
  });

  it('keeps the chart on the slide, however far down its heading pushes it', async () => {
    const slide = { ...sample('chart'), chartType: 'donut', title: 'A long heading '.repeat(20) };
    const [frame] = objects(await exportOne(slide, { headingScale: 1.6 })).filter((o) => o.kind === 'graphicFrame');
    expect(frame.y + frame.h).toBeLessThanOrEqual(1080.1);
    expect(frame.h).toBeGreaterThanOrEqual(199);
  });
});

describe('the Roadmap layout', () => {
  const slide = {
    id: 'r', layout: 'roadmap', title: 'R', months: ['W1', 'W2', 'W3'], todayIndex: 1.5,
    lanes: [{ name: 'Core', items: [{ t: 0, d: 2, lbl: 'Ship', state: 'done' }, { t: 2, d: 1, lbl: 'Later', state: 'planned' }, { t: 1, d: 1, lbl: '', state: 'inflight' }] }],
  };

  it('draws the canvas\'s own geometry as native shapes, in the colours on screen', async () => {
    const at = layoutElements(slide, { deck: deckOf(slide), sectionName: 'Market', num: 1, total: 1 }, fakeMetrics).find((el) => el.type === 'graphic');
    const k = at.w / at.graphic.w;
    const got = objects(await exportOne(slide));
    const { items } = roadmapGraphic(slide);
    for (const it of items.filter((i) => i.kind === 'rect')) {
      const want = { x: at.x + it.x * k, y: at.y + it.y * k, w: it.w * k, h: it.h * k };
      const bar = got.find((o) => o.preset === 'roundRect' && Math.abs(o.x - want.x) < 0.1 && Math.abs(o.y - want.y) < 0.1);
      expectFrame(bar, want);
      expect(bar.fill).toBe(pptxHex(cssHex(it.fill)));
      expect(bar.alpha ?? 100000).toBe((it.opacity ?? 1) * 100000);
    }
    for (const it of items.filter((i) => i.kind === 'line')) {
      expect(got.some((o) => o.preset === 'line' && o.line === pptxHex(cssHex(it.stroke)) && Math.abs(o.x - (at.x + it.x1 * k)) < 0.1 && Math.abs(o.y - (at.y + it.y1 * k)) < 0.1)).toBe(true);
    }
    // Each label's baseline is where the canvas has it: its box starts the font's ascent above.
    for (const it of items.filter((i) => i.kind === 'text' && i.text)) {
      const size = it.font.fontSize * k;
      const label = got.find((o) => o.text === it.text);
      near(label.x, at.x + it.x * k, 0.1, `${it.text} x`);
      near(label.y + Math.round(size * 0.8), at.y + it.y * k, 0.6, `${it.text} baseline`);
      expect(label).toMatchObject({ wrap: 'none', ink: pptxHex(cssHex(it.fill)) });
    }
    expect(got.filter((o) => o.kind === 'sp' && !o.text && o.preset === 'rect' && o.w > 0 && !o.fill)).toEqual([]); // no empty text box for an unlabelled bar
  });

  it('dashes the TODAY marker', async () => {
    const doc = await exportOne(slide);
    expect(all(doc, A, 'prstDash').map((d) => d.getAttribute('val'))).toContain('dash');
  });
});

describe('a free-form element exports as the canvas draws it', () => {
  const blank = async (el) => objects(await exportOne({ id: 'b', layout: 'blank', elements: [el] }))[0];

  it('text: no insets, and its line spacing against PowerPoint\'s single line of 1.2 em', async () => {
    const got = await blank({ id: 't', type: 'text', x: 0, y: 0, w: 200, h: 80, content: 'Hi', fontSize: 40, lineSpacing: 1.8 });
    expect(got.insets).toEqual([0, 0, 0, 0]);
    expect(got.lineSpacing).toBe(150000);
    expect((await blank({ id: 'd', type: 'text', x: 0, y: 0, w: 200, h: 80, content: 'Hi' })).lineSpacing).toBe(100000);
  });

  it('a rounded box: the corner radius the canvas gives it, at most half its shorter side', async () => {
    const corner = async (type, w, h) => { const o = await blank({ id: 's', type, x: 0, y: 0, w, h, fill: '#112233' }); return [o.preset, Math.round((o.adj / 100000) * Math.min(w, h))]; };
    expect(await corner('shape', 600, 400)).toEqual(['roundRect', 8]);
    expect(await corner('rounded', 600, 400)).toEqual(['roundRect', 28]);
    expect(await corner('rounded', 600, 20)).toEqual(['roundRect', 10]);
    expect((await blank({ id: 's', type: 'rect', x: 0, y: 0, w: 60, h: 60, fill: '#112233' })).preset).toBe('rect');
  });
});
