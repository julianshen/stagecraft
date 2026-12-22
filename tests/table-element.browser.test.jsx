// A table element laid out by a real browser: text can never change the size of the table or of a track.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createElement } from '@stagecraft/core/lib/elements.js';
import { tableMetrics } from '@stagecraft/core/lib/tableData.js';
import { ElementsLayer } from '../packages/react/src/components/slides/SlideRenderer.jsx';
import { injectChromeSheets } from './helpers/chromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';

beforeAll(() => injectChromeSheets(slidesCss));
afterEach(cleanup);

const LONG = 'Pneumonoultramicroscopicsilicovolcanoconiosis'.repeat(6);
const table = (over = {}) => ({ ...createElement('table', { id: 't', rowCount: 3, columnCount: 4 }), x: 0, y: 0, w: 400, h: 120, ...over });
const show = (el) => render(
  <div style={{ position: 'relative', width: 400, height: 300 }}><ElementsLayer elements={[el]} /></div>,
);
const size = (node) => { const { width, height } = node.getBoundingClientRect(); return [Math.round(width), Math.round(height)]; };

describe('a table element in a browser', () => {
  it('keeps its box and equal tracks with a long unbroken string in one cell', () => {
    show(table({ columns: [LONG, 'B', 'C', 'D'], rows: [['1', '2', '3', '4'], ['', '', '', LONG]] }));
    expect(size(screen.getByRole('table'))).toEqual([400, 120]);
    const widths = screen.getAllByRole('columnheader').map((cell) => cell.getBoundingClientRect().width);
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(0.5);
    const heights = [...screen.getAllByRole('columnheader'), ...screen.getAllByRole('cell')].map((cell) => cell.getBoundingClientRect().height);
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(0.5);
  });

  it('cuts the long string with an ellipsis and keeps every character in the document', () => {
    show(table({ columns: [LONG, 'B', 'C', 'D'] }));
    const text = screen.getAllByRole('columnheader')[0].firstElementChild;
    expect(text.scrollWidth).toBeGreaterThan(text.clientWidth);
    expect(getComputedStyle(text).textOverflow).toBe('ellipsis');
    expect(text.textContent).toBe(LONG);
  });

  it('keeps one line for text with spaces, an emoji and a right-to-left word', () => {
    show(table({ columns: ['one two three four five six seven eight nine ten eleven twelve', '😀 مرحبا 😀 مرحبا 😀 مرحبا 😀 مرحبا', 'C', 'D'] }));
    const [first, second, plain] = screen.getAllByRole('columnheader').map((cell) => cell.getBoundingClientRect().height);
    expect(first).toBe(plain);
    expect(second).toBe(plain);
    for (const header of screen.getAllByRole('columnheader').slice(0, 2)) {
      const text = header.firstElementChild;
      expect(text.scrollHeight).toBeLessThanOrEqual(Math.ceil(parseFloat(getComputedStyle(text).lineHeight)));
    }
  });

  it('stays legible at its smallest size, with text inside its 24 px track', () => {
    show(table({ w: 96, h: 72, columns: ['Ag', 'b', 'c', 'd'] }));
    expect(getComputedStyle(screen.getByRole('table')).fontSize).toBe('14px');
    expect(size(screen.getByRole('table'))).toEqual([96, 72]);
    const header = screen.getAllByRole('columnheader')[0];
    const cell = header.getBoundingClientRect(), text = header.firstElementChild.getBoundingClientRect();
    expect(text.width).toBeGreaterThan(0);
    expect(text.top).toBeGreaterThanOrEqual(cell.top);
    expect(text.bottom).toBeLessThanOrEqual(cell.bottom);
  });

  it('gives every cell exactly the track the canvas and the export use', () => {
    const el = table({ w: 400, h: 120, columns: ['a', 'b'], rows: [['1', '2'], ['3', '4']] });
    show(el);
    const { rowH, colW } = tableMetrics(el);
    const origin = screen.getByRole('table').getBoundingClientRect();
    [...screen.getAllByRole('columnheader'), ...screen.getAllByRole('cell')].forEach((cell, index) => {
      const box = cell.getBoundingClientRect();
      expect([box.left - origin.left, box.top - origin.top, box.width, box.height])
        .toEqual([(index % 2) * colW, Math.floor(index / 2) * rowH, colW, rowH]);
    });
  });

  it('draws the outside rule inside its box', () => {
    show(table({ columns: [''], rows: [] }));
    const style = getComputedStyle(screen.getByRole('table'));
    expect([style.outlineStyle, style.outlineWidth, style.outlineOffset]).toEqual(['solid', '1px', '-1px']);
  });
});

describe('a table element scaled down, as on a phone', () => {
  // A slide is drawn at 1920 px and scaled to its room: on a phone a 1 px rule comes out at about half a device
  // pixel, and Safari leaves some such rules out, so the table looked like it had fewer rows and columns. Every
  // rule is at least one device pixel on screen, whatever the scale.
  it('draws every rule at least one device pixel wide', async () => {
    const { ScaledSlide } = await import('../packages/react/src/components/ui/Primitives.jsx');
    const el = { ...createElement('table', { id: 't', rowCount: 3, columnCount: 3 }), x: 320, y: 444, w: 1280, h: 192 };
    render(
      <div style={{ width: 344, height: 194 }}>
        <ScaledSlide><div style={{ position: 'relative', width: 1920, height: 1080 }}><ElementsLayer elements={[el]} /></div></ScaledSlide>
      </div>,
    );
    await new Promise(requestAnimationFrame);
    const scale = 344 / 1920;
    const devicePx = 1 / (scale * window.devicePixelRatio);
    const cells = [...screen.getAllByRole('columnheader'), ...screen.getAllByRole('cell')];
    const rights = cells.filter((_, i) => i % 3 !== 2).map((cell) => parseFloat(getComputedStyle(cell).borderRightWidth));
    const bottoms = cells.slice(0, 6).map((cell) => parseFloat(getComputedStyle(cell).borderBottomWidth));
    for (const width of [...rights, ...bottoms]) expect(width).toBeGreaterThanOrEqual(devicePx - 0.01);
    expect(parseFloat(getComputedStyle(screen.getByRole('table')).outlineWidth)).toBeGreaterThanOrEqual(devicePx - 0.01);
  });

  it('keeps the 1 px rule where 1 px is already a device pixel or more', () => {
    show(table());
    expect(parseFloat(getComputedStyle(screen.getAllByRole('columnheader')[0]).borderRightWidth)).toBe(1);
  });
});
