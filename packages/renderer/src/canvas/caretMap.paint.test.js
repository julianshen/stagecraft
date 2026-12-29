// Where the caret and a selection go in a text box, held to the words as they are painted.
import { describe, expect, it } from 'vitest';
import { elementNode } from './scene.js';
import { createPaintEnv, paintNode } from './paint.js';
import { caretMap } from './caretMap.js';

const env = createPaintEnv();
const box = (props) => ({ id: 't', type: 'text', x: 0, y: 0, w: 600, h: 400, fontSize: 40, fontFamily: 'Arial', color: '#000000', valign: 'top', content: '', ...props });
const mapOf = (props) => caretMap(elementNode(box(props)), env);
const rich = (...paragraphs) => ({ paragraphs, content: paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n') });
const p = (text, props = {}) => ({ runs: [{ text }], ...props });

// The columns of a painted box that have ink of a colour's channel in them.
function inkOf(props, red) {
  const ctx = new OffscreenCanvas(600, 400).getContext('2d');
  paintNode(ctx, elementNode(box(props)), env);
  const { data } = ctx.getImageData(0, 0, 600, 400);
  const xs = [], ys = [];
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 128 && (data[i] > 128) === red) { xs.push((i / 4) % 600); ys.push(Math.floor(i / 4 / 600)); }
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

describe('caretMap', () => {
  it('has a place beside an emoji whose parts are formatted apart', () => {
    const map = mapOf(rich({ runs: [{ text: 'a👨' }, { text: '\u200d👩', bold: true }, { text: '\u200d👧b', italic: true }] }));
    for (let x = 0; x < 200; x += 3) {
      const { at } = map.placeAt(x, 10);
      expect([0, 1, 9, 10]).toContain(at);
      expect([0, 1, 9, 10]).toContain(map.characterAt(x, 10));
    }
  });

  it('finds the character under a point, not the place nearest to it', () => {
    const map = mapOf({ content: 'hello world\nnext' });
    const right = map.caretAt(5).x - 1, y = 10;
    expect(map.placeAt(right, y).at).toBe(5);
    expect(map.characterAt(right, y)).toBe(4);
    expect(map.characterAt(map.caretAt(5).x + 1, y)).toBe(5);
    expect(map.characterAt(590, y)).toBe(10);
    expect(map.characterAt(-5, y)).toBe(0);
    expect(mapOf({ content: '' }).characterAt(5, 5)).toBe(0);
  });

  it('selects a formatted word where it is painted', () => {
    const el = { ...rich({ runs: [{ text: 'small ' }, { text: 'BIG', fontSize: 90, bold: true, color: '#FF0000' }, { text: ' end' }], align: 'center' }) };
    const ink = inkOf(el, true);
    const [rect, ...more] = mapOf(el).rectsOf(6, 9);
    expect(more).toEqual([]);
    expect(rect.x).toBeLessThanOrEqual(ink.left + 1);
    expect(rect.x + rect.width).toBeGreaterThanOrEqual(ink.right - 1);
    expect(rect.width).toBeLessThan(ink.right - ink.left + 25);
    expect(rect.y).toBeLessThanOrEqual(ink.top);
    expect(rect.y + rect.height).toBeGreaterThanOrEqual(ink.bottom);
  });

  it('has the caret as high as the type before it, in its colour', () => {
    const map = mapOf(rich({ runs: [{ text: 'a' }, { text: 'B', fontSize: 80, color: '#FF0000' }] }));
    const [small, big] = [map.caretAt(1), map.caretAt(2)];
    expect(big.height).toBeCloseTo(small.height * 2, -1);
    expect([small.fontSize, big.fontSize]).toEqual([40, 80]);
    expect(small.y + small.height).toBeLessThan(big.y + big.height);
    expect(big.color).toBe('rgba(255,0,0,1)');
    expect(big.x).toBeGreaterThan(small.x);
  });

  it('stands the caret at a superscript, raised with it', () => {
    const map = mapOf(rich({ runs: [{ text: 'x' }, { text: '2', baseline: 'super' }] }));
    const [x, two] = [map.caretAt(1), map.caretAt(2)];
    expect(two.height).toBeLessThan(x.height);
    expect(two.y + two.height).toBeLessThan(x.y + x.height - 5);
  });

  it('gives an empty box, an empty line and a line after a break inside a paragraph a caret of their own', () => {
    expect(mapOf({ align: 'center' }).caretAt(0)).toMatchObject({ x: 300, fontSize: 40 });
    const map = mapOf(rich(p('a'), p(''), p('b\n', { bullet: { kind: 'char' } })));
    const [a, empty, b, after] = [1, 2, 4, 5].map((at) => map.caretAt(at));
    expect(empty.y).toBeCloseTo(a.y + 48, 0);
    expect(b.y).toBeCloseTo(a.y + 96, 0);
    expect(after.y).toBeCloseTo(a.y + 144, 0);
    expect(after.x).toBeCloseTo(40, 0); // where its paragraph's lines start
  });

  it('finds the place nearest to a point, and the ends of the text beyond it', () => {
    const map = mapOf({ content: 'Hello\nworld' });
    for (const at of [0, 1, 3, 5, 6, 8, 11]) {
      const { x, y, height } = map.caretAt(at);
      expect(map.placeAt(x + 1, y + height / 2)).toEqual({ at, early: false });
    }
    expect(map.placeAt(-50, 20).at).toBe(0);
    expect(map.placeAt(590, 20).at).toBe(5);
    expect(map.placeAt(590, 390).at).toBe(11);
    expect(map.placeAt(0, -20).at).toBe(0);
  });

  it('never puts the caret inside an emoji', () => {
    const map = mapOf({ content: '👨‍👩‍👧x' });
    const end = map.caretAt(8).x;
    expect(map.placeAt(end * 0.4, 20).at).toBe(0);
    expect(map.placeAt(end * 0.6, 20).at).toBe(8);
  });

  describe('a paragraph wrapped onto a second line', () => {
    const text = 'aaaaaaaaaaaaaaaaaaaa bbbbbbbbbbbbbbbbbbbb';
    const map = mapOf({ content: text });

    it('has a place at the end of the first line and one at the start of the second at the same offset', () => {
      const [start, end] = [map.caretAt(21), map.caretAt(21, true)];
      expect(start.x).toBe(0);
      expect(start.y).toBeCloseTo(end.y + 48, 0);
      expect(map.placeAt(599, 20)).toEqual({ at: 21, early: true });
      expect(map.placeAt(-5, 70)).toEqual({ at: 21, early: false });
    });

    it('goes up and down by lines at the same x, and to the ends of the text past the first and last', () => {
      const { x } = map.caretAt(5);
      const down = map.placeBy(5, false, 1, x);
      expect(down.at).toBe(26);
      expect(map.placeBy(down.at, down.early, -1, x)).toEqual({ at: 5, early: false });
      expect(map.placeBy(5, false, -1, x).at).toBe(0);
      expect(map.placeBy(26, false, 1, x).at).toBe(text.length);
    });

    it('knows the ends of the line a place is on', () => {
      expect(map.lineAt(5)).toEqual({ start: 0, end: 21, wraps: true });
      expect(map.lineAt(21, true)).toEqual({ start: 0, end: 21, wraps: true });
      expect(map.lineAt(21)).toEqual({ start: 21, end: 41, wraps: false });
    });

    it('selects line by line', () => {
      const rects = map.rectsOf(15, 25);
      expect(rects.map((r) => Math.round(r.y / 48))).toEqual([0, 1]);
      expect(rects[1].x).toBe(0);
    });
  });

  it('shows a selected line break as a sliver after its line, on an empty line too', () => {
    const map = mapOf({ content: 'a\n\nb' });
    const rects = map.rectsOf(1, 3);
    expect(rects).toHaveLength(2);
    for (const r of rects) expect(r.width).toBeCloseTo(10, 0);
    expect(map.rectsOf(2, 2)).toEqual([]);
  });

  it('covers the words with the box they take, past its foot too', () => {
    const { top, bottom } = mapOf({ content: 'a\nb\nc', h: 48, valign: 'middle' }).extent;
    expect(top).toBeCloseTo(-48, 0);
    expect(bottom).toBeCloseTo(96, 0);
  });

  it('has no place past the words that are the field\'s own', () => {
    const node = elementNode(box({ content: 'Thanks.' })), map = caretMap(node, env, 6), all = caretMap(node, env);
    expect(map.placeAt(500, 10)).toEqual({ at: 6, early: false });
    expect(map.placeBy(2, false, 1, 0).at).toBe(6);
    expect(map.lineAt(2)).toMatchObject({ start: 0, end: 6 });
    expect(map.caretAt(6).x).toBeCloseTo(all.caretAt(6).x, 5);
    expect(map.extent).toEqual(all.extent); // it covers what is drawn
  });
});
