// Text metrics for the layout compilers (renderer canvas/layouts.js) without a canvas: every glyph is half an em
// wide, the font's ascent and descent are 0.8 and 0.2 em, and a line wraps when its words outgrow the box.
const size = (el) => el.fontSize;
const advance = (el, text) => text.length * size(el) * 0.5 + text.length * (el.letterSpacing ?? 0);

export const fakeMetrics = {
  font: (el) => ({ ascent: Math.round(size(el) * 0.8), descent: Math.round(size(el) * 0.2) }),
  width: (el) => advance(el, el.content),
  lines(el) {
    let lines = 1, line = '';
    for (const word of el.content.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && advance(el, next) > el.w) { lines++; line = word; } else line = next;
    }
    return lines;
  },
};
