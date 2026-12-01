import { describe, expect, it } from 'vitest';
import { geometryEligible, movableObjectIds } from './movability.js';

const authoredRect = (id, extra = {}) => ({
  id,
  type: 'shape',
  shape: 'rect',
  geometry: { x: 0, y: 0, width: 100, height: 100, rotation: 0 },
  extensions: { stagecraftAuthored: true },
  ...extra,
});

describe('canvas movability', () => {
  it('admits authored geometry of the movable types only', () => {
    expect(geometryEligible(authoredRect('a'))).toBe(true);
    expect(geometryEligible(authoredRect('a', { type: 'group' }))).toBe(false);
    expect(geometryEligible({ id: 'b', type: 'shape', extensions: { stagecraftAuthored: true } })).toBe(false);
    expect(geometryEligible({ id: 'c', type: 'shape', geometry: {}, extensions: {} })).toBe(false);
    expect(geometryEligible({ id: 'd', type: 'shape', geometry: {}, extensions: { editableGeometry: true } })).toBe(true);
  });

  it('collects nested children and honours the policy flag', () => {
    const slide = {
      objects: [
        authoredRect('a'),
        { id: 'group', type: 'group', children: [authoredRect('b'), { id: 'c', type: 'shape', extensions: {} }] },
      ],
    };
    expect([...movableObjectIds(slide, true)].sort()).toEqual(['a', 'b']);
    expect(movableObjectIds(slide, false).size).toBe(0);
    expect(movableObjectIds(null, true).size).toBe(0);
  });
});
