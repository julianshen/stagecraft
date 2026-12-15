// A table element laid out by a real browser: text can never change the size of the table or of a track.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createElement } from '@stagecraft/core/lib/elements.js';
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

  it('shows every cell boundary of an empty one-cell table', () => {
    show(table({ columns: [''], rows: [] }));
    const style = getComputedStyle(screen.getByRole('table'));
    expect(style.borderTopWidth).toBe('1px');
    expect(style.borderTopStyle).toBe('solid');
    expect(size(screen.getByRole('table'))).toEqual([400, 120]);
  });

  it('stays legible at its smallest size', () => {
    show(table({ w: 96, h: 72 }));
    expect(getComputedStyle(screen.getByRole('table')).fontSize).toBe('14px');
    expect(size(screen.getByRole('table'))).toEqual([96, 72]);
  });
});
