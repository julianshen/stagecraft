// Reading a slide as the DOM renderer draws it, for the parity suites (tests/unlock-layout, tests/layout-scene):
// the slide mounted at its own size, and every visible run of text with its line boxes, size, weight and ink.
import React from 'react';
import { render } from '@testing-library/react';
import { Slide } from '../../packages/react/src/components/slides/SlideRenderer.jsx';
import { SAMPLE_DECK } from '../../packages/core/src/data/deck.js';
import { cssRgba } from './pixels.js';

/** A slide drawn at 1920 × 1080 inside an editor root, where the slide styles apply; returns the slide's box. */
export function draw(slide, props = {}) {
  const view = render(
    <div className="stagecraft-editor" style={{ position: 'fixed', left: 0, top: 0, width: 1920, height: 1080 }}>
      <div data-testid="slide" style={{ position: 'relative', width: 1920, height: 1080 }}>
        <Slide slide={slide} deck={SAMPLE_DECK} num={1} total={14} {...props} />
      </div>
    </div>,
  );
  return view.getByTestId('slide');
}

/**
 * Every visible run of text under `root`, in slide px: { text, x, y, w, h, lines, size, weight, ink }. `lines` is one
 * box per line the run spans; `ink` is [r, g, b, alpha] as seen, the colour's alpha times every enclosing opacity.
 * Runs that touch on one line read as one (an inline span and the text after it: "Thanks" + "."). A table's cells
 * are left out: a table element lays them out itself.
 */
export function textRuns(root) {
  const base = root.getBoundingClientRect();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const opacity = new Map(); // element → the product of its and its ancestors' opacity, up to root
  const alphaOf = (el) => {
    if (!el || el === root) return 1;
    if (!opacity.has(el)) opacity.set(el, Number(getComputedStyle(el).opacity) * alphaOf(el.parentElement));
    return opacity.get(el);
  };
  const runs = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.data.trim()) continue;
    if (node.parentElement.closest('[role="table"], [data-unlock="table"]')) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const r = range.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const cs = getComputedStyle(node.parentElement);
    // Each line's glyphs, white space left out: a box that keeps the space before its line break (pre-wrap) and a
    // block that hangs it measure the same line.
    const lines = [];
    const glyph = document.createRange();
    let i = 0;
    for (const ch of node.data) {
      if (ch.trim()) {
        glyph.setStart(node, i);
        glyph.setEnd(node, i + ch.length);
        for (const l of glyph.getClientRects()) {
          if (!l.width) continue;
          const at = lines.find((line) => Math.abs(line.y - (l.top - base.top)) < 2);
          if (at) {
            const right = Math.max(at.x + at.w, l.right - base.left);
            at.x = Math.min(at.x, l.left - base.left);
            at.w = right - at.x;
          } else lines.push({ x: l.left - base.left, y: l.top - base.top, w: l.width });
        }
      }
      i += ch.length;
    }
    const [red, green, blue, a] = cssRgba(cs.color);
    const run = {
      text: node.data.trim(), x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height, lines,
      size: parseFloat(cs.fontSize), weight: Number(cs.fontWeight),
      ink: [red, green, blue, Math.round(a * alphaOf(node.parentElement) * 100) / 100],
    };
    const last = runs.at(-1);
    if (last && Math.abs(last.y - run.y) < 2 && Math.abs(last.x + last.w - run.x) < 2) {
      last.text += run.text;
      last.w = run.x + run.w - last.x;
      last.lines = [{ ...last.lines[0], w: last.w }];
    } else runs.push(run);
  }
  return runs;
}
