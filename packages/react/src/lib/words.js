/** The line around an offset of a text, as [start, end]. */
export function lineAround(text, offset) {
  const next = text.indexOf('\n', offset);
  return [offset && text.lastIndexOf('\n', offset - 1) + 1, next < 0 ? text.length : next];
}

let segmenter;
const segments = (line) => {
  if (typeof Intl === 'undefined' || !Intl.Segmenter) return [...line.matchAll(/[\p{L}\p{N}\p{M}_'’]+|\s+|./gu)].map((m) => [m.index, m.index + m[0].length]);
  segmenter ??= new Intl.Segmenter(undefined, { granularity: 'word' });
  return [...segmenter.segment(line)].map(({ segment, index }) => [index, index + segment.length]);
};

/** The word (or the spaces, or the sign) at an offset of a text, as [start, end]; at the end of a line, the last one on it. */
export function wordAt(text, offset) {
  const [start, end] = lineAround(text, offset);
  if (start === end) return [offset, offset];
  const at = Math.min(offset - start, end - start - 1);
  const [from, to] = segments(text.slice(start, end)).find(([, until]) => at < until);
  return [start + from, start + to];
}
