import { describe, it, expect } from 'vitest';
import { chartSpec, chartData, chartTypeOf, CHART_TYPES, CHART_SERIES_OKLCH, CHART_SERIES_HEX } from './chartSpec.js';
import { oklchToHex } from './color.js';

describe('chart series palette', () => {
  it('is one ordered palette in two render targets (oklch canvas + hex export), aligned by index', () => {
    expect(CHART_SERIES_OKLCH.length).toBe(CHART_SERIES_HEX.length);
    expect(CHART_SERIES_OKLCH.length).toBeGreaterThanOrEqual(4);
    CHART_SERIES_OKLCH.forEach((c) => expect(c).toMatch(/^oklch\(/));
    CHART_SERIES_HEX.forEach((c) => expect(c).toMatch(/^[0-9A-F]{6}$/i));
    // Frozen so a consumer can't mutate the shared source of truth.
    expect(Object.isFrozen(CHART_SERIES_OKLCH)).toBe(true);
    expect(Object.isFrozen(CHART_SERIES_HEX)).toBe(true);
  });

  it('keeps each hex the exact sRGB of its oklch sibling, so the two cannot drift', () => {
    expect(CHART_SERIES_OKLCH.map(oklchToHex)).toEqual(CHART_SERIES_HEX);
  });
});

describe('chartData', () => {
  it('returns defaults when the slide carries no chart data', () => {
    const { categories, series } = chartData({});
    expect(categories.length).toBeGreaterThan(0);
    expect(series).toHaveLength(1);
    expect(series[0].values.length).toBe(categories.length);
  });

  it('coerces non-numeric values to 0', () => {
    const d = chartData({ chart: { categories: ['a', 'b', 'c'], series: [{ values: [5, 'oops', null] }] } });
    expect(d.series[0].values).toEqual([5, 0, 0]);
  });

  it('tolerates a null/undefined slide', () => {
    for (const arg of [null, undefined]) {
      const { categories, series } = chartData(arg);
      expect(categories.length).toBeGreaterThan(0);
      expect(series[0].values.length).toBe(categories.length);
    }
  });

  it('normalizes categories + series, padding/clipping values to the category count', () => {
    const d = chartData({ chart: { categories: ['a', 'b', 'c'], series: [{ name: 'S', values: [1] }, { values: [9, 8, 7, 6] }] } });
    expect(d.categories).toEqual(['a', 'b', 'c']);
    expect(d.series[0]).toEqual({ name: 'S', values: [1, 0, 0] });   // padded
    expect(d.series[1]).toEqual({ name: 'Series 2', values: [9, 8, 7] }); // clipped + named
  });
});

describe('chartSpec', () => {
  it('maps chartType to a pptxgenjs chart type, mirroring the canvas renderer', () => {
    expect(chartSpec({ chartType: 'bar' }).type).toBe('bar');
    expect(chartSpec({ chartType: 'line' }).type).toBe('line');
    expect(chartSpec({ chartType: 'area' }).type).toBe('area');
    expect(chartSpec({ chartType: 'donut' }).type).toBe('doughnut');
    expect(chartSpec({ chartType: 'pie' }).type).toBe('doughnut');  // canvas draws a donut for pie
    expect(chartSpec({ chartType: 'mystery' }).type).toBe('line');  // unknown → line (renderer default)
    expect(chartSpec({}).type).toBe('line');                        // missing → line (renderer default)
  });

  it('exports bar charts as vertical columns (barDir col), matching the canvas', () => {
    expect(chartSpec({ chartType: 'bar' }).barDir).toBe('col');
    expect(chartSpec({ chartType: 'line' }).barDir).toBeUndefined();
  });

  it('pads a series shorter than the categories so values align with labels', () => {
    const slide = { chartType: 'bar', chart: { categories: ['a', 'b', 'c'], series: [{ name: 'S', values: [5] }] } };
    expect(chartSpec(slide).data[0].values).toEqual([5, 0, 0]);
  });

  it('uses default categories/series when the slide carries no chart data', () => {
    const { data } = chartSpec({ chartType: 'bar' });
    expect(data).toHaveLength(1);
    expect(data[0].labels.length).toBeGreaterThan(0);
    expect(data[0].values.length).toBe(data[0].labels.length);
  });

  it('maps the slide chart data into pptxgenjs series ({name,labels,values})', () => {
    const slide = {
      chartType: 'line',
      chart: {
        categories: ['Jan', 'Feb', 'Mar'],
        series: [
          { name: 'Plan', values: [10, 20, 30] },
          { name: 'Actual', values: [12, 18, 33] },
        ],
      },
    };
    const { type, data } = chartSpec(slide);
    expect(type).toBe('line');
    expect(data).toHaveLength(2);
    expect(data[0]).toEqual({ name: 'Plan', labels: ['Jan', 'Feb', 'Mar'], values: [10, 20, 30] });
    expect(data[1].name).toBe('Actual');
  });

  it('truncates a series longer than the categories', () => {
    const slide = { chartType: 'bar', chart: { categories: ['a', 'b'], series: [{ name: 'S', values: [1, 2, 3, 4] }] } };
    expect(chartSpec(slide).data[0].values).toEqual([1, 2]);
  });

  it('tolerates a null/undefined series element', () => {
    const slide = { chartType: 'bar', chart: { categories: ['a', 'b'], series: [null, { name: 'S', values: [1, 2] }] } };
    const { data } = chartSpec(slide);
    expect(data[0]).toEqual({ name: 'Series 1', labels: ['a', 'b'], values: [0, 0] });
    expect(data[1].name).toBe('S');
  });

  it('keeps only a single series for pie / doughnut', () => {
    const multi = { categories: ['a', 'b'], series: [{ name: 'S1', values: [1, 2] }, { name: 'S2', values: [3, 4] }] };
    expect(chartSpec({ chartType: 'pie', chart: multi }).data).toHaveLength(1);
    expect(chartSpec({ chartType: 'donut', chart: multi }).data).toHaveLength(1);
  });

  it('names unnamed series and tolerates missing values (padded to categories)', () => {
    const slide = { chartType: 'bar', chart: { categories: ['a'], series: [{}] } };
    const s = chartSpec(slide).data[0];
    expect(s.name).toBe('Series 1');
    expect(s.values).toEqual([0]); // padded to the single category
  });
});

describe('chartTypeOf', () => {
  it('names the type every surface draws: pie → donut, unknown/missing → line', () => {
    expect(CHART_TYPES).toEqual(['line', 'bar', 'area', 'donut']);
    for (const t of CHART_TYPES) expect(chartTypeOf({ chartType: t })).toBe(t);
    expect(chartTypeOf({ chartType: 'pie' })).toBe('donut');
    expect(chartTypeOf({ chartType: 'radar' })).toBe('line');
    expect(chartTypeOf({})).toBe('line');
    expect(chartTypeOf(null)).toBe('line');
  });
});
