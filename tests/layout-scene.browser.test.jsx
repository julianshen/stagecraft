// K3: a template layout compiles to ordinary elements (text boxes and shapes) that the canvas draws with the element
// painter, so a layout slide needs no DOM. The DOM renderer is the reference: drawn as a Blank slide, the compiled
// elements put every word where the layout puts it, and their shapes are the boxes and circles it paints.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup } from '@testing-library/react';

import { LAYOUT_SLIDES as SLIDES } from './helpers/layoutSlides.js';
import { draw, drawnShapes, textRuns } from './helpers/slideRuns.jsx';
import { near } from './helpers/pixels.js';
import { hexToRgb } from '../packages/core/src/lib/color.js';
import { SAMPLE_DECK } from '../packages/core/src/data/deck.js';
import { isValidElement } from '../packages/core/src/lib/deckUtils.js';
import { layoutElements, layoutBackground, COMPILED_LAYOUTS } from '../packages/core/src/lib/slideLayouts.js';
import { textMetrics } from '../packages/renderer/src/canvas/paint.js';
import { injectChromeSheets } from './helpers/chromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';

beforeAll(() => injectChromeSheets(slidesCss));
afterEach(cleanup);

const CONTEXT = { deck: SAMPLE_DECK, sectionName: 'Market', num: 3, total: 14 };

const rgbOf = (hex) => Object.values(hexToRgb(hex));
const close = (a, b) => (a === undefined || b === undefined ? a === b : near(rgbOf(a), rgbOf(b), 1));

describe('a template layout compiled to elements', () => {
  it('covers every template layout', () => {
    expect([...COMPILED_LAYOUTS].sort()).toEqual(['agenda', 'chart', 'cover', 'divider', 'kpi', 'list', 'risks', 'roadmap', 'split', 'table', 'text', 'thanks']);
  });

  it.each(SLIDES.map((s) => [s.layout, s.id, s]))('draws %s (%s) as the layout does: every word in its place, the same shapes', (_, __, slide) => {
    const root = draw(slide, CONTEXT);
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
    const shapes = drawnShapes(root.querySelector('.slide'));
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
      // A drawn translucent colour is read back through a canvas pixel, so its alpha is in 255ths: one level apart.
      expect(close(mine[i].fill, want.fill), `${want.type} ${i} fill ${mine[i].fill} ≈ ${want.fill}`).toBe(true);
      expect(close(mine[i].stroke, want.stroke), `${want.type} ${i} stroke ${mine[i].stroke} ≈ ${want.stroke}`).toBe(true);
    });
  });
});
