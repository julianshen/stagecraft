import { describe, expect, it } from 'vitest';
import { elementNode } from './scene.js';
import { pictureLayers } from './pictureLayers.js';

const at = (id, x, y, rest) => elementNode({ id, type: 'rect', x, y, w: 100, h: 100, ...rest });
const gif = (id, x, y, rest) => at(id, x, y, { type: 'image', src: 'a.gif', ...rest });
const text = (id, x, y, rest) => at(id, x, y, { type: 'text', content: 'Words', fontSize: 40, ...rest });
const layers = (...nodes) => pictureLayers({ w: 1920, h: 1080, background: '#fff', nodes }, (node) => node.kind === 'image')
  .map(({ scene, pictures }) => [scene.nodes.map((n) => n.id).join(''), pictures.map((n) => n.id).join('')]);

describe('pictureLayers', () => {
  it('puts a picture over what is behind it and under what is in front', () => {
    expect(layers(at('a', 0, 0), gif('G', 50, 0), at('b', 100, 0))).toEqual([['a', 'G'], ['b', '']]);
    expect(layers(at('a', 0, 0))).toEqual([['a', '']]);
    expect(layers(gif('G', 0, 0), gif('H', 50, 0), at('a', 0, 0), gif('I', 0, 0))).toEqual([['', 'GH'], ['a', 'I']]);
  });

  it('draws no more layers than the overlaps ask for', () => {
    expect(layers(gif('G', 0, 0), at('a', 300, 0), gif('H', 600, 0), at('b', 900, 0))).toEqual([['ab', 'GH']]);
  });

  it('keeps what is over something of an upper layer there too', () => {
    expect(layers(gif('G', 0, 0), at('a', 50, 0), at('b', 140, 0), gif('H', 230, 0), at('c', 600, 0))).toEqual([['c', 'G'], ['ab', 'H']]);
  });

  it('counts what is drawn outside a box: turned, outlined, shadowed, or more text than fits', () => {
    const apart = (node) => layers(gif('G', 0, 0), node).length;
    expect(apart(at('a', 110, 0))).toBe(1);
    expect(apart(at('a', 110, 0, { rot: 45 }))).toBe(2);
    expect(apart(at('a', 110, 0, { stroke: '#000000', strokeWidth: 30 }))).toBe(2);
    expect(apart(at('a', 110, 0, { type: 'path', points: [[0, 0], [1, 1]], strokeWidth: 30 }))).toBe(2);
    expect(apart(at('a', 130, 0, { shadow: { color: '#000000', blur: 10, x: -20, y: 0 } }))).toBe(2);
    expect(apart(text('a', 0, 600))).toBe(2);
    expect(apart(text('a', 200, 600))).toBe(1);
    expect(apart(text('a', 200, 600, { rot: 90 }))).toBe(2);
    expect(apart(text('a', 160, 600, { paragraphs: [{ runs: [{ text: 'Words', fontSize: 300 }] }] }))).toBe(2);
    expect(apart(text('a', 180, 600, { fontSize: 200 }))).toBe(2); // a letter wider than the box
    expect(apart(at('a', 150, 0, { type: 'path', points: [[-1, 0], [1, 1]], strokeWidth: 2 }))).toBe(2);
    const stroke = elementNode({ id: 'a', type: 'path', x: 400, y: 400, w: 100, h: 100, rot: 45, strokeWidth: 2, points: [[2, 1.8], [2, 2]] });
    expect(layers(gif('G', 450, 640, { w: 20, h: 20 }), stroke)).toHaveLength(2); // its points are out of its box, and turn with it
    const paragraph = (rest) => ({ paragraphs: [{ runs: [{ text: 'Words' }], ...rest }] });
    expect(apart(text('a', 130, 600, { ...paragraph(), fontSize: 40 }))).toBe(1);
    expect(apart(text('a', -130, 600, { ...paragraph({ indent: 95 }), fontSize: 40 }))).toBe(2);
    expect(apart(text('a', 130, 600, { content: 'Words   ', align: 'right' }))).toBe(2); // its spaces push the words out
    expect(apart(elementNode({ id: 'a', type: 'text', x: 200, y: 600, w: 100, h: 50, content: 'W', nowrap: true }))).toBe(2);
  });

  it('takes a stroke of any length', () => {
    const points = Array.from({ length: 150_000 }, (_, i) => [i / 150_000, 0.5]);
    expect(layers(gif('G', 0, 0), at('a', 300, 0, { type: 'path', points }))).toEqual([['a', 'G']]);
  });

  it('gives the slide its background once, at the back', () => {
    const scene = { w: 1920, h: 1080, background: '#abcdef', nodes: [gif('G', 0, 0), at('a', 0, 0)] };
    expect(pictureLayers(scene, (n) => n.kind === 'image').map((l) => l.scene.background)).toEqual(['#abcdef', null]);
  });
});
