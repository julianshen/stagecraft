import { describe, expect, it } from 'vitest';
import { shallowEqual } from './shallowEqual.js';

describe('shallowEqual', () => {
  it('compares own keys and their values by identity', () => {
    const list = [];
    expect(shallowEqual({ a: 1, list }, { list, a: 1 })).toBe(true);
    expect(shallowEqual({ a: 1 }, { a: 2 })).toBe(false);
    expect(shallowEqual({ list: [] }, { list })).toBe(false);
    expect(shallowEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(shallowEqual({ a: undefined }, { b: undefined })).toBe(false); // the same count, another key
  });
});
