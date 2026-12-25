// K3: a template layout compiles to ordinary elements (text boxes and shapes) that the canvas draws with the element
// painter, so a layout slide needs no DOM. The DOM renderer is the reference: drawn as a Blank slide, the compiled
// elements put every word where the layout puts it (the comparison "Unlock layout" makes, tests/unlock-layout), and
// their shapes are the boxes and circles Unlock reads off the drawn layout.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup } from '@testing-library/react';

import { draw, textRuns } from './helpers/slideRuns.jsx';
import { near } from './helpers/pixels.js';
import { hexToRgb } from '../packages/core/src/lib/color.js';
import { SAMPLE_DECK } from '../packages/core/src/data/deck.js';
import { isValidElement } from '../packages/core/src/lib/deckUtils.js';
import { unlockSlide } from '../packages/react/src/lib/unlockLayout.js';
import { layoutElements, layoutBackground, COMPILED_LAYOUTS } from '../packages/renderer/src/canvas/layouts.js';
import { textMetrics } from '../packages/renderer/src/canvas/paint.js';
import { injectChromeSheets } from './helpers/chromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';

beforeAll(() => injectChromeSheets(slidesCss));
afterEach(cleanup);

const CONTEXT = { deck: SAMPLE_DECK, sectionName: 'Market', num: 3, total: 14 };

const rgbOf = (hex) => Object.values(hexToRgb(hex));
const close = (a, b) => (a === undefined || b === undefined ? a === b : near(rgbOf(a), rgbOf(b), 1));

const sample = (layout) => SAMPLE_DECK.slides.find((s) => s.layout === layout);
const LONG = 'A title long enough that it has to wrap onto a second line at this size';
const SLIDES = [
  ...SAMPLE_DECK.slides.filter((s) => COMPILED_LAYOUTS.has(s.layout)),
  { ...sample('cover'), id: 'cover-accent', bg: 'accent', eyebrow: 'Board review', title: LONG },
  { ...sample('cover'), id: 'cover-cream', bg: 'cream', kicker: undefined, subtitle: '' },
  // The top row is a flex row: a long label takes what the short one leaves, past the middle.
  { ...sample('cover'), id: 'cover-long-kicker', kicker: 'A kicker long enough to run well past the middle of the row, as the short title leaves room' },
  { ...sample('divider'), id: 'divider-long', title: LONG, bg: 'dark' },
  { ...sample('text'), id: 'text-long', title: LONG, body: `${LONG}. ${LONG}.\nA second paragraph.` },
  { ...sample('agenda'), id: 'agenda-fmt', fmt: { title: { color: '#ff0000' }, 'items.0.t': { fontSize: 48, italic: true }, 'items.1.d': { bold: true } } },
  { ...sample('list'), id: 'list-odd', items: ['One', { not: 'text' }, null, 'A list item long enough that it has to wrap onto a second line when it is set at this size'] },
  { ...sample('thanks'), id: 'thanks-plain', subtitle: undefined, eyebrow: '' },
  { ...sample('thanks'), id: 'thanks-fmt', title: 'Hi', fmt: { title: { fontSize: 58, color: '#ff0000' } } },
  // A formatted title of only spaces shows just the full stop; a long one wraps, and the stop follows its last line.
  { ...sample('thanks'), id: 'thanks-fmt-blank', title: '   ', fmt: { title: { color: '#ff0000' } } },
  // (Bold, so both sides measure the run at 700: the canvas sets 500 and 600 as regular and bold until officeview's
  // font shorthand takes a numeric weight, which moves a 220 px line by a few px.)
  { ...sample('thanks'), id: 'thanks-fmt-wrap', title: 'Thank you all so much', fmt: { title: { color: '#ff0000', bold: true } } },
  // A formatted size moves what depends on it: a smaller item meets its number's baseline, a bigger body its margin.
  { ...sample('list'), id: 'list-small-item', fmt: { 'items.0': { fontSize: 18 } } },
  { ...sample('text'), id: 'text-big-body', fmt: { body: { fontSize: 72 } } },
  // An empty title is an empty heading, whose margins collapse with the eyebrow's.
  { ...sample('list'), id: 'list-no-title', title: '' },
  { ...sample('text'), id: 'text-no-title', title: '' },
  // The boxed layouts (K3.2).
  { ...sample('kpi'), id: 'kpi-odd', title: LONG, note: 'a note', kpis: [{ label: 'Bad', val: '-3', delta: 'down', good: false }, null, { label: 'Plain', val: '7', delta: '', target: 'no colour' }, { label: 'A label long enough to share the row', val: '12', delta: 'a long delta too' }] },
  { ...sample('kpi'), id: 'kpi-fmt', note: '', fmt: { 'kpis.0.val': { fontSize: 90, color: '#ff0000' }, 'kpis.1.label': { bold: true } } },
  { ...sample('split'), id: 'split-odd', title: LONG, body: `${LONG}. ${LONG}.`, stats: [{ lbl: 'Down', val: '-12%' }, null, { lbl: 'A label long enough to wrap beside its value', val: '1.2k' }] },
  { ...sample('split'), id: 'split-fmt', fmt: { body: { fontSize: 40 }, 'stats.0.val': { fontSize: 40 } } },
  { ...sample('risks'), id: 'risks-odd', items: [{ sev: 'high', t: LONG, d: `${LONG}. ${LONG}.` }, null, { sev: 'med', t: 'No description' }, { t: 'No severity', d: 'd' }, { sev: 'odd', t: 'Unknown severity', d: 'd' }] },
  { ...sample('table'), id: 'table-six', columns: ['Segment', 'Revenue', 'Growth', 'Share', 'Margin', 'Status'], rows: [['Enterprise', '$4.2M', '+18%', '42%', '31%', 'On track'], ['SMB', '$1.1M', '-4%', '11%', '12%', 'At risk']] },
  { ...sample('table'), id: 'table-fmt', fmt: { 'rows.0.1': { fontSize: 40 }, 'rows.1.2': { fontSize: 14, bold: true }, 'columns.0': { color: '#ff0000' } } },
  // The chart and roadmap (K3.3): their graphic is held to its SVG by tests/graphic-paint; here, what is round it.
  { ...sample('chart'), id: 'chart-donut', chartType: 'donut', title: LONG, sub: 'A subtitle of its own' },
  { ...sample('chart'), id: 'chart-bar-fmt', chartType: 'bar', eyebrow: 'Mine', fmt: { sub: { fontSize: 40, color: '#ff0000' }, title: { bold: true } } },
  { ...sample('chart'), id: 'chart-untitled', title: '', chartType: 'area' },
  { ...sample('roadmap'), id: 'roadmap-long', title: LONG, months: ['W1', 'W2'], lanes: [{ name: 'Lane', items: [{ t: 0, d: 1, lbl: 'x', state: 'done' }] }] },
  { ...sample('table'), id: 'table-odd', title: '', columns: ['One', 'Two'], rows: [['a', 'b', 'an extra cell'], [], ['A cell long enough that it has to wrap onto a second line, and then onto a third, in a column half the table wide', '+1']] },
];

// The roadmap legend's swatches as drawn. Unlock (which leaves a roadmap locked) does not look inside a box with text
// of its own, as each legend entry is, so it reads no swatch; the DOM draws one, and so does the compiled slide.
function swatches(root) {
  const base = root.getBoundingClientRect();
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  return [...root.querySelectorAll('.slide span > span')].filter((el) => !el.textContent).map((el) => {
    const r = el.getBoundingClientRect();
    ctx.fillStyle = getComputedStyle(el).backgroundColor;
    ctx.fillRect(0, 0, 1, 1);
    const fill = `#${[...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    return { type: 'rect', x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height, fill };
  });
}

describe('a template layout compiled to elements', () => {
  it('covers every template layout', () => {
    expect([...COMPILED_LAYOUTS].sort()).toEqual(['agenda', 'chart', 'cover', 'divider', 'kpi', 'list', 'risks', 'roadmap', 'split', 'table', 'text', 'thanks']);
  });

  it.each(SLIDES.map((s) => [s.layout, s.id, s]))('draws %s (%s) as the layout does: every word in its place, the same shapes', (_, __, slide) => {
    const root = draw(slide, CONTEXT);
    // Unlock keeps the Table layout's grid a table element (whose cells textRuns leaves to it); compiled, it is the
    // boxes and text Unlock reads off a grid it cannot hold.
    root.querySelector('[data-unlock="table"]')?.removeAttribute('data-unlock');
    // A chart or roadmap is compiled to a graphic, held to its SVG pixel for pixel by tests/graphic-paint; here only
    // its box counts, and an empty box of its size leaves the words and shapes to what is round it.
    const base = root.getBoundingClientRect();
    const svgs = [...root.querySelectorAll('.slide svg')].map((svg) => {
      const r = svg.getBoundingClientRect();
      const hole = document.createElement('div'); // its space kept, its contents gone
      Object.assign(hole.style, { display: 'block', width: `${r.width}px`, height: `${r.height}px` });
      svg.replaceWith(hole);
      return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height };
    });
    const before = textRuns(root);
    const shapes = [...unlockSlide(root.querySelector('.slide'), slide).elements.filter((el) => el.type !== 'text'), ...swatches(root)];
    cleanup();

    const compiled = layoutElements(slide, CONTEXT, textMetrics());
    const graphics = compiled.filter((el) => el.type === 'graphic');
    expect(graphics.length).toBe(svgs.length);
    graphics.forEach((g, i) => {
      for (const k of ['x', 'y', 'w', 'h']) expect(Math.abs(g[k] - svgs[i][k]), `graphic ${k}`).toBeLessThanOrEqual(1);
    });
    const elements = compiled.filter((el) => el.type !== 'graphic');
    for (const el of elements) expect(isValidElement(el), JSON.stringify(el)).toBe(true);
    expect(new Set(elements.map((el) => el.id)).size).toBe(elements.length);
    const after = textRuns(draw({ id: slide.id, layout: 'blank', bgColor: layoutBackground(slide), elements }, CONTEXT));

    const words = (runs) => runs.map((r) => r.text.replace(/\s+/g, '').toLowerCase());
    expect(words(after)).toEqual(words(before));
    before.forEach((run, i) => {
      const got = after[i];
      expect(Math.abs(got.x - run.x), `${run.text} x`).toBeLessThanOrEqual(3);
      expect(Math.abs(got.y - run.y), `${run.text} y`).toBeLessThanOrEqual(3);
      expect(got.lines.length, `${run.text} lines`).toBe(run.lines.length);
      run.lines.forEach((line, n) => {
        const mine = got.lines[n];
        expect(Math.abs(mine.x - line.x), `${run.text} line ${n} x`).toBeLessThanOrEqual(3);
        expect(Math.abs(mine.y - line.y), `${run.text} line ${n} y`).toBeLessThanOrEqual(3);
        expect(Math.abs(mine.w - line.w), `${run.text} line ${n} w`).toBeLessThanOrEqual(Math.max(3, run.size * 0.35));
      });
      expect(got.size, `${run.text} size`).toBe(run.size);
      expect(got.weight, `${run.text} weight`).toBe(run.weight);
      // Colours within a level per channel: oklch is converted to hex, and alpha read back in 255ths.
      got.ink.forEach((v, c) => expect(Math.abs(v - run.ink[c]), `${run.text} ink ${got.ink} ≈ ${run.ink}`).toBeLessThanOrEqual(c < 3 ? 1 : 0.01));
    });

    const mine = elements.filter((el) => el.type !== 'text');
    expect(mine.map((el) => el.type)).toEqual(shapes.map((el) => el.type));
    shapes.forEach((want, i) => {
      for (const k of ['x', 'y', 'w', 'h']) expect(Math.abs(mine[i][k] - want[k]), `${want.type} ${i} ${k}`).toBeLessThanOrEqual(1);
      // Unlock reads a translucent colour back through a canvas pixel, so its alpha is in 255ths: one level apart.
      expect(close(mine[i].fill, want.fill), `${want.type} ${i} fill ${mine[i].fill} ≈ ${want.fill}`).toBe(true);
      expect(close(mine[i].stroke, want.stroke), `${want.type} ${i} stroke ${mine[i].stroke} ≈ ${want.stroke}`).toBe(true);
    });
  });
});
