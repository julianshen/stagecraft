// Text metrics for the layout compilers (lib/slideLayouts.js) with no canvas to measure on, as in Node: the glyph
// widths and line heights of the two fonts the layouts are set in, wrapped by the painter's rules (at spaces, and
// inside a word wider than its line). Kerning is left out, so a line may run a pixel or two wide.

// Inter's advances for the characters from space to '~', in hundredths of an em: regular, and bold (600 and up).
const REGULAR = [28, 29, 47, 63, 64, 98, 64, 30, 36, 36, 50, 66, 29, 46, 29, 36, 63, 41, 61, 62, 65, 61, 62, 57, 62, 62, 29, 30, 66, 66, 66, 51, 97, 69, 65, 73, 72, 60, 59, 75, 74, 27, 57, 67, 57, 90, 75, 76, 64, 76, 64, 64, 65, 74, 69, 99, 68, 68, 63, 36, 36, 36, 47, 46, 32, 56, 61, 57, 61, 58, 37, 61, 59, 24, 24, 55, 24, 88, 59, 60, 61, 61, 38, 53, 33, 59, 56, 82, 55, 56, 55, 43, 33, 43, 66];
const BOLD = [24, 34, 55, 65, 65, 102, 67, 34, 38, 38, 56, 68, 33, 47, 33, 39, 67, 43, 63, 65, 68, 64, 65, 58, 65, 65, 33, 34, 68, 68, 68, 56, 102, 75, 66, 74, 72, 61, 59, 75, 75, 28, 58, 72, 57, 93, 76, 77, 65, 78, 66, 65, 67, 73, 75, 104, 74, 73, 66, 38, 39, 38, 49, 48, 37, 58, 63, 59, 63, 60, 40, 63, 62, 27, 27, 58, 27, 91, 62, 61, 63, 63, 41, 56, 37, 62, 60, 85, 58, 60, 57, 47, 37, 47, 68];
const AVERAGE = 60; // …of any other character, and of every JetBrains Mono glyph
const WIDE = /[\p{Ideographic}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Extended_Pictographic}\u3000-\u303f\uff00-\uff60]/u;

const isMono = (el) => el.fontFamily === 'JetBrains Mono';

function advance(el, text) {
  const table = isMono(el) ? [] : el.bold ? BOLD : REGULAR;
  let em = 0, n = 0;
  for (const ch of text) {
    em += table[ch.codePointAt(0) - 32] ?? (WIDE.test(ch) ? 100 : AVERAGE);
    n += 1;
  }
  return (em / 100) * el.fontSize + n * (el.letterSpacing ?? 0);
}

function wrap(el) {
  if (!el.content) return [];
  const limit = el.w + 0.01; // a box set to its line's width is rounded to a hundredth
  const space = advance(el, ' ');
  return el.content.split('\n').flatMap((paragraph) => {
    const lines = [];
    let line = null, width = 0; // the open line, and its width as it grows
    for (const word of paragraph.split(' ')) {
      const joined = width + space + advance(el, word);
      if (line !== null && joined <= limit) { line += ` ${word}`; width = joined; continue; }
      if (line !== null) lines.push(line);
      line = ''; width = 0;
      for (const ch of word) {
        const w = advance(el, ch);
        if (line && width + w > limit) { lines.push(line); line = ''; width = 0; }
        line += ch; width += w;
      }
    }
    return [...lines, line];
  });
}

/** The compilers' `metrics` (see lib/slideLayouts.js), estimated. */
export const estimatedMetrics = Object.freeze({
  font(el) {
    const [ascent, descent] = (isMono(el) ? [1.02, 0.3] : [0.969, 0.241]).map((em) => Math.round(em * el.fontSize));
    return { ascent, descent, normal: Math.round((isMono(el) ? 1.32 : 1.21) * el.fontSize) };
  },
  lines: (el) => wrap(el).length,
  lastLineWidth: (el) => (el.content ? advance(el, wrap(el).at(-1)) : 0),
});
