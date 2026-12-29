// MOBILE U: "Unlock layout" turns a layout slide into a Blank slide whose content is ordinary elements (text boxes
// and shapes), measured from the slide as it is drawn, so it looks the same and every part of it can be moved.
import React, { useImperativeHandle } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { commands } from 'vitest/browser';

import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { useDeckHistory } from '../packages/react/src/hooks/useDeckHistory.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import { settledRect } from './helpers/settled.js';
import { SURFACES, useSurface } from './helpers/slideSurfaces.js';

import { Slide } from '../packages/react/src/components/slides/SlideRenderer.jsx';
import { draw, textRuns } from './helpers/slideRuns.jsx';
import { SAMPLE_DECK } from '../packages/core/src/data/deck.js';
import { isValidElement } from '../packages/core/src/lib/deckUtils.js';
import { isHexColor } from '../packages/core/src/lib/color.js';
import { unlockSlide, canUnlock, measureUnlocked } from '../packages/react/src/lib/unlockLayout.js';
import { injectChromeSheets } from './helpers/chromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';

beforeAll(() => injectChromeSheets(slidesCss));
afterEach(cleanup);

// Text cut off by its own box: every run whose glyphs (a range's box: the font's ascent to descent) reach past an
// ancestor inside the slide that clips (overflow other than visible), by more than a pixel. Blink rounds a font's
// ascent and descent to whole pixels (170 for 140 px Inter, against 169.5), so a box that holds the glyphs can read
// a pixel short of them.
function clippedRuns(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const cut = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.data.trim()) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const g = range.getBoundingClientRect();
    if (!g.width || !g.height) continue;
    for (let el = node.parentElement; el && el !== root; el = el.parentElement) {
      if (getComputedStyle(el).overflow === 'visible') continue;
      const c = el.getBoundingClientRect();
      if (g.top < c.top - 1 || g.bottom > c.bottom + 1) cut.push(`${node.data.trim()}: glyphs ${g.top.toFixed(2)}–${g.bottom.toFixed(2)}, box ${c.top.toFixed(2)}–${c.bottom.toFixed(2)}`);
      break;
    }
  }
  return cut;
}

const unlockable = SAMPLE_DECK.slides.filter(canUnlock);
// A Closing slide whose title carries its own size and colour; the full stop after it takes the heading's style.
const formattedThanks = { ...SAMPLE_DECK.slides.find((s) => s.layout === 'thanks'), id: 'thanks-fmt', title: 'Hi', fmt: { title: { fontSize: 58, color: '#ff0000' } } };

const RUNS = [{ text: 'Say ' }, { text: 'it', fontSize: 120, color: '#ff0000', underline: true }, { text: ' louder', bold: false, italic: true }];
const runsIn = (layout, fmt = {}) => ({ ...SAMPLE_DECK.slides.find((s) => s.layout === layout), id: `${layout}-runs`, title: 'Say it louder', fmt: { title: { ...fmt, runs: RUNS } } });

describe('unlocking a layout', () => {
  it('is offered for the layouts made of text and shapes, not for Chart, Roadmap or Blank', () => {
    expect(unlockable.map((s) => s.layout).sort()).toEqual(
      ['agenda', 'cover', 'divider', 'divider', 'divider', 'kpi', 'list', 'risks', 'split', 'table', 'text', 'thanks'].sort(),
    );
    expect(canUnlock({ layout: 'chart' })).toBe(false);
    expect(canUnlock({ layout: 'roadmap' })).toBe(false);
    expect(canUnlock({ layout: 'blank' })).toBe(false);
  });

  it.each([...unlockable, formattedThanks, runsIn('text'), runsIn('thanks')].map((s) => [s.layout, s.id, s]))('turns %s (%s) into a Blank slide of valid elements that draws its text in the same places', (_, __, slide) => {
    const before = textRuns(draw(slide));
    const unlocked = unlockSlide(document.querySelector('[data-testid="slide"] .slide'), slide);
    cleanup();

    expect(unlocked).toMatchObject({ id: slide.id, layout: 'blank' });
    expect(isHexColor(unlocked.bgColor)).toBe(true);
    expect(unlocked.elements.length).toBeGreaterThan(0);
    for (const el of unlocked.elements) expect(isValidElement(el), JSON.stringify(el)).toBe(true);
    expect(new Set(unlocked.elements.map((el) => el.id)).size).toBe(unlocked.elements.length);

    const after = textRuns(draw(unlocked));
    // A text box clips what it holds, so its box must hold the glyphs: a title's descenders (the "g" of a 140 px
    // heading set at 0.95 line height) were cut off.
    expect(clippedRuns(document.querySelector('[data-testid="slide"]'))).toEqual([]);
    // As read, not as stored: CSS uppercase becomes the letters themselves, and React splits `CHAPTER {n}`.
    const words = (runs) => runs.map((r) => r.text.replace(/\s+/g, '').toLowerCase());
    expect(words(after)).toEqual(words(before));
    before.forEach((run, i) => {
      const got = after[i];
      expect(Math.abs(got.x - run.x), `${run.text} x`).toBeLessThanOrEqual(3);
      expect(Math.abs(got.y - run.y), `${run.text} y`).toBeLessThanOrEqual(3);
      // Line by line, so a word that moved to another line shows. A text box keeps spaces as typed (pre-wrap),
      // so the space at a soft break stays on its line: a line may be up to one space wider, never otherwise.
      expect(got.lines.length, `${run.text} lines`).toBe(run.lines.length);
      run.lines.forEach((line, n) => {
        const mine = got.lines[n];
        expect(Math.abs(mine.x - line.x), `${run.text} line ${n} x`).toBeLessThanOrEqual(3);
        expect(Math.abs(mine.y - line.y), `${run.text} line ${n} y`).toBeLessThanOrEqual(3);
        expect(mine.w - line.w, `${run.text} line ${n} w`).toBeGreaterThanOrEqual(-3);
        expect(mine.w - line.w, `${run.text} line ${n} w`).toBeLessThanOrEqual(Math.max(3, run.size * 0.35));
      });
      expect(got.size, `${run.text} size`).toBe(run.size);
      expect(got.weight, `${run.text} weight`).toBe(run.weight);
    });
  });

  it('keeps a title formatted in part as one text box', () => {
    const slide = runsIn('text', { color: '#00aa00' });
    draw(slide);
    const { elements } = unlockSlide(document.querySelector('[data-testid="slide"] .slide'), slide);
    const title = elements.find((el) => el.content === 'Say it louder');
    expect(title).toMatchObject({ fontSize: 84, bold: true, color: '#00aa00', lineSpacing: 1 });
    expect(title.paragraphs).toEqual([{ runs: RUNS }]);
  });

  it('turns the Table layout\'s grid into one table element with its cells, in the grid\'s box', () => {
    const slide = SAMPLE_DECK.slides.find((s) => s.layout === 'table');
    const root = draw(slide);
    const grid = root.querySelector('[data-unlock="table"]');
    expect(grid).not.toBeNull();
    const base = root.getBoundingClientRect();
    const r = grid.getBoundingClientRect();
    const unlocked = unlockSlide(root.querySelector('.slide'), slide);

    const tables = unlocked.elements.filter((el) => el.type === 'table');
    expect(tables).toHaveLength(1);
    expect(tables[0]).toMatchObject({ columns: slide.columns.map(String), rows: slide.rows.map((row) => row.map(String)) });
    const want = { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height };
    for (const k of ['x', 'y', 'w', 'h']) expect(tables[0][k], k).toBeCloseTo(want[k], 1);
    const cells = new Set([...slide.columns, ...slide.rows.flat()].map(String));
    expect(unlocked.elements.filter((el) => el.type === 'text' && cells.has(el.content))).toEqual([]);
  });

  it('keeps the formatting of the cells, and none of anything else', () => {
    const base = SAMPLE_DECK.slides.find((s) => s.layout === 'table');
    const cells = { 'columns.0': { italic: true }, 'rows.1.1': { runs: [{ text: String(base.rows[1][1]).slice(0, 1), bold: true }, { text: String(base.rows[1][1]).slice(1) }] } };
    const slide = { ...base, fmt: { ...cells, title: { bold: true }, 'columns.99': { bold: true }, 'columns.1': { bold: 'junk' } } };
    draw(slide);
    const { elements } = unlockSlide(document.querySelector('[data-testid="slide"] .slide'), slide);
    const table = elements.find((el) => el.type === 'table');
    expect(table.fmt).toEqual(cells);
    expect(isValidElement(table)).toBe(true);
    expect('fmt' in unlockSlide(document.querySelector('[data-testid="slide"] .slide'), base).elements.find((el) => el.type === 'table')).toBe(false);
  });

  it('keeps the cells as text boxes when the grid holds more than a table element can', () => {
    const base = SAMPLE_DECK.slides.find((s) => s.layout === 'table');
    const rows = Array.from({ length: 21 }, (_, i) => base.rows[i % base.rows.length]);
    rows[20] = base.columns.map((_, i) => `last${i}`);
    const slide = { ...base, rows };
    draw(slide);
    const unlocked = unlockSlide(document.querySelector('[data-testid="slide"] .slide'), slide);
    expect(unlocked.elements.some((el) => el.type === 'table')).toBe(false);
    const texts = unlocked.elements.filter((el) => el.type === 'text').map((el) => el.content.toLowerCase());
    // Every cell of the last row is there as text, so none was cut at the table element's limit.
    for (const cell of slide.rows.at(-1)) expect(texts).toContain(String(cell).toLowerCase());
  });

  it('keeps the elements the slide already had, above the unlocked content, its notes, transition and builds', () => {
    const slide = {
      ...SAMPLE_DECK.slides.find((s) => s.layout === 'cover'), notes: 'Say hello',
      transition: { type: 'fade', duration: 400 }, builds: [{ type: 'fadeIn' }, { type: 'riseIn' }],
      elements: [{ id: 'mine', type: 'rect', x: 10, y: 10, w: 100, h: 100, fill: '#ff0000' }],
    };
    draw(slide);
    const unlocked = unlockSlide(document.querySelector('[data-testid="slide"] .slide'), slide);
    expect(unlocked.notes).toBe('Say hello');
    expect(unlocked.transition).toEqual(slide.transition);
    expect(unlocked.builds).toEqual(slide.builds);
    expect(unlocked.elements.at(-1)).toEqual(slide.elements[0]);
  });

  it('gives the new elements ids that none of the kept elements has, so unlocking again makes no twins', () => {
    const cover = SAMPLE_DECK.slides.find((s) => s.layout === 'cover');
    const kept = ['u1', 'u2', 'u4'].map((n, i) => ({ id: `${cover.id}-${n}`, type: 'rect', x: 10 * i, y: 10, w: 100, h: 100, fill: '#ff0000' }));
    const slide = { ...cover, elements: kept };
    draw(slide);
    const unlocked = unlockSlide(document.querySelector('[data-testid="slide"] .slide'), slide);
    const ids = unlocked.elements.map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(unlocked.elements.slice(-3)).toEqual(kept);
  });

  it('keeps a formatted Thanks title and its full stop, in the heading\'s style, as one text box', () => {
    const root = draw(formattedThanks);
    const { elements } = unlockSlide(root.querySelector('.slide'), formattedThanks);
    const title = elements.find((el) => el.content === 'Hi.');
    expect(title).toMatchObject({ fontSize: parseFloat(getComputedStyle(root.querySelector('h1')).fontSize) });
    expect(title.paragraphs).toEqual([{ runs: [{ text: 'Hi', color: '#ff0000', fontSize: 58 }, { text: '.' }] }]);
  });

  it('measures the slide at the deck\'s size, as slideDims gives it', () => {
    const root = document.createElement('div');
    root.className = 'stagecraft-editor';
    document.body.appendChild(root);
    let size = null;
    const unlocked = measureUnlocked(root, SAMPLE_DECK.slides[0], (slide) => {
      const host = root.lastElementChild;
      size = { width: host.style.width, height: host.style.height };
      return <Slide slide={slide} deck={SAMPLE_DECK} num={1} total={14} />;
    }, { w: 1920, h: 1080 });
    root.remove();
    expect(size).toEqual({ width: '1920px', height: '1080px' });
    expect(unlocked.layout).toBe('blank');
  });
});

// In the editor: Design → Unlock layout, one undo step, and then the title moves like any text box.
const coverDeck = { ...SAMPLE_DECK, sections: [{ id: 'sec', name: 'Main', slides: ['cover'] }], slides: [SAMPLE_DECK.slides.find((s) => s.id === 'cover')] };
const Live = React.forwardRef(function Live({ width, height }, ref) {
  const history = useDeckHistory(coverDeck);
  useImperativeHandle(ref, () => history, [history]);
  return (
    <div style={{ position: 'fixed', left: 0, top: 0, width, height }}>
      <StagecraftEditor deck={history.deck} onDeckChange={history.commit} onUndo={history.undo} onRedo={history.redo}
        canUndo={history.canUndo} canRedo={history.canRedo} keyboardScope="window" style={{ height: '100%' }} />
    </div>
  );
});
function openEditor(width, height) {
  const live = React.createRef();
  const view = render(<Live ref={live} width={width} height={height} />);
  return { ...view, slide: () => live.current.deck.slides[0], history: () => live.current };
}

describe.each(SURFACES)('Unlock layout in the editor, the slide %s', (_, surface) => {
  useSurface(surface);
  useDesktopPage();

  it('turns the slide into Blank with its content as elements, in one undo step', async () => {
    const view = openEditor(1440, 900);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Unlock layout' }));
    await waitFor(() => expect(view.slide().layout).toBe('blank'));
    expect(view.slide().elements.some((el) => el.type === 'text' && el.content === 'Meet Stagecraft')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Unlock layout' })).toBeNull();
    act(() => view.history().undo());
    expect(view.slide()).toEqual(coverDeck.slides[0]);
  });

  it('lets a finger move the title on a phone once the layout is unlocked', async () => {
    const view = openEditor(390, 844);
    const user = userEvent.setup();
    await user.click(within(screen.getByRole('navigation', { name: 'Editor' })).getByRole('button', { name: 'Edit' }));
    await user.click(await screen.findByRole('button', { name: 'Unlock layout' }));
    await waitFor(() => expect(view.slide().layout).toBe('blank'));
    await user.click(screen.getByRole('button', { name: 'Close Edit' }));
    const title = view.slide().elements.find((el) => el.content === 'Meet Stagecraft');
    await surface.ready();
    const { left, top, width } = await settledRect(() => document.querySelector('.slide-frame').getBoundingClientRect());
    const k = width / 1920;
    const at = { x: left + title.x * k + 20, y: top + (title.y + title.h / 2) * k };
    await waitFor(() => expect(surface.elementAt(at)).toBe(title.id));
    await commands.touchGesture([at, { x: at.x + 20, y: at.y - 10 }, { x: at.x + 40, y: at.y - 30 }]);
    await waitFor(() => expect(view.slide().elements.find((el) => el.id === title.id).y).toBeLessThan(title.y - 50));
  });
});

describe('Unlock on a slide taller than 1080', () => {
  it('measures the slide at the deck\'s height, as the editor draws it', () => {
    const { container } = render(<div className="stagecraft-editor" />);
    const cover = { id: 'c', layout: 'cover', title: 'Tall', subtitle: 'At the foot' };
    const { elements } = measureUnlocked(container.firstChild, cover, (s) => <Slide slide={s} />, { w: 1920, h: 1440 });
    const foot = elements.find((el) => el.content === 'At the foot');
    expect(foot.y + foot.h).toBeGreaterThan(1340); // 80 px above the slide's foot
  });
});
