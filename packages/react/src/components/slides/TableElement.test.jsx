import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { createElement } from '@stagecraft/core/lib/elements.js';
import { TABLE_PLACEHOLDER, TABLE_STYLE } from '@stagecraft/core/lib/tableData.js';
import { ElementsLayer } from './SlideRenderer.jsx';

const table = (over = {}) => ({
  ...createElement('table', { id: 't1', rowCount: 3, columnCount: 4 }),
  columns: ['Region', 'Q1', 'Q2', 'Q3'],
  rows: [['North', '10', '12', '15'], ['South', '8', '9', '']],
  ...over,
});
const show = (el) => render(<ElementsLayer elements={[el]} />);
const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

describe('a table element on a slide', () => {
  it('shows the header and every body cell, in order', () => {
    show(table());
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Region', 'Q1', 'Q2', 'Q3']);
    const [, north, south] = screen.getAllByRole('row');
    expect(within(north).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['North', '10', '12', '15']);
    expect(within(south).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['South', '8', '9', '']);
  });

  it('fills its box with equal columns and rows that cannot be pushed wider by their text', () => {
    show(table());
    expect(screen.getByRole('table').style).toMatchObject({
      position: 'absolute', left: '320px', top: '448px', width: '1280px', height: '192px',
      display: 'grid',
      gridTemplateRows: 'repeat(3, minmax(0, 1fr))',
    });
    for (const row of screen.getAllByRole('row')) {
      expect(row.style).toMatchObject({ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' });
    }
  });

  it('draws a header-only table as one row', () => {
    show(table({ rows: [] }));
    expect(screen.getAllByRole('row')).toHaveLength(1);
    expect(screen.getByRole('table').style.gridTemplateRows).toBe('repeat(1, minmax(0, 1fr))');
  });

  it('paints its own cells, so it reads on any slide background', () => {
    show(table());
    const header = screen.getAllByRole('columnheader')[0];
    const cell = screen.getAllByRole('cell')[0];
    expect(header.style.background).toBe(rgb(TABLE_STYLE.headerFill));
    expect(header.style.fontWeight).toBe('600');
    expect(cell.style.background).toBe(rgb(TABLE_STYLE.bodyFill));
    expect(screen.getByRole('table').style.color).toBe(rgb(TABLE_STYLE.ink));
    // The outside rule is an outline drawn inside the box, so it takes no space from the tracks.
    // Its width is one slide pixel, or a device pixel where the slide is scaled down (checked in a browser).
    expect(screen.getByRole("table").style.outline).toBe(`max(1px, var(--sc-device-px, 1px)) solid ${TABLE_STYLE.rule}`);
    expect(screen.getByRole('table').style.outlineOffset).toBe('calc(-1 * max(1px, var(--sc-device-px, 1px)))');
    expect(screen.getByRole('table').style.border).toBe('');
  });

  it('rules between cells, even when every cell is empty', () => {
    show(table({ columns: ['', ''], rows: [['', '']] }));
    const [first, last] = screen.getAllByRole('columnheader');
    expect(first.style.borderRight).toBe(`max(1px, var(--sc-device-px, 1px)) solid ${TABLE_STYLE.rule}`);
    expect(last.style.borderRight).toBe('');
    expect(first.style.borderBottom).toBe(`max(1px, var(--sc-device-px, 1px)) solid ${TABLE_STYLE.rule}`);
    expect(screen.getAllByRole('cell')[0].style.borderBottom).toBe('');
  });

  it('sizes the text from the row height', () => {
    show(table({ h: 150 }));
    expect(screen.getByRole('table').style.fontSize).toBe('21px');
  });

  it('cuts long text off with an ellipsis on one line and keeps the whole string', () => {
    const long = 'Supercalifragilisticexpialidocious'.repeat(8);
    show(table({ columns: [long, 'b', 'c', 'd'] }));
    const header = screen.getAllByRole('columnheader')[0];
    expect(header.style.overflow).toBe('hidden');
    const { overflow, whiteSpace, textOverflow } = header.firstElementChild.style;
    expect({ overflow, whiteSpace, textOverflow }).toEqual({ overflow: 'hidden', whiteSpace: 'pre', textOverflow: 'ellipsis' });
    expect(header.textContent).toBe(long);
  });

  it('ignores a rotation, opacity or shadow that a stored table should not carry', () => {
    show(table({ rot: 30, opacity: 20, flipH: true, shadow: { color: '#000000', blur: 8, x: 0, y: 4 } }));
    const { transform, opacity, filter } = screen.getByRole('table').style;
    expect({ transform, opacity, filter }).toEqual({ transform: '', opacity: '', filter: '' });
  });

  it.each([
    ['a ragged row', { rows: [['only']] }],
    ['no header', { columns: undefined }],
    ['a count stored as rows', { rows: 3 }],
  ])('shows a placeholder in its box for a stored table with %s', (_, broken) => {
    show(table(broken));
    expect(screen.queryByRole('table')).toBeNull();
    const placeholder = screen.getByText(TABLE_PLACEHOLDER.label);
    expect(placeholder.style).toMatchObject({ left: '320px', top: '448px', width: '1280px', height: '192px' });
  });
});

describe('a table element drawn from stored data', () => {
  it('shows a line break as a space and keeps repeated spaces, as the canvas and the export do', () => {
    show(table({ columns: ['a\nb', 'c  d', 'C', 'D'] }));
    const [first, second] = screen.getAllByRole('columnheader');
    expect(first.textContent).toBe('a b');
    expect(second.textContent).toBe('c  d');
    expect(second.firstElementChild.style.whiteSpace).toBe('pre');
  });

  it.each([
    ['a negative width', { w: -96 }],
    ['no width', { w: undefined }],
    ['a height of zero', { h: 0 }],
  ])('shows the placeholder in a visible box for %s', (_, bad) => {
    show(table(bad));
    expect(screen.queryByRole('table')).toBeNull();
    const { width, height } = screen.getByText(TABLE_PLACEHOLDER.label).style;
    expect(parseFloat(width)).toBeGreaterThan(0);
    expect(parseFloat(height)).toBeGreaterThan(0);
  });
});
