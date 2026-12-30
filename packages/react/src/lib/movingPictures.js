// Which pictures move: a canvas shows a still of them, so the slide show has the browser play them (ui/PlayingSlide.jsx).
const MOVES = /^data:image\/(gif|webp|apng|avif|svg)\b|^(?!data:)[^?#]*\.(gif|webp|apng|avif|svg)(?:[?#]|$)/i;
const PNG = 'data:image/png;base64,';
/** The 8 bytes at `at` of base64 `data`, as a string (shorter past its end, or where it is none). */
const bytes8 = (data, at) => {
  const quads = data.substr(Math.floor(at / 3) * 4, 16).match(/^(?:[A-Za-z0-9+/]{4})+/)?.[0] ?? '';
  return atob(quads).substr(at % 3, 8);
};
// An animated PNG calls itself image/png too: it has an acTL chunk before its picture data. Goes from chunk to chunk, each
// its length, its name, its data and a checksum, so that a big picture is not decoded for it.
function isAnimatedPng(src) {
  if (!src.startsWith(PNG)) return false;
  const data = src.slice(PNG.length);
  for (let at = 8, head; (head = bytes8(data, at)).length === 8;) {
    const name = head.slice(4);
    if (name === 'acTL' || name === 'IDAT') return name === 'acTL';
    at += 12 + [0, 1, 2, 3].reduce((size, i) => size * 256 + head.charCodeAt(i), 0);
  }
  return false;
}
/** Whether an image source is of a kind that can move, which a canvas shows a still of. */
const isMovingPicture = (src) => typeof src === 'string' && (MOVES.test(src.slice(0, 2048)) || isAnimatedPng(src));
/** Whether it may be one: what another site sends under a name that tells nothing, or as a PNG, can be animated. */
export const mayMove = (src) => typeof src === 'string' && (isMovingPicture(src) || !/^data:/i.test(src));
/** Whether a slide has a picture known to move. */
export const hasMovingPicture = (slide) => Array.isArray(slide?.elements)
  && slide.elements.some((el) => el?.type === 'image' && isMovingPicture(el.src));
