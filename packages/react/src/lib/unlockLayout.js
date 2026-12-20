// "Unlock layout": a layout slide becomes a Blank slide whose content is ordinary elements, so every part of it
// can be moved, resized and restyled, as with PowerPoint's placeholders. The elements are measured from the slide
// as the one renderer draws it (SlideRenderer + slides.css), not from a second copy of each layout's geometry:
// a text box for each run of text with its type, and a shape for each painted box, in drawing order.
//
// The Table layout's grid (marked `data-unlock="table"`) becomes one table element holding its cells, so it is still
// a table to type in and to add rows and columns to; the element draws it in its own table style. A grid that a
// table element cannot hold stays as a text box per cell.
//
// Chart and Roadmap are drawn graphics with no element of their own, so they are not offered (canUnlock); nor is
// Blank, which has nothing to unlock.

import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { isTableData } from '@stagecraft/core/lib/tableData.js';

const LOCKED = new Set(['chart', 'roadmap', 'blank']);
export const canUnlock = (slide) => Boolean(slide?.layout) && !LOCKED.has(slide.layout);

// What a slide keeps through the change; the layout's own content becomes elements.
const SLIDE_KEEPS = ['id', 'title', 'notes', 'transition', 'animations'];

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
  const nextId = () => `${slide.id}-u${elements.length + 1}`;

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

  function text(node, cs, alpha) {
    const r = node.getBoundingClientRect();
    const inset = {
      left: px(cs.paddingLeft) + px(cs.borderLeftWidth), right: px(cs.paddingRight) + px(cs.borderRightWidth),
      top: px(cs.paddingTop) + px(cs.borderTopWidth), bottom: px(cs.paddingBottom) + px(cs.borderBottomWidth),
    };
    const b = box({ left: r.left + inset.left * scale, top: r.top + inset.top * scale, width: r.width - (inset.left + inset.right) * scale, height: r.height - (inset.top + inset.bottom) * scale });
    const content = node.innerText.replace(/\n+$/, '');
    if (!content.trim()) return;
    const size = px(cs.fontSize);
    const weight = Number(cs.fontWeight) || 400;
    const el = {
      id: nextId(), type: 'text', ...b,
      // A pixel of slack, so the measured width does not wrap a line that fitted.
      w: round(b.w + 1),
      content, color: over(cs.color, alpha, bgRgb), fontSize: size,
      bold: weight >= 600, weight,
      align: cs.textAlign === 'center' ? 'center' : cs.textAlign === 'right' || cs.textAlign === 'end' ? 'right' : 'left',
      valign: 'top',
    };
    const family = fontFamilyOf(cs);
    if (family) el.fontFamily = family;
    if (cs.fontStyle === 'italic') el.italic = true;
    if (cs.textDecorationLine.includes('underline')) el.underline = true;
    const spacing = px(cs.letterSpacing);
    if (spacing) el.letterSpacing = round(spacing);
    if (cs.lineHeight !== 'normal') el.lineSpacing = round(px(cs.lineHeight) / size);
    elements.push(el);
  }

  // The layout's own cells, as a table element holds them, or null when it cannot hold them.
  function tableData() {
    const columns = Array.isArray(slide.columns) ? slide.columns.map(String) : [];
    const rows = Array.isArray(slide.rows) ? slide.rows.map((row) => (Array.isArray(row) ? row.map(String) : [])) : [];
    const data = { columns, rows: rows.map((row) => (row.length < columns.length ? [...row, ...Array(columns.length - row.length).fill('')] : row)) };
    return isTableData(data) ? data : null;
  }

  (function walk(parent) {
    for (const node of parent.children) {
      const cs = getComputedStyle(node);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const table = node.dataset.unlock === 'table' && tableData();
      if (table) {
        elements.push({ id: nextId(), type: 'table', ...box(node.getBoundingClientRect()), ...table });
        continue;
      }
      const alpha = opacityUpTo(node, slideNode);
      decorate(node, cs, alpha);
      if (hasOwnText(node)) text(node, cs, alpha);
      else walk(node);
    }
  }(slideNode));

  const kept = Object.fromEntries(SLIDE_KEEPS.filter((k) => slide[k] !== undefined).map((k) => [k, slide[k]]));
  return { ...kept, layout: 'blank', bgColor: hex(bgRgb), elements: [...elements, ...(Array.isArray(slide.elements) ? slide.elements : [])] };
}

// Draw `slide` at its own size, out of sight inside the editor root (where the slide styles and fonts apply),
// measure it, and take it down again. `render` is the editor's read-only slide renderer.
export function measureUnlocked(root, slide, render, { width, height }) {
  const host = root.ownerDocument.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = `position:fixed;left:${-2 * width}px;top:0;width:${width}px;height:${height}px;opacity:0;pointer-events:none;`;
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
