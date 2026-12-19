// MOBILE U: "Unlock layout" turns a layout slide into a Blank slide whose content is ordinary elements (text boxes
// and shapes), measured from the slide as it is drawn, so it looks the same and every part of it can be moved.
import React from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';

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

  it('keeps the elements the slide already had, above the unlocked content, and its notes', () => {
    const slide = { ...SAMPLE_DECK.slides.find((s) => s.layout === 'cover'), notes: 'Say hello', elements: [{ id: 'mine', type: 'rect', x: 10, y: 10, w: 100, h: 100, fill: '#ff0000' }] };
    draw(slide);
    const unlocked = unlockSlide(document.querySelector('[data-testid="slide"] .slide'), slide);
    expect(unlocked.notes).toBe('Say hello');
    expect(unlocked.elements.at(-1)).toEqual(slide.elements[0]);
  });
});
