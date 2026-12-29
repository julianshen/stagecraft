import { expect, it } from 'vitest';
import { keepNodes } from './keepNodes.js';

const scene = (...nodes) => ({ w: 1920, h: 1080, background: '#ffffff', nodes });

it('keeps the nodes that are as they were, and the scene when all of them are', () => {
  const was = scene({ id: 'a', x: 1, runs: [{ text: 'A' }] }, { id: 'b', x: 2 });
  expect(keepNodes(was, structuredClone(was))).toBe(was);
  const moved = keepNodes(was, scene({ id: 'a', x: 1, runs: [{ text: 'A' }] }, { id: 'b', x: 3 }));
  expect(moved.nodes[0]).toBe(was.nodes[0]);
  expect(moved.nodes[1]).toEqual({ id: 'b', x: 3 });
});

it('takes a scene that is another: with fewer nodes, other fields or another background, or the first', () => {
  const was = scene({ id: 'a' }, { id: 'b' });
  expect(keepNodes(was, scene({ id: 'a' })).nodes).toEqual([{ id: 'a' }]);
  expect(keepNodes(was, { ...structuredClone(was), background: '#000000' }).background).toBe('#000000');
  const first = scene({ id: 'a' });
  expect(keepNodes(null, first)).toBe(first);
});
