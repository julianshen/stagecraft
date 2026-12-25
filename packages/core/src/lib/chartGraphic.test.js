import { describe, it, expect } from 'vitest';
import { chartGraphic, roadmapGraphic, sectorPath, CHART_FONTS } from './chartGraphic.js';
import { CHART_SERIES_OKLCH } from './chartSpec.js';
import { ROADMAP_OKLCH } from './roadmapSpec.js';

const of = (g, kind) => g.items.filter((it) => it.kind === kind);
const texts = (g) => of(g, 'text').map((t) => t.text);
const two = { chart: { categories: ['A', 'B'], series: [{ name: 'S1', values: [1, 2] }, { name: 'S2', values: [3, 4] }] } };

describe('chartGraphic — the frame every chart shares', () => {
  it('is drawn in a 1600 × 560 box (1200 × 560 for a donut)', () => {
    expect(chartGraphic({})).toMatchObject({ w: 1600, h: 560 });
    expect(chartGraphic({ chartType: 'donut' })).toMatchObject({ w: 1200, h: 560 });
  });

  it('draws the zero-based y axis: five gridlines and right-aligned tick labels up to a 1/2/5 ceiling', () => {
    const g = chartGraphic({ chart: { categories: ['a'], series: [{ values: [184] }] } });
    expect(of(g, 'line').map((l) => [l.x1, l.x2, l.y1])).toEqual([[60, 1540, 500], [60, 1540, 390], [60, 1540, 280], [60, 1540, 170], [60, 1540, 60]]);
    expect(of(g, 'line')[0]).toMatchObject({ stroke: '#e9e7e2', width: 1 });
    const ticks = of(g, 'text').slice(0, 5);
    expect(ticks.map((t) => t.text)).toEqual(['0', '50', '100', '150', '200']);
    expect(ticks[0]).toMatchObject({ x: 50, y: 505, anchor: 'end', fill: '#888', font: CHART_FONTS.tick });
  });

  it('sets a label as the SVG shows it: white space collapsed and trimmed, the value it edits kept as written', () => {
    const cat = chartGraphic({ chart: { categories: ['  Q1 \n\t 2025 ', 'Q2'], series: [{ values: [1, 2] }] } }).items.find((it) => it.edit?.field[0] === 'category');
    expect(cat.text).toBe('Q1 2025');
    expect(cat.edit.value).toBe('  Q1 \n\t 2025 ');
  });

  it('rounds the axis up to 1, 2 or 5 times a power of ten, and to 10 when every value is 0', () => {
    const top = (values) => chartGraphic({ chart: { categories: values.map(String), series: [{ values }] } }).items.filter((it) => it.kind === 'text')[4].text;
    expect([[100], [4], [7], [0, 0], [-3]].map(top)).toEqual(['100', '5', '10', '10', '10']);
  });

  it('falls back to the shared default data (as the export does) when the slide has none', () => {
    expect(texts(chartGraphic({}))).toEqual(expect.arrayContaining(['Q1', 'Q2', 'Q3', 'Q4']));
  });

  it('never puts a non-finite number in a coordinate', () => {
    for (const chartType of ['line', 'bar', 'area', 'donut']) {
      const g = chartGraphic({ chartType, chart: { categories: ['a', 'b', 'c'], series: [{ values: [1, NaN, undefined] }] } });
      const numbers = (v) => (typeof v === 'number' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(numbers) : []);
      expect(numbers(g.items).every(Number.isFinite)).toBe(true);
    }
  });
});

describe('chartGraphic — line', () => {
  it('plots each series as a stroked path with white dots, over a gradient area for a single series', () => {
    const g = chartGraphic({ chart: { categories: ['a', 'b'], series: [{ values: [0, 10] }] } });
    const [area, line] = of(g, 'path');
    expect(area).toMatchObject({ closed: true, gradient: { color: CHART_SERIES_OKLCH[0], stops: [[0, 0.22], [1, 0]] } });
    expect(area.points).toEqual([[60, 500], [1540, 60], [1540, 500], [60, 500]]);
    expect(line).toMatchObject({ closed: false, fill: null, stroke: CHART_SERIES_OKLCH[0], width: 3, points: [[60, 500], [1540, 60]] });
    expect(of(g, 'circle')).toEqual([
      { kind: 'circle', cx: 60, cy: 500, r: 5, fill: 'white', stroke: CHART_SERIES_OKLCH[0], width: 2.5 },
      { kind: 'circle', cx: 1540, cy: 60, r: 5, fill: 'white', stroke: CHART_SERIES_OKLCH[0], width: 2.5 },
    ]);
  });

  it('badges the last value of a single series', () => {
    const g = chartGraphic({ chart: { categories: ['a', 'b'], series: [{ values: [0, 10] }] } });
    expect(of(g, 'rect').at(-1)).toMatchObject({ x: 1444, y: 62, w: 92, h: 32, rx: 4, fill: CHART_SERIES_OKLCH[0] });
    expect(of(g, 'text').at(-1)).toMatchObject({ text: '10', x: 1490, y: 83, anchor: 'middle', fill: 'white', font: CHART_FONTS.value });
  });

  it('gives several series a legend instead of the area and badge', () => {
    const g = chartGraphic(two);
    expect(of(g, 'path').some((p) => p.closed)).toBe(false);
    const legend = of(g, 'rect');
    expect(legend.map((r) => [r.x, r.y, r.w, r.fill, r.tag])).toEqual([[60, 10, 22, CHART_SERIES_OKLCH[0], 'legend'], [340, 10, 22, CHART_SERIES_OKLCH[1], 'legend']]);
    expect(of(g, 'text').slice(-2)).toMatchObject([
      { text: 'S1', x: 90, y: 28, fill: '#222', font: CHART_FONTS.legend, edit: { field: ['series', 0], value: 'S1', box: { x: 90, y: 10, w: 236, h: 24 } } },
      { text: 'S2', x: 370, y: 28, edit: { field: ['series', 1] } },
    ]);
  });

  it('labels each category under its point, editable in a box its slot wide', () => {
    const g = chartGraphic(two);
    const cats = of(g, 'text').filter((t) => t.edit?.field[0] === 'category');
    expect(cats).toMatchObject([
      { text: 'A', x: 60, y: 528, anchor: 'middle', fill: '#888', font: CHART_FONTS.category, edit: { box: { x: -680, y: 512, w: 1480, h: 24 }, value: 'A' } },
      { text: 'B', x: 1540, y: 528 },
    ]);
  });

  it('gives a single category a compact box, so it cannot centre off-screen', () => {
    const g = chartGraphic({ chart: { categories: ['Only'], series: [{ values: [3] }] } });
    expect(of(g, 'text').find((t) => t.text === 'Only').edit.box).toEqual({ x: 0, y: 512, w: 120, h: 24 });
  });

  it('shows a label as React would: a number as its digits, a boolean or null as nothing', () => {
    const g = chartGraphic({ chart: { categories: [0, true, null], series: [{ values: [1, 2, 3] }] } });
    const cats = of(g, 'text').filter((t) => t.edit?.field[0] === 'category');
    expect(cats.map((t) => t.text)).toEqual(['0', '', '']);
    expect(cats.map((t) => t.edit.value)).toEqual([0, true, null]);
  });
});

describe('chartGraphic — bar', () => {
  it('draws one column per category, the last in the accent, with its value above it', () => {
    const g = chartGraphic({ chartType: 'bar', chart: { categories: ['a', 'b'], series: [{ values: [5, 10] }] } });
    const bars = of(g, 'rect');
    expect(bars.map((r) => [r.x, r.y, r.w, r.h, r.rx, r.tag])).toEqual([[193.2, 280, 473.6, 220, 6, 'bar'], [933.2, 60, 473.6, 440, 6, 'bar']]);
    expect(bars.map((r) => r.fill)).toEqual(['oklch(0.78 0.07 265)', CHART_SERIES_OKLCH[0]]);
    expect(of(g, 'text').filter((t) => t.font === CHART_FONTS.bar).map((t) => [t.text, t.x, t.y])).toEqual([['5', 430, 264], ['10', 1170, 44]]);
  });

  it('groups one column per series in each category', () => {
    const g = chartGraphic({ ...two, chartType: 'bar' });
    const bars = of(g, 'rect').filter((r) => r.tag === 'bar');
    expect(bars).toHaveLength(4);
    expect(bars.map((r) => r.fill)).toEqual([CHART_SERIES_OKLCH[0], CHART_SERIES_OKLCH[1], CHART_SERIES_OKLCH[0], CHART_SERIES_OKLCH[1]]);
    expect(bars[1]).toMatchObject({ x: 60 + 740 * 0.15 + 259, w: 259 * 0.9, rx: 4 });
  });
});

describe('chartGraphic — area', () => {
  it('fills a single series with the accent gradient and outlines it, with dots', () => {
    const g = chartGraphic({ chartType: 'area', chart: { categories: ['a', 'b'], series: [{ values: [0, 10] }] } });
    const [area, line] = of(g, 'path');
    expect(area).toMatchObject({ closed: true, fillOpacity: 1, gradient: { color: CHART_SERIES_OKLCH[0], stops: [[0, 0.35], [1, 0.02]] } });
    expect(line).toMatchObject({ stroke: CHART_SERIES_OKLCH[0], width: 3.5 });
    expect(of(g, 'circle')).toHaveLength(2);
  });

  it('overlays several series as translucent fills in their own colours, without dots', () => {
    const g = chartGraphic({ ...two, chartType: 'area' });
    const areas = of(g, 'path').filter((p) => p.closed);
    expect(areas.map((p) => [p.fill, p.fillOpacity, p.gradient])).toEqual([[CHART_SERIES_OKLCH[0], 0.18, undefined], [CHART_SERIES_OKLCH[1], 0.18, undefined]]);
    expect(of(g, 'path').filter((p) => !p.closed).map((p) => p.width)).toEqual([3, 3]);
    expect(of(g, 'circle')).toHaveLength(0);
  });
});

describe('chartGraphic — donut', () => {
  it('draws a sector per value from 12 o\'clock, with the total in the middle', () => {
    const g = chartGraphic({ chartType: 'donut', chart: { categories: ['A', 'B'], series: [{ values: [3, 1] }] } });
    expect(of(g, 'sector')).toEqual([
      { kind: 'sector', cx: 280, cy: 280, r: 200, rin: 120, start: -90, end: 180, fill: CHART_SERIES_OKLCH[0] },
      { kind: 'sector', cx: 280, cy: 280, r: 200, rin: 120, start: 180, end: 270, fill: CHART_SERIES_OKLCH[1] },
    ]);
    expect(of(g, 'text').slice(0, 2)).toMatchObject([{ text: '4', x: 280, y: 274, anchor: 'middle' }, { text: 'Total', y: 314 }]);
  });

  it('keeps a single full slice just short of a whole turn, so its arc is drawn', () => {
    const g = chartGraphic({ chartType: 'pie', chart: { categories: ['Only'], series: [{ values: [5] }] } });
    expect(of(g, 'sector')[0]).toMatchObject({ start: -90, end: 269.99 });
  });

  it('lists each slice with its swatch, editable name and share, spaced to fit', () => {
    const g = chartGraphic({ chartType: 'donut', chart: { categories: ['A', ''], series: [{ values: [3, 1] }] } });
    expect(of(g, 'rect').map((r) => [r.x, r.y, r.w, r.rx])).toEqual([[640, 130, 26, 5], [640, 202, 26, 5]]);
    expect(of(g, 'text').slice(2)).toMatchObject([
      { text: 'A', x: 680, y: 150, font: CHART_FONTS.slice, edit: { field: ['category', 0], box: { x: 680, y: 130, w: 380, h: 30 } } },
      { text: '75%', x: 1080, y: 150, anchor: 'end', fill: '#888' },
      { text: 'Series 2', y: 222 },
      { text: '25%' },
    ]);
  });

  it('shows 0% for every slice of an all-zero donut', () => {
    const g = chartGraphic({ chartType: 'donut', chart: { categories: ['x', 'y'], series: [{ values: [0, 0] }] } });
    expect(texts(g)).toEqual(['0', 'Total', 'x', '0%', 'y', '0%']);
  });
});

describe('sectorPath', () => {
  it('is the SVG path of a ring sector, the large-arc flag set past half a turn', () => {
    expect(sectorPath({ cx: 0, cy: 0, r: 2, rin: 1, start: 0, end: 90 })).toBe('M2,0 A2,2 0 0 1 1.2246467991473532e-16,2 L6.123233995736766e-17,1 A1,1 0 0 0 1,0 Z');
    expect(sectorPath({ cx: 0, cy: 0, r: 2, rin: 1, start: 0, end: 270 })).toContain(' 0 1 1 ');
  });
});

describe('roadmapGraphic', () => {
  it('is drawn in a 1600 × 540 box, a gridline and label per month', () => {
    const g = roadmapGraphic({ months: ['W1', 'W2'], lanes: [{ name: 'Lane', items: [] }] });
    expect(g).toMatchObject({ w: 1600, h: 540 });
    expect(of(g, 'line').slice(0, 2).map((l) => [l.x1, l.y1, l.y2, l.stroke, l.width])).toEqual([[180, 40, 150, '#eee', 1], [870, 40, 150, '#eee', 1]]);
    expect(of(g, 'text').slice(0, 2)).toMatchObject([
      { text: 'W1', x: 188, y: 32, fill: '#888', font: CHART_FONTS.month, edit: { field: ['month', 0], box: { x: 180, y: 14, w: 690, h: 20 } } },
      { text: 'W2', x: 878 },
    ]);
  });

  it('marks today with a dashed red line and label, only when the roadmap has a today', () => {
    expect(texts(roadmapGraphic({}))).toContain('TODAY');
    expect(texts(roadmapGraphic({ lanes: [] }))).not.toContain('TODAY');
    const today = of(roadmapGraphic({ months: ['a', 'b'], lanes: [], todayIndex: 1 }), 'line').at(-1);
    expect(today).toEqual({ kind: 'line', x1: 870, x2: 870, y1: 40, y2: 40, stroke: 'oklch(0.6 0.2 25)', width: 2, dash: [4, 4] });
  });

  it('draws each lane: its name, a rule under it, and a bar per item in its state colour', () => {
    const g = roadmapGraphic({ months: ['a', 'b'], lanes: [{ name: 'Build', items: [{ t: 1, d: 1, lbl: 'Ship', state: 'planned' }] }] });
    expect(of(g, 'text').find((t) => t.text === 'Build')).toMatchObject({ x: 30, y: 101, font: CHART_FONTS.lane, edit: { field: ['lane', 0], box: { x: 30, y: 80, w: 130, h: 30 } } });
    expect(of(g, 'line').at(-1)).toEqual({ kind: 'line', x1: 180, x2: 1560, y1: 149, y2: 149, stroke: '#eee' });
    expect(of(g, 'rect')).toEqual([{ kind: 'rect', x: 870, y: 77, w: 682, h: 36, rx: 6, fill: ROADMAP_OKLCH.planned, opacity: 0.5 }]);
    expect(of(g, 'text').at(-1)).toMatchObject({ text: 'Ship', x: 882, y: 101, fill: '#555', font: CHART_FONTS.milestone, edit: { field: ['milestone', 0, 0], box: { x: 874, y: 83, w: 682, h: 24 } } });
  });

  it('squeezes lanes and bars to fit many lanes in the box', () => {
    const lanes = Array.from({ length: 20 }, (_, i) => ({ name: `L${i}`, items: [{ t: 0, d: 1, lbl: 'x', state: 'done' }] }));
    const bars = of(roadmapGraphic({ lanes }), 'rect');
    expect(bars[0]).toMatchObject({ h: 11.5, y: 40 + 23 / 2 - 11.5 / 2 });
    expect(bars[1].y - bars[0].y).toBe(23);
  });
});
