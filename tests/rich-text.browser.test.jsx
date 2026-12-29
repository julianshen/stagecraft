// Formatted text in a text box: the two surfaces set it alike.
import React from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';

import { buildScene } from '../packages/renderer/src/canvas/scene.js';
import { createPaintEnv, paintSlide } from '../packages/renderer/src/canvas/paint.js';
import { ElementsLayer } from '../packages/react/src/components/slides/SlideRenderer.jsx';
import { toPlain } from '../packages/core/src/lib/richText.js';
import { injectChromeSheets } from './helpers/chromeCss.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';

beforeAll(() => injectChromeSheets(slidesCss));
useDesktopPage();
afterEach(cleanup);

const textBox = (paragraphs, extra) => ({ id: 'x1', type: 'text', x: 400, y: 300, w: 800, h: 400, color: '#000000', fontSize: 48, valign: 'top', content: toPlain(paragraphs), paragraphs, ...extra });

describe('the HTML slide and the canvas', () => {
  // Each run is one 'H' of a colour of its own, whose ink on the canvas is held to where the page sets the letter.
  const COLOURS = ['#ff0000', '#0000ff', '#00aa00', '#aa00aa'];
  const H = (i, style) => ({ text: 'H', color: COLOURS[i], ...style });
  // Where each colour's ink starts and ends on a canvas that `paint` draws on.
  const inkOf = (paint) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1920; canvas.height = 1080;
    const ctx = canvas.getContext('2d');
    paint(ctx);
    const { data } = ctx.getImageData(0, 0, 1920, 1080);
    return COLOURS.map((hex) => {
      const want = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      const ink = { left: Infinity, bottom: -1 };
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 200 || want.some((v, k) => Math.abs(data[i + k] - v) > 40)) continue;
        ink.left = Math.min(ink.left, (i / 4) % 1920);
        ink.bottom = Math.max(ink.bottom, Math.floor(i / 4 / 1920) + 1);
      }
      return ink;
    });
  };
  const onCanvas = (el) => inkOf((ctx) => paintSlide(ctx, buildScene({ layout: 'blank', elements: [el] }), createPaintEnv()));
  // The page's letters, drawn where the page sets them. (No editor around them, so its font variable is given here.)
  const onPage = (el) => {
    const { container } = render(<div className="slide" style={{ '--f-sans': 'Arial', position: 'fixed', left: 0, top: 0, width: 1920, height: 1080 }}><ElementsLayer elements={[el]} /></div>);
    const origin = container.firstChild.getBoundingClientRect();
    return inkOf((ctx) => {
      for (const span of container.querySelectorAll('span')) {
        if (span.textContent !== 'H') continue;
        const box = span.getBoundingClientRect(), style = getComputedStyle(span);
        ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        ctx.fillStyle = style.color;
        ctx.fillText('H', box.left - origin.left, box.top - origin.top + ctx.measureText('H').fontBoundingBoxAscent);
      }
    });
  };
  // A table of 2 × 2 cells, 400 × 200 each, the first of the body formatted.
  const tableOf = (runs, extra) => ({
    id: 't1', type: 'table', x: 100, y: 100, w: 800, h: 400, columns: ['', ''], rows: [[runs.map((r) => r.text).join(''), '']], fmt: { 'rows.0.0': { ...extra, runs } },
  });
  it.each([
    ['in one size', tableOf([H(0, { bold: true }), { text: ' ' }, H(1, { italic: true }), H(2)])],
    ['in several sizes', tableOf([H(0), H(1, { fontSize: 60 }), H(2, { fontSize: 16 })])],
    ['over the type of the whole cell', tableOf([H(0), H(1, { fontSize: 20 })], { fontSize: 60, bold: true })],
    ['cut before a run of a larger type', tableOf([H(0), { text: 'i'.repeat(300) }, H(1, { fontSize: 120 })], { fontSize: 40 })],
    ['cut to the cell', tableOf([H(0), { text: 'i'.repeat(300) }, H(1)], { fontSize: 40 })],
  ])('set a formatted cell of a table alike: %s', (_, el) => {
    const canvas = onCanvas(el), page = onPage(el);
    const drawn = el.rows[0][0].length > 50 ? 1 : el.fmt['rows.0.0'].runs.filter((r) => r.text === 'H').length;
    for (let i = 0; i < drawn; i += 1) {
      expect(Math.abs(canvas[i].left - page[i].left), `left of ${i}`).toBeLessThanOrEqual(2);
      expect(Math.abs(canvas[i].bottom - page[i].bottom), `foot of ${i}`).toBeLessThanOrEqual(2);
    }
    expect(canvas[drawn].left).toBe(Infinity);
  });
  it('ends a formatted cell that is too long in an ellipsis inside its padding, on the canvas too', () => {
    const el = tableOf([{ text: 'H'.repeat(300), color: COLOURS[0] }], { fontSize: 40 });
    const canvas = document.createElement('canvas');
    canvas.width = 1920; canvas.height = 1080;
    const ctx = canvas.getContext('2d');
    paintSlide(ctx, buildScene({ layout: 'blank', elements: [el] }), createPaintEnv());
    const { data } = ctx.getImageData(100, 310, 800, 180);
    let red = 0, dark = 0;
    for (let i = 0; i < data.length; i += 4) {
      const x = (i / 4) % 800;
      if (data[i] > 200 && data[i + 1] < 60) red = Math.max(red, x);
      if (data[i] < 60 && data[i + 1] < 60 && data[i + 2] < 60) dark = Math.max(dark, x);
    }
    expect(red).toBeLessThan(dark); // the dots, in the cell's own ink
    expect(dark).toBeLessThan(384);
    expect(dark).toBeGreaterThan(340);
  });
  it('draw no words of a formatted cell that is empty, or too narrow for a character', () => {
    const empty = { ...tableOf([]), fmt: { 'columns.0': { bold: true }, 'rows.0.0': { italic: true, fontSize: 60, color: COLOURS[0] } } };
    const narrow = { ...tableOf([H(0), H(1)], { fontSize: 90 }), w: 60 };
    const cleared = { ...tableOf([H(0)]), rows: [['', '']], fmt: { 'rows.0.0': { runs: [{ text: '', bold: true, color: COLOURS[0] }] } } };
    expect(() => onPage(cleared)).not.toThrow();
    for (const el of [empty, narrow, cleared]) expect(onCanvas(el).map((ink) => ink.left)).toEqual(COLOURS.map(() => Infinity));
  });
  it.each([
    ['runs of several sizes on a line', [{ runs: [H(0), H(1, { fontSize: 96 }), H(2, { fontSize: 24 })] }]],
    ['lines smaller than the box\'s own type', [{ runs: [H(0, { fontSize: 20 })] }, { runs: [H(1, { fontSize: 20 })] }]],
    ['a superscript and a subscript', [{ runs: [H(0), H(1, { baseline: 'super' }), H(2, { baseline: 'sub' })] }, { runs: [H(3)] }]],
    ['levels, indents and spacing', [{ runs: [H(0)], level: 2 }, { runs: [H(1)], indent: 90, spaceBefore: 30, spaceAfter: 10 }, { runs: [H(2)], indent: 90, hanging: 40, lineSpacing: 2 }]],
    ['an empty paragraph, as tall as the type it holds', [{ runs: [H(0)] }, { runs: [{ text: '', fontSize: 90 }] }, { runs: [H(1)] }]],
    ['alignment', [{ runs: [H(0)], align: 'center' }, { runs: [H(1)], align: 'right' }]],
    ['bulleted lines, aligned too', [{ runs: [{ text: '-' }, H(0)], bullet: { kind: 'char' } }, { runs: [{ text: '-' }, H(1)], bullet: { kind: 'number' }, align: 'center' }]],
    ['a line of a superscript alone', [{ runs: [H(0, { baseline: 'super' })] }, { runs: [H(1)] }]],
    ['a superscript larger than the text beside it', [{ runs: [H(0), H(1, { baseline: 'super', fontSize: 120 })] }, { runs: [H(2)] }]],
    ['a number wider than its room', [{ runs: [{ text: '-' }, H(0)], bullet: { kind: 'number', scheme: 'romanUcPeriod', startAt: 88 } }, { runs: [{ text: '-' }, H(1)], bullet: { kind: 'number', startAt: 10000 }, align: 'center' }]],
    ['bullets with no indent', [{ runs: [{ text: '-' }, H(0)], bullet: { kind: 'number' }, indent: 0 }]],
    ['a line break that ends a paragraph', [{ runs: [H(0), { text: '\n' }] }, { runs: [H(1)] }]],
    ['a soft line break', [{ runs: [H(0), { text: '\n' }, H(1)] }]],
  ])('place %s alike', (_, paragraphs) => {
    const el = textBox(paragraphs, { bold: true, fontFamily: 'Arial' }), ink = onCanvas(el), page = onPage(el);
    for (const i of COLOURS.keys()) {
      if (!paragraphs.some((p) => p.runs.some((r) => r.color === COLOURS[i]))) continue;
      expect(Math.abs(ink[i].left - page[i].left), `left of ${i}`).toBeLessThanOrEqual(2);
      expect(Math.abs(ink[i].bottom - page[i].bottom), `baseline of ${i}`).toBeLessThanOrEqual(2);
    }
  });
});
