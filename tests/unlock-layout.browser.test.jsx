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
import { pressablePoint, settledRect } from './helpers/settled.js';

import { Slide } from '../packages/react/src/components/slides/SlideRenderer.jsx';
import { SAMPLE_DECK } from '../packages/core/src/data/deck.js';
import { isValidElement } from '../packages/core/src/lib/deckUtils.js';
import { isHexColor } from '../packages/core/src/lib/color.js';
import { unlockSlide, canUnlock } from '../packages/react/src/lib/unlockLayout.js';
import { injectChromeSheets } from './helpers/chromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';

beforeAll(() => injectChromeSheets(slidesCss));
afterEach(cleanup);

// A slide drawn at its own size (1920 × 1080) inside an editor root, where the slide styles and fonts apply.
function draw(slide) {
  const view = render(
    <div className="stagecraft-editor" style={{ position: 'fixed', left: 0, top: 0, width: 1920, height: 1080 }}>
      <div data-testid="slide" style={{ position: 'relative', width: 1920, height: 1080 }}>
        <Slide slide={slide} deck={SAMPLE_DECK} num={1} total={14} />
      </div>
    </div>
  );
  return view.getByTestId('slide');
}

// Every visible run of text with its box and type, in slide px.
function textRuns(root) {
  const base = root.getBoundingClientRect();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const runs = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.data.trim()) continue;
    // A table's cells are compared as table data (below), not as runs: the table element lays them out itself.
    if (node.parentElement.closest('[role="table"], [data-unlock="table"]')) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const r = range.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const cs = getComputedStyle(node.parentElement);
    // Its lines: one box per line (an inline run gives one rect per line it spans).
    const lines = [];
    for (const l of range.getClientRects()) {
      const at = lines.find((line) => Math.abs(line.y - (l.top - base.top)) < 2);
      if (at) at.w = Math.max(at.x + at.w, l.right - base.left) - at.x;
      else lines.push({ x: l.left - base.left, y: l.top - base.top, w: l.width });
    }
    const run = {
      text: node.data.trim(), x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height, lines,
      size: parseFloat(cs.fontSize), weight: Number(cs.fontWeight),
    };
    // Runs that touch on one line read as one (an inline span and the text after it: "Thanks" + ".").
    const last = runs.at(-1);
    if (last && Math.abs(last.y - run.y) < 2 && Math.abs(last.x + last.w - run.x) < 2) {
      last.text += run.text;
      last.w = run.x + run.w - last.x;
      last.lines = [{ ...last.lines[0], w: last.w }];
    } else runs.push(run);
  }
  return runs;
}

const unlockable = SAMPLE_DECK.slides.filter(canUnlock);

describe('unlocking a layout', () => {
  it('is offered for the layouts made of text and shapes, not for Chart, Roadmap or Blank', () => {
    expect(unlockable.map((s) => s.layout).sort()).toEqual(
      ['agenda', 'cover', 'divider', 'divider', 'divider', 'kpi', 'list', 'risks', 'split', 'table', 'text', 'thanks'].sort(),
    );
    expect(canUnlock({ layout: 'chart' })).toBe(false);
    expect(canUnlock({ layout: 'roadmap' })).toBe(false);
    expect(canUnlock({ layout: 'blank' })).toBe(false);
  });

  it.each(unlockable.map((s) => [s.layout, s.id, s]))('turns %s (%s) into a Blank slide of valid elements that draws its text in the same places', (_, __, slide) => {
    const before = textRuns(draw(slide));
    const unlocked = unlockSlide(document.querySelector('[data-testid="slide"] .slide'), slide);
    cleanup();

    expect(unlocked).toMatchObject({ id: slide.id, layout: 'blank' });
    expect(isHexColor(unlocked.bgColor)).toBe(true);
    expect(unlocked.elements.length).toBeGreaterThan(0);
    for (const el of unlocked.elements) expect(isValidElement(el), JSON.stringify(el)).toBe(true);
    expect(new Set(unlocked.elements.map((el) => el.id)).size).toBe(unlocked.elements.length);

    const after = textRuns(draw(unlocked));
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

  it('keeps the cells as text boxes when the grid holds more than a table element can', () => {
    const base = SAMPLE_DECK.slides.find((s) => s.layout === 'table');
    const slide = { ...base, rows: Array.from({ length: 21 }, (_, i) => base.rows[i % base.rows.length]) };
    draw(slide);
    const unlocked = unlockSlide(document.querySelector('[data-testid="slide"] .slide'), slide);
    expect(unlocked.elements.some((el) => el.type === 'table')).toBe(false);
    expect(unlocked.elements.some((el) => el.type === 'text' && el.content === String(base.rows[0][0]))).toBe(true);
  });

  it('keeps the elements the slide already had, above the unlocked content, and its notes', () => {
    const slide = { ...SAMPLE_DECK.slides.find((s) => s.layout === 'cover'), notes: 'Say hello', elements: [{ id: 'mine', type: 'rect', x: 10, y: 10, w: 100, h: 100, fill: '#ff0000' }] };
    draw(slide);
    const unlocked = unlockSlide(document.querySelector('[data-testid="slide"] .slide'), slide);
    expect(unlocked.notes).toBe('Say hello');
    expect(unlocked.elements.at(-1)).toEqual(slide.elements[0]);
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

describe('Unlock layout in the editor', () => {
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
    await settledRect(() => document.querySelector('.slide-frame').getBoundingClientRect());
    const at = await pressablePoint(() => {
      const r = document.querySelector(`[data-el-id="${title.id}"]`).getBoundingClientRect();
      return { x: r.left + 20, y: r.top + r.height / 2 };
    }, (node) => Boolean(node?.closest(`[data-el-id="${title.id}"]`)));
    await commands.touchGesture([at, { x: at.x + 20, y: at.y - 10 }, { x: at.x + 40, y: at.y - 30 }]);
    await waitFor(() => expect(view.slide().elements.find((el) => el.id === title.id).y).toBeLessThan(title.y - 50));
  });
});
