// Text metrics for the layout compilers (core lib/slideLayouts.js) without a canvas: every glyph is half an em
// wide, the font's ascent and descent are 0.8 and 0.2 em, and a line wraps when its words outgrow the box.
const size = (el) => el.fontSize;
const glyph = (el) => size(el) * 0.5 + (el.letterSpacing ?? 0);
const widthOf = (glyphs) => glyphs.reduce((sum, g) => sum + g.w, 0);

// The lines a text element wraps to at its width, word by word, each paragraph ('\n') starting a line, as lists of
// { ch, w, size }. Like the painter's metrics, it measures only an element it could draw: one with a box.
function wrap(el) {
  if (![el.x, el.y, el.w, el.h].every(Number.isFinite)) throw new Error(`no box to measure in: ${JSON.stringify(el)}`);
  const runs = el.paragraphs?.flatMap((p) => p.runs) ?? [{ text: el.content }];
  const words = [[[]]]; // by paragraph
  for (const run of runs) {
    const type = { ...el, ...run };
    for (const ch of run.text) {
      if (ch === '\n') words.push([[]]);
      else if (ch === ' ') words.at(-1).push(Object.assign([], { space: { ch, w: glyph(type), size: size(type) } }));
      else words.at(-1).at(-1).push({ ch, w: glyph(type), size: size(type) });
    }
  }
  return words.flatMap((paragraph) => {
    const lines = [[]];
    for (const word of paragraph) {
      const line = lines.at(-1), next = line.length ? [...line, word.space, ...word] : [...word];
      if (line.length && widthOf(next) > el.w) lines.push([...word]); else lines[lines.length - 1] = next;
    }
    return lines;
  });
}

export const fakeMetrics = {
  font: (el) => ({ ascent: Math.round(size(el) * 0.8), descent: Math.round(size(el) * 0.2) }),
  lines: (el) => wrap(el).length,
  lineSizes: (el) => wrap(el).map((line) => Math.max(...(line.length ? line : [el]).map((g) => g.size ?? el.fontSize))),
  lastLineWidth: (el) => widthOf(wrap(el).at(-1)),
};
