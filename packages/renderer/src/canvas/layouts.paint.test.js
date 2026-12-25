// Pixel probes for compiled layouts (the `chromium` project): the text metrics the compilers stack blocks with are
// the painter's own, letter spacing paints, and a compiled slide paints each text block inside the box it was given.
// (Where those boxes sit against the DOM renderer: tests/layout-scene.browser.test.jsx.)
import { describe, it, expect } from 'vitest';
import { buildScene } from './scene.js';
import { paintSlide, createPaintEnv, textMetrics, canvasFont } from './paint.js';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';

const W = 1920, H = 1080;

// The box around everything painted that is not the background, in slide px (null when nothing is), looking only
// inside `region` (a box in slide px; the whole slide by default). One canvas serves every call.
let canvas;
function inkBox(scene, region = { x: 0, y: 0, w: W, h: H }, env = createPaintEnv()) {
  canvas ??= Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  paintSlide(ctx, scene, env);
  const x0 = Math.max(0, Math.floor(region.x)), y0 = Math.max(0, Math.floor(region.y));
  const w = Math.min(W, Math.ceil(region.x + region.w)) - x0, h = Math.min(H, Math.ceil(region.y + region.h)) - y0;
  const { data } = ctx.getImageData(x0, y0, w, h);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data; // the background, at a corner nothing paints over
  let box = null;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b) < 30) continue;
      box ??= { left: x0 + x, top: y0 + y, right: x0 + x + 1, bottom: y0 + y + 1 };
      box.left = Math.min(box.left, x0 + x); box.right = Math.max(box.right, x0 + x + 1);
      box.top = Math.min(box.top, y0 + y); box.bottom = Math.max(box.bottom, y0 + y + 1);
    }
  }
  return box;
}
const textScene = (el) => buildScene({ layout: 'blank', elements: [{ id: 't', type: 'text', x: 100, y: 100, w: 1600, h: 400, color: '#000000', ...el }] });

describe('text metrics for the layout compilers', () => {
  const metrics = textMetrics();

  it('counts the lines the painter wraps a block to', () => {
    const el = { content: 'One two three four five six seven eight nine ten', fontSize: 60, w: 600 };
    const env = createPaintEnv();
    const sc = textScene(el);
    paintSlide(document.createElement('canvas').getContext('2d'), sc, env);
    expect(metrics.lines(el)).toBe(env.prepared.get(sc.nodes[0]).layout.lines.length);
    expect(metrics.lines(el)).toBeGreaterThan(1);
    expect(metrics.lines({ ...el, w: 1800 })).toBe(1);
    expect(metrics.lines({ ...el, content: '' })).toBe(0);
  });

  it('gives a `line-height: normal` line as the browser sets it, the font\'s line gap included', () => {
    // Fonts with and without a line gap: a fallback face often has one, which the canvas's font box leaves out.
    for (const [fontFamily, fontSize, weight] of [[undefined, 140, 600], [undefined, 38, 500], ['JetBrains Mono', 18, 400], ['serif', 72, 400], ['Georgia', 40, 700]]) {
      const div = document.createElement('div');
      Object.assign(div.style, { position: 'fixed', fontFamily: canvasFont(fontFamily), fontSize: `${fontSize}px`, fontWeight: weight, lineHeight: 'normal' });
      div.textContent = 'Hg';
      document.body.append(div);
      const { ascent, descent, normal } = metrics.font({ fontSize, fontFamily, weight, bold: weight >= 600 });
      expect(normal, `${fontFamily} ${fontSize}`).toBe(div.getBoundingClientRect().height);
      expect(ascent + descent).toBeLessThanOrEqual(normal);
      expect(Number.isInteger(ascent) && Number.isInteger(descent)).toBe(true);
      div.remove();
    }
  });

  it('measures the advance of a block\'s last line, with its letter spacing', () => {
    const el = { content: 'Hello', fontSize: 40, w: 1000 };
    expect(metrics.lastLineWidth({ ...el, letterSpacing: 10 }) - metrics.lastLineWidth(el)).toBeCloseTo(50, 0);
    expect(metrics.lastLineWidth({ ...el, fontSize: 80 })).toBeCloseTo(2 * metrics.lastLineWidth(el), 0);
    // Wrapped, the last line is the last word alone.
    expect(metrics.lastLineWidth({ ...el, content: 'Hello Hello', w: metrics.lastLineWidth(el) + 5 })).toBeCloseTo(metrics.lastLineWidth(el), 0);
    expect(metrics.lastLineWidth({ ...el, content: '' })).toBe(0);
  });

  it('measures afresh at a new font epoch', () => {
    const env = createPaintEnv();
    const m = textMetrics(env);
    const el = { content: 'Hello there', fontSize: 40, w: 1000 };
    m.lines(el);
    const { misses } = env.measures.stats();
    env.fontEpoch += 1;
    m.lines(el);
    expect(env.measures.stats().misses).toBe(misses * 2);
  });
});

describe('painting a compiled layout', () => {
  it('paints letter spacing: a spaced word runs wider by the spacing between its letters', () => {
    const band = { x: 0, y: 200, w: W, h: 200 }; // the box (y 100–500) centres its line
    const plain = inkBox(textScene({ content: 'IIIIIIII', fontSize: 80 }), band);
    const spaced = inkBox(textScene({ content: 'IIIIIIII', fontSize: 80, letterSpacing: 20 }), band);
    expect(spaced.left).toBeCloseTo(plain.left, -1);
    expect(spaced.right - spaced.left - (plain.right - plain.left)).toBeCloseTo(7 * 20, -1);
  });

  it.each(SAMPLE_DECK.slides.filter((s) => ['cover', 'text', 'thanks', 'agenda', 'kpi', 'split', 'risks', 'table', 'chart', 'roadmap'].includes(s.layout)).map((s) => [s.layout, s]))(
    'paints each text block of %s inside its box, on the layout background',
    (_, slide) => {
      const context = { deck: SAMPLE_DECK, sectionName: 'Market', num: 3, total: 14 };
      const env = createPaintEnv();
      const metrics = textMetrics(env);
      const scene = buildScene(slide, undefined, { ...context, metrics });
      expect(scene.template).toBe(false);
      for (const el of scene.nodes.filter((n) => n.kind === 'text')) {
        // Alone on the slide's background, opaque, so its ink shows wherever it lands (looking a box-height around it).
        const ink = inkBox({ ...scene, nodes: [{ ...el, opacity: 1 }] }, { x: el.x - 40, y: el.y - el.h, w: el.w + 80, h: 3 * el.h }, env);
        expect(ink, el.content).not.toBeNull();
        expect(ink.top, `${el.content} top`).toBeGreaterThanOrEqual(el.y - 2);
        expect(ink.bottom, `${el.content} bottom`).toBeLessThanOrEqual(el.y + el.h + 2);
        if (el.align === 'right') expect(ink.right, `${el.content} right`).toBeLessThanOrEqual(el.x + el.w + 2);
        else expect(Math.abs(ink.left - el.x), `${el.content} left`).toBeLessThanOrEqual(el.fontSize * 0.15);
      }
    },
  );

  it.each(SAMPLE_DECK.slides.filter((s) => ['chart', 'roadmap'].includes(s.layout)).map((s) => [s.layout, s]))(
    'paints the %s graphic inside its box, scaled to it',
    (_, slide) => {
      const env = createPaintEnv();
      const scene = buildScene(slide, undefined, { deck: SAMPLE_DECK, metrics: textMetrics(env) });
      const node = scene.nodes.find((n) => n.kind === 'graphic');
      const ink = inkBox({ ...scene, nodes: [node] }, { x: node.x - 40, y: node.y - 40, w: node.w + 80, h: node.h + 80 }, env);
      expect(ink.left).toBeGreaterThanOrEqual(node.x);
      expect(ink.top).toBeGreaterThanOrEqual(node.y);
      expect(ink.right).toBeLessThanOrEqual(node.x + node.w);
      expect(ink.bottom).toBeLessThanOrEqual(node.y + node.h);
      expect(ink.right - ink.left).toBeGreaterThan(node.w * 0.8); // it fills the width, as the SVG does
    },
  );
});
