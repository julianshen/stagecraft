import { canvasDraws } from '@stagecraft/renderer/canvas/scene.js';

let canvasWorks; // asked of the browser once it has said yes
const hasCanvas = () => (canvasWorks ||= !!document.createElement('canvas').getContext('2d'));

/** Whether the canvas can draw a slide: a layout it knows, in a browser that has a canvas. */
export const canDrawOnCanvas = (slide) => canvasDraws(slide) && hasCanvas();

// Whether a slide has a picture of a kind that can move. (One that does not is drawn the same as HTML.)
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
const moves = (src) => MOVES.test(src.slice(0, 2048)) || isAnimatedPng(src);
const hasMovingPicture = (slide) => Array.isArray(slide?.elements)
  && slide.elements.some((el) => el?.type === 'image' && typeof el.src === 'string' && moves(el.src));

/**
 * Whether a read-only slide is drawn on canvas, not as HTML: with the `drawOnCanvas` setting on (the caller's
 * general settings), for a layout the canvas draws, in a browser that has one. In the slide show (`plays`) a slide with
 * a moving picture is HTML: the canvas shows a still.
 */
export const drawsOnCanvas = (slide, { drawOnCanvas, plays }) => drawOnCanvas && !(plays && hasMovingPicture(slide)) && canDrawOnCanvas(slide);
