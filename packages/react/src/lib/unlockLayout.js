// "Unlock layout": a layout slide becomes a Blank slide whose content is ordinary elements, so every part of it
// can be moved, resized and restyled, as with PowerPoint's placeholders. The elements are measured from the slide
// as the one renderer draws it (SlideRenderer + slides.css), not from a second copy of each layout's geometry:
// a text box for each text with its type, and a shape for each painted box, in drawing order. A text whose parts are
// styled apart (a field formatted in part) is marked `data-runs`, and becomes one box of formatted text.
//
// The Table layout's grid (marked `data-unlock="table"`) becomes one table element holding its cells, so it is still
// a table to type in and to add rows and columns to; the element draws it in its own table style, with the formatting of its cells. A grid that a
// table element cannot hold stays as a text box per cell.
//
// Chart and Roadmap are drawn graphics with no element of their own, so they are not offered (canUnlock); nor is
// Blank, which has nothing to unlock.

import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { isTableData } from '@stagecraft/core/lib/tableData.js';
import { cellsFmt } from '@stagecraft/core/lib/tableText.js';
import { toPlain, withParagraphs } from '@stagecraft/core/lib/richText.js';
import { shownRuns } from '@stagecraft/core/lib/slideFmt.js';

const LOCKED = new Set(['chart', 'roadmap', 'blank']);
export const canUnlock = (slide) => Boolean(slide?.layout) && !LOCKED.has(slide.layout);

// What a slide keeps through the change; the layout's own content becomes elements.
const SLIDE_KEEPS = ['id', 'title', 'notes', 'transition', 'builds'];

// A CSS colour (any syntax the browser knows, oklch included) as [r, g, b, a], through a 1 × 1 canvas.
let probe;
function rgba(css) {
  probe ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = '#000';
  probe.fillStyle = css;
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
  return [r, g, b, a / 255];
}
const hex = ([r, g, b]) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
// A colour seen through `alpha` over the slide's background, as the opaque colour it shows.
const over = (css, alpha, bg) => {
  const [r, g, b, a] = rgba(css);
  const k = a * alpha;
  return hex([r * k + bg[0] * (1 - k), g * k + bg[1] * (1 - k), b * k + bg[2] * (1 - k)]);
};
const visible = (css) => css && rgba(css)[3] > 0;

const round = (v) => Math.round(v * 100) / 100;
const px = (v) => parseFloat(v) || 0;

function opacityUpTo(node, root) {
  let o = 1;
  for (let n = node; n && n !== root; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
  return o;
}

const hasOwnText = (node) => [...node.childNodes].some((c) => c.nodeType === Node.TEXT_NODE && c.data.trim());

// A box's corner as a shape type: round → circle, a real corner radius → the rounded rectangle, else square.
function shapeType(cs, w, h) {
  const r = px(cs.borderTopLeftRadius);
  if (cs.borderTopLeftRadius.endsWith('%') ? px(cs.borderTopLeftRadius) >= 50 : r >= Math.min(w, h) / 2 - 1) return 'circle';
  return r > 3 ? 'shape' : 'rect';
}

function fontFamilyOf(cs) {
  const first = cs.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '');
  return first || undefined;
}

export function unlockSlide(slideNode, slide) {
  const base = slideNode.getBoundingClientRect();
  const scale = base.width / slideNode.offsetWidth || 1;
  const box = (r) => ({ x: round((r.left - base.left) / scale), y: round((r.top - base.top) / scale), w: round(r.width / scale), h: round(r.height / scale) });
  const bg = rgba(getComputedStyle(slideNode).backgroundColor);
  const bgRgb = bg[3] > 0 ? bg : [255, 255, 255, 1];
  const elements = [];
  const kept = Array.isArray(slide.elements) ? slide.elements : [];
  // Ids already on the slide (a slide unlocked before, then given a layout again) are never handed out twice.
  const taken = new Set(kept.map((el) => el?.id));
  let serial = 0;
  const nextId = () => {
    let id;
    do { serial += 1; id = `${slide.id}-u${serial}`; } while (taken.has(id));
    taken.add(id);
    return id;
  };

  function decorate(node, cs, alpha) {
    const r = node.getBoundingClientRect();
    const b = box(r);
    if (!b.w || !b.h) return;
    const sides = ['Top', 'Right', 'Bottom', 'Left'].map((s) => ({ s, w: px(cs[`border${s}Width`]), c: cs[`border${s}Color`] }))
      .filter((side) => side.w > 0 && cs[`border${side.s}Style`] !== 'none' && visible(side.c));
    const even = sides.length === 4 && sides.every((side) => side.w === sides[0].w && side.c === sides[0].c);
    const filled = visible(cs.backgroundColor);
    if (filled || even) {
      const el = { id: nextId(), type: shapeType(cs, b.w, b.h), ...b, fill: filled ? over(cs.backgroundColor, alpha, bgRgb) : hex(bgRgb) };
      if (even) Object.assign(el, { stroke: over(sides[0].c, alpha, bgRgb), strokeWidth: round(sides[0].w / 1) });
      elements.push(el);
    }
    if (even) return;
    for (const side of sides) {
      const t = side.w;
      const edge = side.s === 'Top' ? { ...b, h: t } : side.s === 'Bottom' ? { ...b, y: round(b.y + b.h - t), h: t }
        : side.s === 'Left' ? { ...b, w: t } : { ...b, x: round(b.x + b.w - t), w: t };
      elements.push({ id: nextId(), type: 'rect', ...edge, fill: over(side.c, alpha, bgRgb) });
    }
  }

  // A field formatted in part: one box in the field's type, with a run for each text in it.
  function formattedText(node, cs, alpha) {
    const typeOf = (c) => ({
      bold: Number(c.fontWeight) >= 600, italic: c.fontStyle === 'italic', underline: c.textDecorationLine.includes('underline'),
      color: over(c.color, alpha, bgRgb), fontSize: px(c.fontSize),
    });
    const field = typeOf(cs), walker = node.ownerDocument.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const runs = [], rects = [];
    let tallest = null; // the largest type, which a line's height and its glyphs' go by
    while (walker.nextNode()) {
      const own = getComputedStyle(walker.currentNode.parentElement), type = typeOf(own);
      const lines = linesOf(walker.currentNode);
      rects.push(...lines);
      if (lines.length && !(type.fontSize <= tallest?.size)) tallest = { size: type.fontSize, lineHeight: own.lineHeight, glyphs: lines[0].height / scale };
      runs.push({ text: walker.currentNode.data, ...Object.fromEntries(Object.entries(type).filter(([k, v]) => v !== field[k])) });
    }
    if (!tallest) return;
    const left = Math.min(...rects.map((r) => r.left)), top = Math.min(...rects.map((r) => r.top));
    const around = { left, top, width: Math.max(...rects.map((r) => r.right)) - left, height: Math.max(...rects.map((r) => r.bottom)) - top };
    const drawn = shownRuns(runs, cs.textTransform === 'uppercase');
    textBox(cs.display === 'inline' ? box(around) : contentBox(node, cs), toPlain([{ runs: drawn }]), cs, alpha, tallest.glyphs, { ...tallest, runs: drawn });
  }

  // The lines of text in a node, as drawn.
  function linesOf(node) {
    const range = node.ownerDocument.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()].filter((l) => l.height);
  }

  // A node's box inside its padding and border.
  function contentBox(node, cs) {
    const r = node.getBoundingClientRect();
    const inset = {
      left: px(cs.paddingLeft) + px(cs.borderLeftWidth), right: px(cs.paddingRight) + px(cs.borderRightWidth),
      top: px(cs.paddingTop) + px(cs.borderTopWidth), bottom: px(cs.paddingBottom) + px(cs.borderBottomWidth),
    };
    return box({ left: r.left + inset.left * scale, top: r.top + inset.top * scale, width: r.width - (inset.left + inset.right) * scale, height: r.height - (inset.top + inset.bottom) * scale });
  }

  function text(node, cs, alpha) {
    const [first] = linesOf(node);
    textBox(contentBox(node, cs), node.innerText.replace(/\n+$/, ''), cs, alpha, first ? first.height / scale : 0);
  }

  // `glyphs` is the height of one line's glyphs (the font's ascent to descent, in slide px). A text box clips what
  // it holds, and a line set tighter than its glyphs (a 140 px title at 0.95) draws them past the line, so such a
  // box grows by the overhang at the top and the bottom and centres its lines: they stay where they were drawn, as
  // CSS centres the glyphs on each line, and the descenders are no longer cut off.
  // A field formatted in part has `runs`, and its tallest line's type: `size` and `lineHeight`.
  function textBox(b, content, cs, alpha, glyphs = 0, { runs, size = px(cs.fontSize), lineHeight = cs.lineHeight } = {}) {
    if (!content.trim()) return;
    const line = lineHeight === 'normal' ? glyphs : px(lineHeight);
    const overhang = Math.max(0, (glyphs - line) / 2);
    const weight = Number(cs.fontWeight) || 400;
    const el = {
      id: nextId(), type: 'text', ...b,
      // A pixel of slack, so the measured width does not wrap a line that fitted.
      w: round(b.w + 1),
      content, color: over(cs.color, alpha, bgRgb), fontSize: px(cs.fontSize),
      bold: weight >= 600, weight,
      align: cs.textAlign === 'center' ? 'center' : cs.textAlign === 'right' || cs.textAlign === 'end' ? 'right' : 'left',
      valign: overhang ? 'middle' : 'top',
    };
    if (overhang) Object.assign(el, { y: round(b.y - overhang), h: round(b.h + 2 * overhang) });
    const family = fontFamilyOf(cs);
    if (family) el.fontFamily = family;
    if (cs.fontStyle === 'italic') el.italic = true;
    if (cs.textDecorationLine.includes('underline')) el.underline = true;
    const spacing = px(cs.letterSpacing);
    if (spacing) el.letterSpacing = round(spacing);
    if (lineHeight !== 'normal') el.lineSpacing = round(px(lineHeight) / size);
    elements.push(runs ? withParagraphs(el, [{ runs }]) : el);
  }

  // The layout's own cells, as a table element holds them, or null when it cannot hold them.
  function tableData() {
    const columns = Array.isArray(slide.columns) ? slide.columns.map(String) : [];
    const rows = Array.isArray(slide.rows) ? slide.rows.map((row) => (Array.isArray(row) ? row.map(String) : [])) : [];
    const data = { columns, rows: rows.map((row) => (row.length < columns.length ? [...row, ...Array(columns.length - row.length).fill('')] : row)) };
    return isTableData(data) ? { ...data, ...cellsFmt({ ...data, fmt: slide.fmt }) } : null;
  }

  function visit(node, cs, alpha) {
    const table = node.dataset.unlock === 'table' && tableData();
    if (table) {
      elements.push({ id: nextId(), type: 'table', ...box(node.getBoundingClientRect()), ...table });
      return;
    }
    decorate(node, cs, alpha);
    if (node.dataset.runs != null) formattedText(node, cs, alpha);
    else if (!hasOwnText(node)) walk(node);
    else text(node, cs, alpha);
  }
  function walk(parent) {
    for (const node of parent.children) {
      const cs = getComputedStyle(node);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      visit(node, cs, opacityUpTo(node, slideNode));
    }
  }
  walk(slideNode);

  const keeps = Object.fromEntries(SLIDE_KEEPS.filter((k) => slide[k] !== undefined).map((k) => [k, slide[k]]));
  return { ...keeps, layout: 'blank', bgColor: hex(bgRgb), elements: [...elements, ...kept] };
}

// Draw `slide` at its own size, out of sight inside the editor root (where the slide styles and fonts apply),
// measure it, and take it down again. `render` is the editor's read-only slide renderer.
export function measureUnlocked(root, slide, render, { w: width, h: height }) {
  const host = root.ownerDocument.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = `position:fixed;left:${-2 * width}px;top:0;width:${width}px;height:${height}px;--sc-slide-h:${height}px;opacity:0;pointer-events:none;`;
  root.appendChild(host);
  const view = createRoot(host);
  try {
    flushSync(() => view.render(React.createElement('div', { style: { position: 'relative', width, height } }, render(slide))));
    const node = host.querySelector('.slide');
    return node ? unlockSlide(node, slide) : null;
  } finally {
    view.unmount();
    host.remove();
  }
}
