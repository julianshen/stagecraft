// Text metrics for the layout compilers (renderer canvas/layouts.js) without a canvas: every glyph is half an em
// wide, the font's ascent and descent are 0.8 and 0.2 em, and a line wraps when its words outgrow the box.
const size = (el) => el.fontSize;
const advance = (el, text) => text.length * size(el) * 0.5 + text.length * (el.letterSpacing ?? 0);

// The lines a text element wraps to at its width, word by word, each paragraph ('\n') starting a line. Like the
// painter's metrics, it measures only an element it could draw: one with a box.
function wrap(el) {
  if (![el.x, el.y, el.w, el.h].every(Number.isFinite)) throw new Error(`no box to measure in: ${JSON.stringify(el)}`);
  return el.content.split('\n').flatMap((paragraph) => {
    const lines = [''];
    for (const word of paragraph.split(' ')) {
      const next = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
      if (lines.at(-1) && advance(el, next) > el.w) lines.push(word); else lines[lines.length - 1] = next;
    }
    return lines;
  });
}

export const fakeMetrics = {
  font: (el) => ({ ascent: Math.round(size(el) * 0.8), descent: Math.round(size(el) * 0.2) }),
  lines: (el) => wrap(el).length,
  lastLineWidth: (el) => advance(el, wrap(el).at(-1)),
};
