// A table element in the canvas core: its scene node and what the painter draws for it.
import { describe, expect, it, vi } from 'vitest';
import { elementNode } from './scene.js';
import { createPaintEnv, fitText, paintNode } from './paint.js';
import { TABLE_PLACEHOLDER, TABLE_STYLE } from '@stagecraft/core/lib/tableData.js';
import { FONT_SANS } from '@stagecraft/core/lib/elements.js';
import { sceneAssets } from './assets.js';

const table = (over = {}) => ({
  id: 't', type: 'table', x: 100, y: 50, w: 400, h: 120,
  columns: ['A', 'B'], rows: [['1', '2'], ['3', '4']], ...over,
});
// Every character is 10 px wide.
const context = () => {
  const calls = [], fonts = [];
  const record = (name) => vi.fn(function recorded(...args) { calls.push([name, this.fillStyle, ...args]); fonts.push(this.font); });
  return {
    calls, fonts, fillStyle: '', font: '', textAlign: '', textBaseline: '', globalAlpha: 1,
    save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(), scale: vi.fn(),
    fillRect: record('fillRect'), fillText: record('fillText'),
    measureText: vi.fn((text) => ({ width: text.length * 10 })),
  };
};

describe('a table scene node', () => {
  it('carries its lines of text and the size of its tracks and text', () => {
    expect(elementNode(table())).toEqual({
      id: 't', x: 100, y: 50, w: 400, h: 120, rot: 0, sx: 1, sy: 1, opacity: 1, shadow: null,
      kind: 'table', lines: [['A', 'B'], ['1', '2'], ['3', '4']],
      rowH: 40, colW: 200, fontSize: 16.8, padX: 10,
    });
  });

  it('has the cells that are formatted as text, in the table\'s own px', () => {
    const node = elementNode(table({ fmt: { 'columns.1': { italic: true }, 'rows.1.0': { runs: [{ text: '3', color: '#ff0000' }] }, 'rows.0.0': { runs: [{ text: 'old', bold: true }] } } }));
    expect(node.lines[2]).toEqual(['3', '4']);
    expect(node.texts.map(({ row, column, node: { x, y, w, h, wrap } }) => [row, column, x, y, w, h, wrap])).toEqual([
      [0, 1, 210, 0, 180, 40, false], [2, 0, 10, 80, 180, 40, false],
    ]);
    expect(node.texts[0].node).toMatchObject({ kind: 'text', italic: true, bold: true });
    expect(node.texts[1].node.paragraphs[0].runs[0]).toMatchObject({ text: '3', color: '#ff0000' });
  });

  it('never turns, flips, fades or casts a shadow', () => {
    const node = elementNode(table({ rot: 30, flipH: true, flipV: true, opacity: 20, shadow: { color: '#000000', blur: 8, x: 0, y: 4 } }));
    expect(node).toMatchObject({ rot: 0, sx: 1, sy: 1, opacity: 1, shadow: null });
  });

  it('has no lines when its stored data is malformed', () => {
    expect(elementNode(table({ rows: [['only']] }))).toMatchObject({ kind: 'table', lines: null, w: 400, h: 120 });
    expect(elementNode(table({ columns: undefined }))).toMatchObject({ kind: 'table', lines: null });
  });
});

describe('fitText', () => {
  const measure = (text) => text.length * 10;
  it('keeps text that fits', () => {
    expect(fitText('abcde', 50, measure)).toBe('abcde');
  });
  it('cuts text that does not and ends it with an ellipsis that fits too', () => {
    expect(fitText('abcdefghij', 50, measure)).toBe('abcd…');
  });
  it('draws nothing when not even the ellipsis fits', () => {
    expect(fitText('abcdef', 5, measure)).toBe('');
  });
  it('cuts between whole characters', () => {
    expect(fitText('😀😀😀😀', 30, measure)).toBe('😀…');
  });
});

describe('painting a table', () => {
  const paint = (el) => { const ctx = context(); paintNode(ctx, elementNode(el), createPaintEnv()); return ctx; };
  const rects = (ctx, fill) => ctx.calls.filter(([name, style]) => name === 'fillRect' && style === fill).map((call) => call.slice(2));

  it('fills the header row and the body in their own colours', () => {
    const ctx = paint(table());
    expect(rects(ctx, TABLE_STYLE.headerFill)).toEqual([[0, 0, 400, 40]]);
    expect(rects(ctx, TABLE_STYLE.bodyFill)).toEqual([[0, 40, 400, 80]]);
  });

  it('rules the outside and between every row and column', () => {
    expect(rects(paint(table()), TABLE_STYLE.rule)).toEqual([
      [0, 0, 400, 1], [0, 119, 400, 1], [0, 0, 1, 120], [399, 0, 1, 120],
      [0, 39.5, 400, 1], [0, 79.5, 400, 1],
      [199.5, 0, 1, 120],
    ]);
  });

  it('writes each cell from its padded left edge at the middle of its row, the header heavier', () => {
    const ctx = paint(table());
    const texts = ctx.calls.filter(([name]) => name === 'fillText').map((call) => call.slice(2));
    expect(texts).toEqual([
      ['A', 10, 25], ['B', 210, 25], ['1', 10, 65], ['2', 210, 65], ['3', 10, 105], ['4', 210, 105],
    ]); // the font reaches 13 px over the baseline and 3 under, and is centred in the 40 px row
    expect(ctx.textBaseline).toBe('alphabetic');
    expect(ctx.textAlign).toBe('left');
    const written = ctx.calls.map(([name], i) => (name === 'fillText' ? ctx.fonts[i] : null)).filter(Boolean);
    expect(written.slice(0, 2)).toEqual(Array(2).fill(`${TABLE_STYLE.headerWeight} 16.8px ${FONT_SANS}`));
    expect(written.slice(2)).toEqual(Array(4).fill(`${TABLE_STYLE.bodyWeight} 16.8px ${FONT_SANS}`));
  });

  it('cuts a cell\'s text to the width inside its padding', () => {
    const ctx = paint(table({ columns: ['x'.repeat(40), 'B'] })); // 200 wide, 10 padding each side: 18 characters
    const [first] = ctx.calls.filter(([name]) => name === 'fillText');
    expect(first[2]).toBe(`${'x'.repeat(17)}…`);
  });

  it('measures a table once, and again when a font arrives', () => {
    const ctx = context(), env = createPaintEnv(), node = elementNode(table({ columns: ['x'.repeat(40), 'B'] }));
    paintNode(ctx, node, env);
    const once = ctx.measureText.mock.calls.length;
    expect(once).toBeGreaterThan(0);
    paintNode(ctx, node, env);
    expect(ctx.measureText.mock.calls.length).toBe(once);
    env.fontEpoch += 1;
    paintNode(ctx, node, env);
    expect(ctx.measureText.mock.calls.length).toBe(2 * once);
    expect(ctx.calls.filter(([name]) => name === 'fillText')).toHaveLength(18);
  });

  it('skips empty cells', () => {
    const ctx = paint(table({ columns: ['', ''], rows: [] }));
    expect(ctx.fillText).not.toHaveBeenCalled();
  });

  it('draws the placeholder for malformed data', () => {
    const ctx = paint(table({ rows: 3 }));
    expect(rects(ctx, TABLE_PLACEHOLDER.fill)).toEqual([[0, 0, 400, 120]]);
    expect(ctx.calls.filter(([name]) => name === 'fillText').map((call) => call.slice(2))).toEqual([[TABLE_PLACEHOLDER.label, 200, 60]]);
  });
});

describe('what a table needs loaded', () => {
  it('asks for the header and the body faces, so its text is measured in the font it is drawn in', () => {
    const { fonts } = sceneAssets({ nodes: [elementNode(table())] });
    expect(fonts).toEqual([`${TABLE_STYLE.headerWeight} 16px ${FONT_SANS}`, `${TABLE_STYLE.bodyWeight} 16px ${FONT_SANS}`]);
  });

  it('asks for the faces of its formatted cells', () => {
    const { fonts, text } = sceneAssets({ nodes: [elementNode(table({ fmt: { 'rows.0.0': { runs: [{ text: '一', italic: true }] } }, rows: [['一', '2']] }))] });
    const italic = fonts.find((font) => font.startsWith('italic'));
    expect(italic).toBeDefined();
    expect([...text.get(italic)]).toEqual(['一']);
  });

  it('asks for nothing for a table with no lines', () => {
    expect(sceneAssets({ nodes: [elementNode(table({ rows: 3 }))] }).fonts).toEqual([]);
  });
});

describe('a line break in a cell', () => {
  it('is a space in the scene, as the one-line cell shows it', () => {
    expect(elementNode(table({ columns: ['a\nb', 'B'] })).lines[0]).toEqual(['a b', 'B']);
  });
});

describe('a stored table with a bad box', () => {
  it.each([
    ['a negative width', { w: -96 }],
    ['no width', { w: undefined }],
    ['a height that is not a number', { h: 'tall' }],
  ])('is a placeholder node in a visible box for %s, not a dropped node or a table', (_, bad) => {
    const node = elementNode(table(bad));
    expect(node).toMatchObject({ kind: 'table', lines: null });
    expect(node.w).toBeGreaterThan(0);
    expect(node.h).toBeGreaterThan(0);
  });
});
