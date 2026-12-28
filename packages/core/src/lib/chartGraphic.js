// The chart and roadmap graphics as drawing primitives — one geometry that the DOM's SVG (SlideRenderer) and the
// canvas painter (Phase K, docs/CANVAS-EDITOR.md) both draw, so the two cannot drift. Pure: no React, no DOM.
//
// A graphic is { w, h, items }: its own coordinate box (an SVG viewBox, scaled to the width it is shown at) and its
// primitives in paint order, every coordinate absolute in that box:
//   rect   { x, y, w, h, rx, fill, opacity?, tag? }       tag 'bar' | 'legend' marks what the SVG tags (data-bar …)
//   line   { x1, y1, x2, y2, stroke, width?, dash? }      width absent: the SVG default, 1
//   path   { points, closed, fill, fillOpacity?, gradient?, stroke?, width? }
//          a polyline, or a closed polygon; `gradient` { color, stops: [[offset, opacity]…] } runs top to bottom of
//          the path's own bounds (SVG's objectBoundingBox), in place of `fill`
//   circle { cx, cy, r, fill, stroke, width }
//   sector { cx, cy, r, rin, start, end, fill }           a ring sector, angles in degrees clockwise from 3 o'clock
//   text   { x, y, text, font, fill, anchor?, edit? }     one line at a baseline; anchor 'middle' | 'end' (else start);
//          `edit` { field, value, box } is the inline edit a label offers on the editing canvas
// Colours are CSS colours, as the SVG has always drawn them.
import { chartData, chartTypeOf, CHART_SERIES_OKLCH } from './chartSpec.js';
import { roadmapModel, ROADMAP_OKLCH } from './roadmapSpec.js';

const MONO = 'JetBrains Mono';
const SANS = 'Inter';
const font = (fontSize, fontFamily, fontWeight) => Object.freeze(fontWeight ? { fontSize, fontFamily, fontWeight } : { fontSize, fontFamily });
const SMALL_MONO = font(18, MONO), NAME = font(20, SANS, 600);
export const CHART_FONTS = Object.freeze({
  tick: SMALL_MONO, category: SMALL_MONO, value: font(18, MONO, 600), bar: font(20, MONO, 600),
  legend: NAME, total: font(44, MONO, 600), totalLabel: font(20, MONO), slice: font(26, SANS, 600), share: font(26, MONO),
  month: font(16, MONO), today: font(16, MONO, 600), lane: NAME, milestone: font(16, SANS, 500),
});

// What React shows for a label written into the markup: nothing for null, undefined or a boolean.
export const shown = (v) => (v == null || typeof v === 'boolean' ? '' : String(v));
// …and as the browser sets it in a line of text (an SVG label, a white-space: normal block): runs of white space one
// space (`squeeze`), none at either end.
export const squeeze = (v) => shown(v).replace(/[ \t\n\r\f]+/g, ' ');
export const collapse = (v) => squeeze(v).replace(/^ | $/g, '');
const text = (value, x, y, font, fill, anchor) => ({ kind: 'text', x, y, text: collapse(value), font, fill, ...(anchor && { anchor }) });
const label = (value, x, y, font, fill, field, box, anchor) => ({ ...text(value, x, y, font, fill, anchor), edit: { field, value, box } });

// ---- Charts ----
const CW = 1600, CH = 560, CP = 60;
const ACCENT = CHART_SERIES_OKLCH[0];
const colorAt = (i) => CHART_SERIES_OKLCH[i % CHART_SERIES_OKLCH.length];

// Round a max up to a "nice" axis ceiling (1/2/5 × 10^k); zero-based ticks.
function chartCeil(v) {
  if (!(v > 0)) return 10;
  const mag = 10 ** Math.floor(Math.log10(v));
  const n = v / mag;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * mag;
}
const yScale = (top) => (v) => CH - CP - (v / top) * (CH - CP * 2);
const xScale = (n) => (i) => CP + (i * (CW - CP * 2)) / Math.max(1, n - 1);
// One ceiling across every series, so several share one scale.
const seriesTop = (series) => chartCeil(Math.max(0, ...series.flatMap((s) => s.values)));

// The zero-based y axis: a gridline and a tick label per fifth.
function grid(top) {
  const y = yScale(top);
  return [0, 1, 2, 3, 4].map((i) => Math.round((top * i) / 4)).flatMap((v) => [
    { kind: 'line', x1: CP, x2: CW - CP, y1: y(v), y2: y(v), stroke: '#e9e7e2', width: 1 },
    text(v, CP - 10, y(v) + 5, CHART_FONTS.tick, '#888', 'end'),
  ]);
}

// A category's label under the axis, centred on `cx`, editable in a box its slot wide.
const category = (value, i, cx, w) => label(value, cx, CH - CP + 28, CHART_FONTS.category, '#888', ['category', i], { x: cx - w / 2, y: CH - CP + 12, w, h: 24 }, 'middle');

// A swatch and an editable name per series, across the top margin, closer as the series grow.
function legend(series) {
  const gap = Math.min(280, (CW - 120) / series.length);
  return series.flatMap((s, i) => {
    const x = CP + i * gap;
    return [
      { kind: 'rect', x, y: 10, w: 22, h: 22, rx: 4, fill: colorAt(i), tag: 'legend' },
      label(s.name, x + 30, 28, CHART_FONTS.legend, '#222', ['series', i], { x: x + 30, y: 10, w: Math.max(40, gap - 44), h: 24 }),
    ];
  });
}

// The plot's x positions, and each category label (a single category gets a compact box so it can't centre off-screen).
function pointAxis(categories) {
  const x = xScale(categories.length);
  const slot = categories.length > 1 ? x(1) - x(0) : 2 * CP;
  return { x, labels: categories.map((c, i) => category(c, i, x(i), slot)) };
}
const pointsOf = (values, x, y) => values.map((v, i) => [x(i), y(v)]);
// The area under a series: its points, then down to the axis and back.
const areaOf = (values, x, y) => [...pointsOf(values, x, y), [x(values.length - 1), CH - CP], [x(0), CH - CP]];
const dots = (values, x, y, stroke) => values.map((v, i) => ({ kind: 'circle', cx: x(i), cy: y(v), r: 5, fill: 'white', stroke, width: 2.5 }));

function lineChart({ categories, series }) {
  const multi = series.length > 1;
  const top = seriesTop(series);
  const y = yScale(top);
  const { x, labels } = pointAxis(categories);
  const first = series[0].values;
  const last = first[first.length - 1];
  const items = [...grid(top), ...labels];
  if (!multi) items.push({ kind: 'path', points: areaOf(first, x, y), closed: true, fill: null, gradient: { color: ACCENT, stops: [[0, 0.22], [1, 0]] } });
  series.forEach((s, si) => items.push(
    { kind: 'path', points: pointsOf(s.values, x, y), closed: false, fill: null, stroke: colorAt(si), width: 3 },
    ...dots(s.values, x, y, colorAt(si)),
  ));
  if (multi) return [...items, ...legend(series)];
  // The last value, badged above its point.
  const bx = Math.max(CP, x(first.length - 1) - 96), by = Math.max(CP + 22, y(last) - 30);
  return [...items, { kind: 'rect', x: bx, y: by - 20, w: 92, h: 32, rx: 4, fill: ACCENT }, text(last, bx + 46, by + 1, CHART_FONTS.value, 'white', 'middle')];
}

function barChart({ categories, series }) {
  const top = seriesTop(series);
  const y = yScale(top);
  const slot = (CW - CP * 2) / categories.length;
  const height = (v) => Math.max(0, CH - CP - y(v));
  const items = grid(top);
  if (series.length === 1) {
    const { values } = series[0];
    values.forEach((v, i) => items.push(
      { kind: 'rect', x: CP + i * slot + slot * 0.18, y: y(v), w: slot * 0.64, h: height(v), rx: 6, fill: i === values.length - 1 ? ACCENT : 'oklch(0.78 0.07 265)', tag: 'bar' },
      text(v, CP + i * slot + slot * 0.5, y(v) - 16, CHART_FONTS.bar, '#222', 'middle'),
      category(categories[i], i, CP + i * slot + slot * 0.5, slot),
    ));
    return items;
  }
  const bw = (slot * 0.7) / series.length;
  categories.forEach((c, i) => {
    const gx = CP + i * slot;
    series.forEach((s, si) => items.push({ kind: 'rect', x: gx + slot * 0.15 + si * bw, y: y(s.values[i]), w: bw * 0.9, h: height(s.values[i]), rx: 4, fill: colorAt(si), tag: 'bar' }));
    items.push(category(c, i, gx + slot * 0.5, slot));
  });
  return [...items, ...legend(series)];
}

function areaChart({ categories, series }) {
  const multi = series.length > 1;
  const top = seriesTop(series);
  const y = yScale(top);
  const { x, labels } = pointAxis(categories);
  const items = [...grid(top), ...labels];
  // One series: the accent gradient, outlined, with dots. Several: a translucent fill in each colour, no dots.
  series.forEach((s, si) => items.push(
    { kind: 'path', points: areaOf(s.values, x, y), closed: true, ...(multi ? { fill: colorAt(si) } : { fill: null, gradient: { color: ACCENT, stops: [[0, 0.35], [1, 0.02]] } }), fillOpacity: multi ? 0.18 : 1 },
    { kind: 'path', points: pointsOf(s.values, x, y), closed: false, fill: null, stroke: multi ? colorAt(si) : ACCENT, width: multi ? 3 : 3.5 },
    ...(multi ? [] : dots(s.values, x, y, ACCENT)),
  ));
  return multi ? [...items, ...legend(series)] : items;
}

function donutChart({ categories, series }) {
  const values = series[0].values;
  const sum = values.reduce((a, b) => a + b, 0);
  const total = sum || 1; // no /0 in the angles and shares; the label shows the real sum
  const [cx, cy, r, rin] = [280, 280, 200, 120];
  let at = -90;
  const items = values.map((v, i) => {
    const turn = (v / total) * 360;
    // A whole turn would start and end at one point and draw nothing, so it stops just short.
    const sector = { kind: 'sector', cx, cy, r, rin, start: at, end: at + Math.min(turn, 359.99), fill: colorAt(i) };
    at += turn;
    return sector;
  });
  items.push(text(sum, cx, cy - 6, CHART_FONTS.total, '#222', 'middle'), text('Total', cx, cy + 34, CHART_FONTS.totalLabel, '#888', 'middle'));
  // The legend: a swatch, the editable slice name and its share per value, closer as the slices grow.
  const step = Math.min(72, 420 / values.length);
  values.forEach((v, i) => {
    const ly = 130 + i * step;
    const name = categories[i] || `Series ${i + 1}`;
    items.push(
      { kind: 'rect', x: 640, y: ly, w: 26, h: 26, rx: 5, fill: colorAt(i) },
      label(name, 680, ly + 20, CHART_FONTS.slice, '#222', ['category', i], { x: 680, y: ly, w: 380, h: 30 }),
      text(`${Math.round((v / total) * 100)}%`, 1080, ly + 20, CHART_FONTS.share, '#888', 'end'),
    );
  });
  return items;
}

const CHARTS = { line: lineChart, bar: barChart, area: areaChart, donut: donutChart };

/** A chart slide's graphic, from the same data (chartData) the export writes. */
export function chartGraphic(slide) {
  const type = chartTypeOf(slide);
  return { w: type === 'donut' ? 1200 : CW, h: CH, items: CHARTS[type](chartData(slide)) };
}

/** The SVG path of a ring sector (a donut slice). */
export function sectorPath({ cx, cy, r, rin, start, end }) {
  const [s, e] = [(start * Math.PI) / 180, (end * Math.PI) / 180];
  const big = end - start > 180 ? 1 : 0;
  return `M${cx + r * Math.cos(s)},${cy + r * Math.sin(s)} A${r},${r} 0 ${big} 1 ${cx + r * Math.cos(e)},${cy + r * Math.sin(e)} `
    + `L${cx + rin * Math.cos(e)},${cy + rin * Math.sin(e)} A${rin},${rin} 0 ${big} 0 ${cx + rin * Math.cos(s)},${cy + rin * Math.sin(s)} Z`;
}

// ---- Roadmap ----
const RW = 1600, RH = 540, LEFT = 180;

/** A roadmap slide's graphic, from the same model (roadmapModel) the export draws. */
export function roadmapGraphic(slide) {
  const { months, lanes, todayIndex } = roadmapModel(slide);
  // Lanes shrink below 110 once there are enough to overflow the box, and bars with them (≤4 lanes keep 110 and 36).
  const laneH = lanes.length ? Math.min(110, (RH - 80) / lanes.length) : 0;
  const barH = Math.min(36, laneH * 0.5);
  // The edit boxes are capped to the lane, and centred in it.
  const nameH = Math.min(30, laneH);
  const mileH = Math.min(24, laneH);
  const monthW = (RW - LEFT - 40) / months.length;
  const bottom = 40 + lanes.length * laneH;
  const items = months.flatMap((m, i) => [
    { kind: 'line', x1: LEFT + i * monthW, x2: LEFT + i * monthW, y1: 40, y2: bottom, stroke: '#eee', width: 1 },
    label(m, LEFT + i * monthW + 8, 32, CHART_FONTS.month, '#888', ['month', i], { x: LEFT + i * monthW, y: 14, w: monthW, h: 20 }),
  ]);
  if (todayIndex != null) {
    const tx = LEFT + todayIndex * monthW;
    items.push(
      { kind: 'line', x1: tx, x2: tx, y1: 40, y2: bottom, stroke: 'oklch(0.6 0.2 25)', width: 2, dash: [4, 4] },
      text('TODAY', tx + 8, 58, CHART_FONTS.today, 'oklch(0.6 0.2 25)'),
    );
  }
  lanes.forEach((lane, li) => {
    const top = 40 + li * laneH;
    items.push(
      label(lane.name, 30, top + laneH / 2 + 6, CHART_FONTS.lane, '#222', ['lane', li], { x: 30, y: top + (laneH - nameH) / 2, w: LEFT - 50, h: nameH }),
      { kind: 'line', x1: LEFT, x2: RW - 40, y1: top + laneH - 1, y2: top + laneH - 1, stroke: '#eee' },
    );
    lane.items.forEach((it, ii) => {
      const x = LEFT + it.t * monthW;
      const planned = it.state === 'planned';
      items.push(
        { kind: 'rect', x, y: top + laneH / 2 - barH / 2, w: Math.max(2, it.d * monthW - 8), h: barH, rx: 6, fill: ROADMAP_OKLCH[it.state], opacity: planned ? 0.5 : 1 },
        label(it.lbl, x + 12, top + laneH / 2 + 6, CHART_FONTS.milestone, planned ? '#555' : 'white', ['milestone', li, ii],
          { x: x + 4, y: top + (laneH - mileH) / 2, w: Math.max(40, it.d * monthW - 8), h: mileH }),
      );
    });
  });
  return { w: RW, h: RH, items };
}
