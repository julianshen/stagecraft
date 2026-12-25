// K3.3: a chart or roadmap is one geometry (core lib/chartGraphic.js) that the DOM draws as SVG and the canvas paints
// (renderer canvas/paint.js). Here both draw the same graphic, the SVG rasterised by the browser and the canvas by the
// painter, and the two pictures must agree: every primitive, colour, gradient and label where the SVG puts it.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

import { ChartByType, RoadmapGraphic } from '../packages/react/src/components/slides/SlideRenderer.jsx';
import { chartGraphic, roadmapGraphic } from '../packages/core/src/lib/chartGraphic.js';
import { createPaintEnv, paintNode, paintSlide } from '../packages/renderer/src/canvas/paint.js';

// Room left round the graphic in both pictures, so one that draws outside its box (the SVG clips to its own) shows it.
const MARGIN = 400;
const canvasOf = (graphicW, graphicH) => {
  const w = graphicW + 2 * MARGIN, h = graphicH + 2 * MARGIN;
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width: w, height: h });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  return ctx;
};

// The SVG as the browser draws it: the markup, sized to its own box, as an image.
async function svgPixels(markup, { w, h }) {
  const svg = markup.replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" `).replace(' width="100%"', '');
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const ctx = canvasOf(w, h);
  ctx.drawImage(img, MARGIN, MARGIN);
  return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data;
}

function canvasPixels(graphic) {
  const ctx = canvasOf(graphic.w, graphic.h);
  paintNode(ctx, { id: 'g', kind: 'graphic', x: MARGIN, y: MARGIN, w: graphic.w, h: graphic.h, rot: 0, sx: 1, sy: 1, opacity: 1, shadow: null, graphic }, createPaintEnv());
  return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data;
}

// The share of pixels where the two pictures differ (a channel off by more than 16 of 255). They are the same picture
// to the pixel; a corner the wrong shape, a gradient half as strong or a label set the wrong side of its anchor is not.
function mismatch(a, b) {
  let off = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 16) off += 1;
  }
  return off / (a.length / 4);
}

const EXACT = 0.00001;
const two = { categories: ['Q1', 'Q2', 'Q3', 'Q4'], series: [{ name: 'North', values: [12, 30, 22, 41] }, { name: 'South', values: [8, 14, 35, 20] }] };
const one = { categories: ['Jan', 'Feb', 'Mar', 'Apr', 'May'], series: [{ name: 'Revenue', values: [112, 131, 149, 120, 184] }] };
const CHARTS = [
  ['line', one], ['line', two], ['bar', one], ['bar', two],
  ['bar', { categories: ['None', 'Some'], series: [{ values: [0, 3] }] }], // a bar of 0 has no area, and is not drawn
  ['area', one], ['area', two],
  ['line', { categories: ['  Q1   2025 ', 'Q2'], series: [{ name: ' North  ', values: [3, 5] }, { name: 'South', values: [4, 2] }] }], // spaces as SVG sets them
  // A value below the zero-based axis, and a label too long for its place, run off the graphic's box.
  ['line', { categories: ['A category name far too long to fit beside the edge of the chart it is in', 'B', 'C'], series: [{ values: [-10, 10, 5] }] }],
  ['area', { categories: ['A', 'B', 'C'], series: [{ values: [-10, 10, 5] }] }],
  ['donut', { categories: ['Alpha', 'Beta', 'Gamma'], series: [{ values: [5, 3, 2] }] }],
  ['donut', { categories: ['Only'], series: [{ values: [7] }] }],
  ['donut', { categories: ['Up', 'Down'], series: [{ values: [2, -0.5] }] }], // a negative slice, as SVG's arc flags draw it
];
const ROADMAPS = [
  ['demo', undefined],
  ['dense', { todayIndex: 2.5, months: ['A', 'B', 'C', 'D'], lanes: Array.from({ length: 9 }, (_, i) => ({ name: `Lane ${i}`, items: [{ t: i % 3, d: 1 + (i % 2), lbl: `Item ${i}`, state: ['done', 'inflight', 'atrisk', 'planned'][i % 4] }] })) }],
];

describe('the canvas paints a chart as its SVG draws it', () => {
  for (const [type, chart] of CHARTS) {
    it(`${type}, ${chart.series.length} series, ${chart.categories.length} categories`, async () => {
      const slide = { chartType: type, chart };
      const graphic = chartGraphic(slide);
      const svg = await svgPixels(renderToStaticMarkup(<ChartByType type={type} slide={slide} />), graphic);
      expect(mismatch(svg, canvasPixels(graphic))).toBeLessThanOrEqual(EXACT);
    });
  }
});

describe('the canvas paints a roadmap as its SVG draws it', () => {
  for (const [name, slide] of ROADMAPS) {
    it(name, async () => {
      const graphic = roadmapGraphic(slide);
      const svg = await svgPixels(renderToStaticMarkup(<RoadmapGraphic slide={slide} />), graphic);
      expect(mismatch(svg, canvasPixels(graphic))).toBeLessThanOrEqual(EXACT);
    });
  }
});

describe('a chart whose values overflow', () => {
  for (const type of ['line', 'area']) {
    it(`leaves the rest of the slide painted (${type})`, () => {
      const graphic = chartGraphic({ chartType: type, chart: { categories: ['A', 'B'], series: [{ values: [-1e308, 1] }] } });
      const frame = { rot: 0, sx: 1, sy: 1, opacity: 1, shadow: null };
      const ctx = canvasOf(graphic.w, graphic.h);
      paintSlide(ctx, { w: 1920, h: 1080, background: '#ffffff', nodes: [
        { id: 'g', kind: 'graphic', x: 0, y: 0, w: graphic.w, h: graphic.h, ...frame, graphic },
        { id: 'after', kind: 'graphic', x: 0, y: 700, w: 100, h: 100, ...frame, graphic: { w: 10, h: 10, items: [{ kind: 'rect', x: 0, y: 0, w: 10, h: 10, rx: 0, fill: '#ff0000' }] } },
      ] }, createPaintEnv());
      expect([...ctx.getImageData(50, 750, 1, 1).data]).toEqual([255, 0, 0, 255]);
    });
  }
});
