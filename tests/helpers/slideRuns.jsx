// Reading a slide as the DOM renderer draws it, for the parity suites (tests/layout-scene):
// the slide mounted at its own size, every visible run of text with its line boxes, size, weight and ink, and every
// painted box.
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
    if (node.parentElement.closest('[role="table"]')) continue;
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
      const at = i;
      i += ch.length;
      if (!ch.trim()) continue;
      glyph.setStart(node, at);
      glyph.setEnd(node, i);
      for (const l of glyph.getClientRects()) {
        if (!l.width) continue;
        const line = lines.find((it) => Math.abs(it.y - (l.top - base.top)) < 2);
        if (!line) { lines.push({ x: l.left - base.left, y: l.top - base.top, w: l.width }); continue; }
        const right = Math.max(line.x + line.w, l.right - base.left);
        line.x = Math.min(line.x, l.left - base.left);
        line.w = right - line.x;
      }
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

const px = (v) => parseFloat(v) || 0;
const hex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/**
 * Every box painted by a drawn `.slide` node, in drawing order, as the shape elements that look the same: { type, x,
 * y, w, h, fill, stroke, strokeWidth }, colours as seen over the slide's background. A box whose sides differ is its
 * fill, then each side as a bar.
 */
export function drawnShapes(slideNode) {
  const base = slideNode.getBoundingClientRect(), bg = cssRgba(getComputedStyle(slideNode).backgroundColor);
  const over = (css, alpha) => {
    const [r, g, b, a] = cssRgba(css), k = a * alpha;
    return hex([r, g, b].map((v, i) => v * k + bg[i] * (1 - k)));
  };
  const visible = (css) => cssRgba(css)[3] > 0;
  // Round → circle, a real corner radius → the rounded rectangle, else square.
  const typeOf = (cs, w, h) => {
    const r = px(cs.borderTopLeftRadius);
    if (cs.borderTopLeftRadius.endsWith('%') ? r >= 50 : r >= Math.min(w, h) / 2 - 1) return 'circle';
    return r > 3 ? 'shape' : 'rect';
  };
  const shapes = [];
  function walk(parent, inherited) {
    for (const node of parent.children) {
      const cs = getComputedStyle(node), alpha = inherited * Number(cs.opacity);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = node.getBoundingClientRect(), b = { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height };
      if (b.w && b.h) {
        const sides = ['Top', 'Right', 'Bottom', 'Left'].map((side) => ({ side, w: px(cs[`border${side}Width`]), c: cs[`border${side}Color`] }))
          .filter(({ side, w, c }) => w > 0 && cs[`border${side}Style`] !== 'none' && visible(c));
        const even = sides.length === 4 && sides.every(({ w, c }) => w === sides[0].w && c === sides[0].c);
        const filled = visible(cs.backgroundColor);
        if (filled || even) {
          shapes.push({ type: typeOf(cs, b.w, b.h), ...b, fill: filled ? over(cs.backgroundColor, alpha) : hex(bg.slice(0, 3)),
            ...(even && { stroke: over(sides[0].c, alpha), strokeWidth: sides[0].w }) });
        }
        if (!even) for (const { side, w, c } of sides) {
          const bar = { Top: { h: w }, Bottom: { y: b.y + b.h - w, h: w }, Left: { w }, Right: { x: b.x + b.w - w, w } }[side];
          shapes.push({ type: 'rect', ...b, ...bar, fill: over(c, alpha) });
        }
      }
      walk(node, alpha);
    }
  }
  walk(slideNode, 1);
  return shapes;
}
