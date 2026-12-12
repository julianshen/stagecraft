import { describe, it, expect } from 'vitest';
import { nextCardId, sectionSlides } from './cardNav.js';

// Two sections laid out four to a row, each section starting its own row:
//   s1: a b c d
//       e f
//   s2: g h
//   s3: (empty)
//   s4: i j k l
//       m
const groups = [['a', 'b', 'c', 'd', 'e', 'f'], ['g', 'h'], [], ['i', 'j', 'k', 'l', 'm']];
const next = (id, key) => nextCardId(groups, id, key, 4);

describe('nextCardId', () => {
  it('moves left and right through the reading order, across sections', () => {
    expect(next('a', 'ArrowRight')).toBe('b');
    expect(next('d', 'ArrowRight')).toBe('e');
    expect(next('f', 'ArrowRight')).toBe('g');
    expect(next('h', 'ArrowRight')).toBe('i');
    expect(next('g', 'ArrowLeft')).toBe('f');
    expect(next('i', 'ArrowLeft')).toBe('h');
  });

  it('stops at the first and last card', () => {
    expect(next('a', 'ArrowLeft')).toBeUndefined();
    expect(next('m', 'ArrowRight')).toBeUndefined();
    expect(next('a', 'ArrowUp')).toBeUndefined();
    expect(next('m', 'ArrowDown')).toBeUndefined();
    expect(next('l', 'ArrowDown')).toBe('m');
  });

  it('moves up and down a column within a section', () => {
    expect(next('a', 'ArrowDown')).toBe('e');
    expect(next('b', 'ArrowDown')).toBe('f');
    expect(next('f', 'ArrowUp')).toBe('b');
    expect(next('m', 'ArrowUp')).toBe('i');
  });

  it('drops to the last card of a short next row in the same section', () => {
    expect(next('c', 'ArrowDown')).toBe('f');
    expect(next('d', 'ArrowDown')).toBe('f');
  });

  it('crosses into the next non-empty section, keeping the column where it can', () => {
    expect(next('e', 'ArrowDown')).toBe('g');
    expect(next('f', 'ArrowDown')).toBe('h');
    expect(next('h', 'ArrowDown')).toBe('j');
    expect(next('g', 'ArrowDown')).toBe('i');
  });

  it('falls back to the last card of a next section too short for the column', () => {
    expect(nextCardId([['a', 'b', 'c', 'd'], ['e', 'f']], 'd', 'ArrowDown', 4)).toBe('f');
  });

  it('crosses up into the last row of the previous non-empty section', () => {
    expect(next('g', 'ArrowUp')).toBe('e');
    expect(next('h', 'ArrowUp')).toBe('f');
    expect(next('k', 'ArrowUp')).toBe('h');
    expect(next('i', 'ArrowUp')).toBe('g');
    expect(next('e', 'ArrowUp')).toBe('a');
  });

  it('jumps to the first and last card on Home and End', () => {
    expect(next('h', 'Home')).toBe('a');
    expect(next('c', 'End')).toBe('m');
  });

  it('ignores other keys and unknown cards', () => {
    expect(next('a', 'Enter')).toBeUndefined();
    expect(next('zz', 'ArrowRight')).toBeUndefined();
  });

  it('treats a single column as a plain list', () => {
    const list = [['a', 'b'], ['c']];
    expect(nextCardId(list, 'b', 'ArrowDown', 1)).toBe('c');
    expect(nextCardId(list, 'c', 'ArrowUp', 1)).toBe('b');
    expect(nextCardId(list, 'a', 'ArrowDown', 1)).toBe('b');
  });
});

describe('sectionSlides', () => {
  it('lists each section’s slides in order, skipping ids the flattened deck lacks', () => {
    const a = { id: 'a' }, b = { id: 'b' };
    const deck = { sections: [{ slides: ['b', 'gone', 'a'] }, { slides: [] }] };
    expect(sectionSlides(deck, [a, b])).toEqual([[b, a], []]);
  });
});
