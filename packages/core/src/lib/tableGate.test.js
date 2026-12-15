// A table element through the patch gate, the Co-pilot overlay merge and the AI patch pipeline.
import { describe, expect, it } from 'vitest';
import { isValidElement, requiresFill, sanitizeSlidePatch } from './deckUtils.js';
import { createElement, mergeOverlay } from './elements.js';
import { applyPreparedPatch, prepareAIPatch } from './slideEdit.js';

const table = (id = 't1') => ({ ...createElement('table', { id, rowCount: 2, columnCount: 2 }), columns: ['A', 'B'], rows: [['1', '2']] });
const text = (id) => ({ id, type: 'text', x: 0, y: 0, w: 100, h: 40, content: id, color: '#111111' });
const image = (id) => ({ id, type: 'image', x: 0, y: 0, w: 64, h: 64, src: 'data:image/png;base64,AAA' });
const rect = { id: 'r', type: 'rect', x: 0, y: 0, w: 50, h: 50, fill: '#aabbcc' };

describe('the gate and a table element', () => {
  it('accepts a table, alone and beside other elements', () => {
    expect(isValidElement(table())).toBe(true);
    expect(isValidElement({ ...table(), groupId: 'g1' })).toBe(true);
    const patch = { elements: [text('a'), table(), rect] };
    expect(sanitizeSlidePatch(patch, 'blank')).toEqual(patch);
  });

  it('does not ask a table for a fill', () => {
    expect(requiresFill('table')).toBe(false);
  });

  it.each([
    ['no rows', ({ rows, ...rest }) => rest],
    ['no columns', ({ columns, ...rest }) => rest],
    ['a ragged row', (t) => ({ ...t, rows: [['1']] })],
    ['a number in a cell', (t) => ({ ...t, rows: [['1', 2]] })],
    ['zero width', (t) => ({ ...t, w: 0 })],
    ['negative height', (t) => ({ ...t, h: -10 })],
    ['a fill', (t) => ({ ...t, fill: '#aabbcc' })],
    ['a rotation', (t) => ({ ...t, rot: 30 })],
    ['a flip', (t) => ({ ...t, flipH: true })],
    ['an opacity', (t) => ({ ...t, opacity: 50 })],
    ['a shadow', (t) => ({ ...t, shadow: { color: '#000000', blur: 4, x: 0, y: 2 } })],
    ['a stroke', (t) => ({ ...t, stroke: '#000000', strokeWidth: 2 })],
    ['text content', (t) => ({ ...t, content: 'x' })],
    ['an unknown key', (t) => ({ ...t, header: true })],
  ])('rejects a table with %s', (_, change) => {
    expect(isValidElement(change(table()))).toBe(false);
  });

  it('rejects table data on any other element', () => {
    expect(isValidElement({ ...rect, columns: ['A'], rows: [] })).toBe(false);
    expect(isValidElement({ ...text('a'), rows: [['1']] })).toBe(false);
  });

  it('drops the whole elements field for one bad table, keeping the rest of the patch', () => {
    const bad = { ...table(), rows: [['only one']] };
    expect(sanitizeSlidePatch({ title: 'Kept', elements: [text('a'), bad] }, 'text')).toEqual({ title: 'Kept' });
  });
});

describe('the Co-pilot overlay and a table', () => {
  it('keeps a table at its place in the stack while the rest of the overlay is replaced', () => {
    expect(mergeOverlay([text('old'), table(), text('old2')], [text('new')])).toEqual([text('new'), table()]);
    expect(mergeOverlay([table(), text('old')], [text('new')])).toEqual([table(), text('new')]);
  });

  it('keeps a table and an image together, frontmost when they were frontmost', () => {
    expect(mergeOverlay([text('old'), table(), image('i1')], [text('a'), text('b')]))
      .toEqual([text('a'), text('b'), table(), image('i1')]);
  });

  it('paints a new overlay over a slide that held only tables and images', () => {
    expect(mergeOverlay([table(), image('i1')], [text('t')])).toEqual([table(), image('i1'), text('t')]);
  });

  it('never takes a table from the model', () => {
    expect(mergeOverlay([text('old')], [table('fromModel'), text('new')])).toEqual([text('new')]);
  });

  it('keeps tables when the overlay is cleared', () => {
    expect(mergeOverlay([text('old'), table()], [])).toEqual([table()]);
  });
});

describe('an AI patch on a slide with a table', () => {
  const ids = () => { let n = 0; return () => `gen-${n += 1}`; };
  const deck = () => ({ slides: [{ id: 's1', layout: 'blank', title: 'Old', elements: [text('keep'), table()] }] });
  const elementsAfter = (raw) => {
    const { patch } = prepareAIPatch(raw, 'blank', ids());
    return applyPreparedPatch(deck(), 's1', patch).slides[0];
  };

  it('leaves the overlay alone when the reply holds only tables and images', () => {
    const { columns, rows, x, y, w, h } = table();
    const reply = { elements: [{ type: 'table', x, y, w, h, columns, rows }] };
    expect(prepareAIPatch(reply, 'blank', ids()).applied).toEqual([]);
    expect(elementsAfter(reply).elements).toEqual([text('keep'), table()]);
    const mixed = { elements: [{ type: 'table', x, y, w, h, columns, rows }, { type: 'image', x, y, w, h, src: 'data:image/png;base64,AAA' }] };
    expect(prepareAIPatch(mixed, 'blank', ids()).applied).toEqual([]);
  });

  it('keeps the table through a title edit and through an overlay rewrite', () => {
    expect(elementsAfter({ title: 'New' })).toMatchObject({ title: 'New', elements: [text('keep'), table()] });
    const rewritten = elementsAfter({ elements: [{ type: 'text', x: 0, y: 0, w: 100, h: 40, content: 'new', color: '#111111' }] });
    expect(rewritten.elements.map((el) => el.id)).toEqual(['gen-1', 't1']);
    expect(rewritten.elements[1]).toEqual(table());
  });

  it('still clears the replaceable overlay for an explicit empty array', () => {
    expect(elementsAfter({ elements: [] }).elements).toEqual([table()]);
  });
});
