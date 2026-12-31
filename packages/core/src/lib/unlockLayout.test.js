// "Unlock layout": a layout slide becomes a Blank slide of the elements its layout compiles to. That it looks the same
// is pinned in headless Chromium by tests/unlock-layout.browser.test.jsx.
import { describe, it, expect } from 'vitest';
import { canUnlock, unlockSlide } from './unlockLayout.js';
import { layoutBackground, layoutElements } from './slideLayouts.js';
import { SAMPLE_DECK } from '../data/deck.js';
import { isValidElement } from './deckUtils.js';
import { fakeMetrics as metrics } from '../../../../tests/helpers/fakeTextMetrics.js';

const context = { deck: SAMPLE_DECK, sectionName: 'Market', num: 3, total: 14, height: 1080 };
const unlock = (slide, ctx = context) => unlockSlide(slide, ctx, metrics);
const sample = (layout) => SAMPLE_DECK.slides.find((s) => s.layout === layout);
const unlockable = SAMPLE_DECK.slides.filter(canUnlock);
const texts = (slide) => slide.elements.filter((el) => el.type === 'text').map((el) => el.content);

describe('canUnlock', () => {
  it('is offered for the layouts made of text and shapes, not for Chart, Roadmap, Blank or one it does not know', () => {
    expect(new Set(unlockable.map((s) => s.layout))).toEqual(new Set(['agenda', 'cover', 'divider', 'kpi', 'list', 'risks', 'split', 'table', 'text', 'thanks']));
    for (const slide of [{ layout: 'chart' }, { layout: 'roadmap' }, { layout: 'blank' }, { layout: 'nope' }, {}, undefined]) expect(canUnlock(slide)).toBe(false);
  });
});

describe('unlockSlide', () => {
  it.each(unlockable.map((s) => [s.id, s]))('turns %s into a Blank slide of valid elements, each with an id of its own', (_, slide) => {
    const unlocked = unlock(slide);
    expect(unlocked).toMatchObject({ id: slide.id, layout: 'blank', bgColor: layoutBackground(slide) });
    expect(unlocked.elements.length).toBeGreaterThan(0);
    for (const el of unlocked.elements) expect(isValidElement(el), JSON.stringify(el)).toBe(true);
    expect(new Set(unlocked.elements.map((el) => el.id)).size).toBe(unlocked.elements.length);
  });

  it('has the elements the layout compiles to, at the slide\'s height', () => {
    const strip = (els) => els.map(({ id, x, w, ...el }) => el);
    for (const height of [1080, 1440]) {
      const ctx = { ...context, height };
      expect(strip(unlock(sample('cover'), ctx).elements)).toEqual(strip(layoutElements(sample('cover'), ctx, metrics)));
    }
  });

  it.each([['text', sample('text')], ['a table no element can hold', { ...sample('table'), columns: [] }]])('gives a label as wide as its one line a pixel of slack, so that it does not wrap: %s', (_, slide) => {
    const page = (els) => els.find((el) => el.content === '03 / 14');
    expect(page(unlock(slide).elements).w).toBe(page(layoutElements(slide, context, metrics)).w + 1);
  });

  it('makes a text with no right edge of its own as wide as its line, so that there is room to move it', () => {
    const byContent = (slide) => Object.fromEntries(unlock(slide).elements.filter((el) => el.type === 'text').map((el) => [el.content, el]));
    for (const [slide, content] of [
      [{ ...sample('thanks'), title: 'Bye' }, 'Bye.'], [{ ...sample('thanks'), subtitle: 'So long' }, 'So long'], [{ ...sample('thanks'), eyebrow: 'END' }, 'END'],
      [{ ...sample('divider'), title: 'Part' }, 'Part'], [{ ...sample('divider'), chapter: '07' }, '07'],
      [{ ...sample('cover'), title: 'Hi' }, 'Hi'], [{ ...sample('cover'), subtitle: 'Sub' }, 'Sub'], [{ ...sample('cover'), eyebrow: 'Eye' }, 'Eye'],
    ]) {
      const el = byContent(slide)[content];
      expect(el.x, content).toBe(80);
      expect(el.w, content).toBe(Math.ceil(metrics.lastLineWidth({ ...el, w: 1840 })) + 1);
    }
    // The divider's page number ends at the margin.
    const page = byContent(sample('divider'))['03 / 14'];
    expect(page.w).toBeLessThan(100);
    expect(page.x + page.w).toBeCloseTo(1840, 1);
  });

  it('keeps the width of such a text where it wraps, and of one in a column', () => {
    const long = 'A title long enough that it has to wrap onto a second line at this size';
    expect(unlock({ ...sample('cover'), title: long }).elements.find((el) => el.content === long).w).toBe(1500);
    expect(unlock({ ...sample('text'), title: 'Hi' }).elements.find((el) => el.content === 'Hi').w).toBe(1500);
  });

  it('keeps a title formatted in part as one text box of runs', () => {
    const runs = [{ text: 'Say ' }, { text: 'it', color: '#ff0000' }, { text: ' louder', bold: false }];
    const slide = { ...sample('text'), title: 'Say it louder', fmt: { title: { color: '#00aa00', runs } } };
    const title = unlock(slide).elements.find((el) => el.content === 'Say it louder');
    expect(title).toMatchObject({ fontSize: 84, bold: true, color: '#00aa00', paragraphs: [{ runs }] });
  });

  it('turns the Table layout\'s grid into one table element with its cells, in the grid\'s box', () => {
    const slide = sample('table');
    const { elements } = unlock(slide);
    const tables = elements.filter((el) => el.type === 'table');
    expect(tables).toHaveLength(1);
    expect(tables[0]).toMatchObject({ columns: slide.columns.map(String), rows: slide.rows.map((row) => row.map(String)) });
    expect('fmt' in tables[0]).toBe(false);
    const grid = layoutElements(slide, context, metrics).find((el) => el.stroke); // the white box it is drawn in
    for (const k of ['x', 'y', 'w', 'h']) expect(tables[0][k], k).toBeCloseTo(grid[k], 1);
    expect(elements.at(-1)).toBe(tables[0]); // and none of its cells as boxes
  });

  it('fills a short row of the table up with empty cells', () => {
    const table = unlock({ ...sample('table'), columns: ['A', 2], rows: [['a'], 'junk'] }).elements.find((el) => el.type === 'table');
    expect(table).toMatchObject({ columns: ['A', '2'], rows: [['a', ''], ['', '']] });
  });

  it('keeps the formatting of the cells, and none of anything else', () => {
    const base = { ...sample('table'), columns: ['One', 'Two'], rows: [['a', 'bc']] };
    const cells = { 'columns.0': { italic: true }, 'rows.0.1': { runs: [{ text: 'b', bold: true }, { text: 'c' }] } };
    const slide = { ...base, fmt: { ...cells, title: { bold: true }, 'columns.99': { bold: true }, 'columns.1': { bold: 'junk' } } };
    expect(unlock(slide).elements.find((el) => el.type === 'table').fmt).toEqual(cells);
  });

  it('keeps the cells as text boxes when the grid holds more than a table element can', () => {
    const base = sample('table');
    const last = base.columns.map((_, i) => `last${i}`);
    const unlocked = unlock({ ...base, rows: [...Array.from({ length: 20 }, () => base.rows[0]), last] });
    expect(unlocked.elements.some((el) => el.type === 'table')).toBe(false);
    for (const el of unlocked.elements) expect(isValidElement(el), JSON.stringify(el)).toBe(true);
    for (const cell of last) expect(texts(unlocked)).toContain(cell);
  });

  it('keeps the slide\'s notes, transition and builds, and the elements it already had, above the unlocked content', () => {
    const own = { title: 'Hello', notes: 'Say hello', transition: { type: 'fade', duration: 400 }, builds: [{ type: 'fadeIn' }] };
    const mine = { id: 'mine', type: 'rect', x: 10, y: 10, w: 100, h: 100, fill: '#ff0000' };
    const { elements, ...unlocked } = unlock({ ...sample('cover'), ...own, eyebrow: 'Gone', sectionName: 'Market', elements: [mine] });
    expect(unlocked).toEqual({ id: 'cover', ...own, layout: 'blank', bgColor: layoutBackground(sample('cover')) });
    expect(elements.at(-1)).toBe(mine);
  });

  it('gives the new elements ids that none of the kept elements has, so unlocking again makes no twins', () => {
    const once = unlock(sample('cover'));
    const { elements } = unlock({ ...sample('cover'), elements: once.elements });
    expect(new Set(elements.map((el) => el.id)).size).toBe(elements.length);
    expect(elements.slice(-once.elements.length)).toEqual(once.elements);
  });
});
