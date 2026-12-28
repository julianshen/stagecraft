import { afterEach, describe, expect, it, vi } from 'vitest';
import { RIGHT_TO_LEFT, characterAfter, characterBefore, lineAround, wordAt } from './words.js';

const cases = [
  ['inside a word', 'one two', 5, 'two'], ['at its start', 'one two', 4, 'two'], ['on a space', 'one two', 3, ' '],
  ['at the end of the text', 'one two', 7, 'two'], ['at the end of a line', 'one\ntwo', 3, 'one'], ['at the start of a line', 'one\ntwo', 4, 'two'],
  ['on an empty line', 'a\n\nb', 2, ''], ['on a sign', 'a, b', 1, ','], ['in no text', '', 0, ''],
];
const take = (wordOf, text, at) => text.slice(...wordOf(text, at));

describe('wordAt', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  it.each(cases)('%s', (_, text, at, word) => expect(take(wordAt, text, at)).toBe(word));
  it('does without the browser\'s own word rules', async () => {
    vi.stubGlobal('Intl', { ...Intl, Segmenter: undefined });
    vi.resetModules();
    const { wordAt: plain } = await import('./words.js');
    for (const [, text, at, word] of cases) expect(take(plain, text, at)).toBe(word);
  });
});

it('finds the line around an offset', () => {
  expect(lineAround('one\ntwo\n', 0)).toEqual([0, 3]);
  expect(lineAround('one\ntwo\n', 3)).toEqual([0, 3]);
  expect(lineAround('one\ntwo\n', 5)).toEqual([4, 7]);
  expect(lineAround('one\ntwo\n', 8)).toEqual([8, 8]);
});

it('finds the whole character beside an offset', () => {
  const accent = 'e\u0301', family = '👨\u200d👩\u200d👧';
  expect(characterBefore(`a${accent}`, 3)).toBe(accent);
  expect(characterAfter(`a${family}b`, 1)).toBe(family);
  expect(characterBefore('a\n', 2)).toBe('\n');
  expect([characterBefore('a', 0), characterAfter('a', 1)]).toEqual(['', '']);
});

it.each([
  ['One, 2 – é 日本', false], ['', false], ['a שלום', true], ['مرحبا', true], ['\u{1E900}', true], ['😀', false],
])('tells whether %j has text from right to left', (text, has) => {
  expect([RIGHT_TO_LEFT.test(text), RIGHT_TO_LEFT.test(text)]).toEqual([has, has]);
});
