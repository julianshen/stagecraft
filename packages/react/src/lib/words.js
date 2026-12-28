/** The line around an offset of a text, as [start, end]. */
export function lineAround(text, offset) {
  const next = text.indexOf('\n', offset);
  return [offset && text.lastIndexOf('\n', offset - 1) + 1, next < 0 ? text.length : next];
}

const segmenters = {};
// The parts of a text by the browser's rules (`granularity`: Intl.Segmenter's), or without them by a pattern, as [start, end].
const parts = (text, granularity, pattern) => {
  if (typeof Intl === 'undefined' || !Intl.Segmenter) return [...text.matchAll(pattern)].map((m) => [m.index, m.index + m[0].length]);
  segmenters[granularity] ??= new Intl.Segmenter(undefined, { granularity });
  return [...segmenters[granularity].segment(text)].map(({ segment, index }) => [index, index + segment.length]);
};
const characters = (text) => parts(text, 'grapheme', /\P{M}\p{M}*|\p{M}+/gsu);

/** The whole character before an offset of a text, accents and joined emoji included; '' at its start. */
export const characterBefore = (text, offset) => { const all = text.slice(0, offset); return all.slice(...(characters(all).at(-1) ?? [0, 0])); };
/** The whole character after an offset of a text; '' at its end. */
export const characterAfter = (text, offset) => { const all = text.slice(offset); return all.slice(...(characters(all)[0] ?? [0, 0])); };

/** The word (or the spaces, or the sign) at an offset of a text, as [start, end]; at the end of a line, the last one on it. */
export function wordAt(text, offset) {
  const [start, end] = lineAround(text, offset);
  if (start === end) return [offset, offset];
  const at = Math.min(offset - start, end - start - 1);
  const [from, to] = parts(text.slice(start, end), 'word', /[\p{L}\p{N}\p{M}_'’]+|\s+|./gu).find(([, until]) => at < until);
  return [start + from, start + to];
}

/** Finds text that runs from right to left. */
export const RIGHT_TO_LEFT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;
