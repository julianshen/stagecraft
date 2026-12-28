import { describe, it, expect } from 'vitest';
import { estimatedMetrics as m } from './estimatedMetrics.js';

const el = (over) => ({ x: 0, y: 0, w: 1000, h: 0, content: 'Hi', fontSize: 100, ...over });

describe('estimatedMetrics', () => {
  it('knows the template fonts\' lines: Inter\'s and JetBrains Mono\'s ascent, descent and normal line', () => {
    expect(m.font(el())).toEqual({ ascent: 97, descent: 24, normal: 121 });
    expect(m.font(el({ fontFamily: 'JetBrains Mono' }))).toEqual({ ascent: 102, descent: 30, normal: 132 });
  });

  it('measures a line by its glyphs, weight, spacing and font', () => {
    expect(m.lastLineWidth(el())).toBeCloseTo(98, 0); // H 74 + i 24
    expect(m.lastLineWidth(el({ bold: true }))).toBeCloseTo(102, 0);
    expect(m.lastLineWidth(el({ letterSpacing: 5 }))).toBeCloseTo(108, 0);
    expect(m.lastLineWidth(el({ fontFamily: 'JetBrains Mono', content: 'il' }))).toBeCloseTo(120, 0);
  });

  it('takes an ideograph as a full em and another unlisted character as an average one', () => {
    expect(m.lastLineWidth(el({ content: '中文' }))).toBeCloseTo(200, 0);
    expect(m.lastLineWidth(el({ content: 'é' }))).toBeCloseTo(60, 0);
  });

  it('measures a very long line in one pass, not once per character', () => {
    const start = performance.now();
    const long = el({ content: 'H'.repeat(40000), w: 1e9 });
    expect(m.lines(long)).toBe(1);
    expect(m.lastLineWidth(long)).toBeCloseTo(40000 * 74, 0);
    expect(m.lines(el({ content: 'H '.repeat(20000), w: 1e9 }))).toBe(1);
    expect(performance.now() - start).toBeLessThan(1000); // it takes a few ms; a pass per character takes many seconds
  });

  it('wraps at spaces, splits a word wider than its line, and starts a line at each line break', () => {
    expect(m.lines(el({ content: '' }))).toBe(0);
    expect(m.lines(el({ content: 'one\ntwo' }))).toBe(2);
    expect(m.lines(el({ content: 'Hi Hi Hi', w: 230 }))).toBe(2); // "Hi Hi" is 224
    expect(m.lastLineWidth(el({ content: 'Hi Hi Hi', w: 230 }))).toBeCloseTo(98, 0);
    expect(m.lines(el({ content: '中文中文中', w: 200 }))).toBe(3);
    // A box set to its line's width, rounded to a hundredth of a px as the compilers do, still holds the line.
    for (const content of ['02 / 12', 'all wired', 'Market']) {
      const own = el({ content, fontSize: 13, letterSpacing: 0.325, w: Infinity });
      expect(m.lines({ ...own, w: Math.floor(m.lastLineWidth(own) * 100) / 100 })).toBe(1);
    }
    expect(m.lines(el({ content: '中', w: 10 }))).toBe(1); // a glyph wider than the box still has its line
  });

  it('measures formatted text run by run, and tells the largest type on each line', () => {
    const rich = el({ type: 'text', w: 400, content: 'Hi Hi Hi', paragraphs: [{ runs: [{ text: 'Hi H' }, { text: 'i H', fontSize: 200 }, { text: 'i', bold: true }] }] });
    expect(m.lineSizes(rich)).toEqual([200, 200]); // "Hi Hi" is 98 + 28 + 74 + 48 = 248, and " H" of 200 passes 400
    expect(m.lastLineWidth(rich)).toBeCloseTo(148 + 27, 0);
    expect(m.lineSizes(el({ content: 'a\n\nb' }))).toEqual([100, 100, 100]);
  });
});
