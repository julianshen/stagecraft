// Typing on the canvas (docs/CANVAS-EDITOR.md §7): where the caret and a selection go in a text node, read off the lines
// the painter draws. Everything is in the box's own slide px, from its top left corner, unturned.
//
// A place in the text is an offset in its plain words (core richText.js toPlain: a line break between paragraphs), as
// the field that takes the keys counts them. Where a line wraps, one offset is two places: the end of that line
// (`early`) and the start of the next.
import { paragraphLengths } from '@stagecraft/core/lib/richText.js';
import { textLines } from './paint.js';

const BREAK = 0.25; // how wide a selected line break shows, in ems

/**
 * The caret map of a text node, laid out with `env`'s fonts; null where the browser has no canvas to measure on. No place
 * is past `limit`: a template's field can have words of the layout's after its own (scene fields).
 */
export function caretMap(node, env, limit = Infinity) {
  const text = textLines(node, env);
  if (!text) return null;
  const { typeOf } = text;

  // Each line with the offsets it holds: `end` is its last place, before its break if it has one, and `wraps` says the
  // next line goes on from there.
  let base = 0;
  const starts = paragraphLengths(node.paragraphs).map((length) => { const start = base; base += length + 1; return start; });
  const lines = text.lines.map((line, i, all) => {
    const { segments, paragraphIndex } = line, last = segments.at(-1);
    const before = all[i - 1]?.paragraphIndex === paragraphIndex ? all[i - 1].segments.at(-1).sourceEnd : 0;
    const start = starts[paragraphIndex];
    const broken = last?.text === '\n';
    const end = start + (last ? last.sourceEnd - (broken ? 1 : 0) : before);
    return {
      ...line, base: start, start: Math.min(limit, start + before),
      end: Math.min(limit, end), drawnEnd: end,
      wraps: !broken && all[i + 1]?.paragraphIndex === paragraphIndex,
    };
  });
  const lineIndex = (at, early) => {
    const i = lines.findIndex((line) => at <= line.end);
    if (i < 0) return lines.length - 1;
    return lines[i].wraps && at === lines[i].end && !early ? i + 1 : i;
  };

  // Where an offset of the paragraph is in a segment; `width` measures a text in its type.
  const xOf = (seg, o, width) => {
    if (o <= seg.sourceStart) return seg.x;
    return seg.x + (o >= seg.sourceEnd ? seg.width : width(seg.text.slice(0, o - seg.sourceStart)));
  };
  const xIn = (line, at) => {
    const o = at - line.base, seg = line.segments.find((s) => o <= s.sourceEnd);
    return seg ? xOf(seg, o, (words) => typeOf(line, seg).width(words)) : line.x;
  };
  const lineAtY = (y) => lines.find((line) => y < line.y + line.height) ?? lines.at(-1);
  // The places in a line that an x is between, `before` it and `at` the nearer one: halved down to, as each on the way is measured.
  const around = (line, x) => {
    const seg = line.segments.find((s) => x <= s.x + s.width) ?? line.segments.at(-1);
    if (!seg) return { at: line.start, early: false, before: line.start };
    const placesOf = (segments) => [...new Set(segments.flatMap((s) => s.graphemeBoundaries))].filter((o) => line.base + o <= line.end);
    const { width } = typeOf(line, seg);
    let places = placesOf([seg]), xAt = (o) => xOf(seg, o, width);
    // A segment that is within a character has no place, or one, of its own: an emoji whose parts are formatted apart.
    if (places.length < 2) { places = placesOf(line.segments); xAt = (o) => xIn(line, line.base + o); }
    let low = 0, high = places.length - 1;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (xAt(places[middle]) <= x) low = middle; else high = middle;
    }
    const at = line.base + (xAt(places[high]) - x < x - xAt(places[low]) ? places[high] : places[low]);
    return { at, early: line.wraps && at === line.end, before: line.base + places[low] };
  };

  const nearest = (line, x) => { const { at, early } = around(line, x); return { at, early }; };

  return {
    /** The caret at a place: its `x`, `y` and `height`, and the `fontSize` and `color` of the text it follows. */
    caretAt(at, early = false) {
      const line = lines[lineIndex(at, early)];
      const o = at - line.base;
      const seg = line.segments.find((s) => o <= s.sourceEnd && (o > s.sourceStart || s === line.segments[0]));
      const { ascent, descent, raise, fontSize, color } = typeOf(line, seg);
      return { x: xIn(line, at), y: line.baseline - raise - ascent, height: ascent + descent, fontSize, color };
    },
    /** The place nearest to a point: in the line it is level with, or the first or last. */
    placeAt(x, y) {
      return nearest(lineAtY(y), x);
    },
    /** The offset of the character at a point, or of the one nearest to it in the line it is level with. */
    characterAt(x, y) {
      return around(lineAtY(y), x).before;
    },
    /** The place a line up (`by` -1) or down (1), at `x`; past the first or last line, the text's start or end. */
    placeBy(at, early, by, x) {
      const line = lines[lineIndex(at, early) + by];
      if (line) return nearest(line, x);
      return { at: by < 0 ? 0 : lines.at(-1).end, early: false };
    },
    /** The first and last place of the line a place is on, and whether the last is `early` (the line wraps there). */
    lineAt(at, early = false) {
      const { start, end, wraps } = lines[lineIndex(at, early)];
      return { start, end, wraps };
    },
    /** What a selection covers, a rectangle per line; a selected line break is a sliver after its line. */
    rectsOf(from, to) {
      if (from >= to) return [];
      return lines.flatMap((line) => {
        const breaks = !line.wraps && line !== lines.at(-1) && from <= line.end && to > line.end;
        if ((from >= line.end || to <= line.start) && !breaks) return [];
        const left = xIn(line, Math.max(from, line.start)), right = xIn(line, Math.min(to, line.end));
        const { fontSize } = typeOf(line, line.segments.at(-1));
        return [{ x: left, y: line.y, width: right - left + (breaks ? fontSize * BREAK : 0), height: line.height }];
      });
    },
    /** What the lines take up, which can be more than the box. */
    extent: {
      left: Math.min(...lines.map((line) => xIn(line, line.start))), right: Math.max(...lines.map((line) => xIn(line, line.drawnEnd))),
      top: lines[0].y, bottom: lines.at(-1).y + lines.at(-1).height,
    },
  };
}
