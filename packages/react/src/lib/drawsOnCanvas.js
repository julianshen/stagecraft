import { canvasDraws } from '@stagecraft/renderer/canvas/scene.js';

let canvasWorks; // asked of the browser once it has said yes
const hasCanvas = () => (canvasWorks ||= !!document.createElement('canvas').getContext('2d'));

/** Whether the canvas can draw a slide: a layout it knows, in a browser that has a canvas. */
export const canDrawOnCanvas = (slide) => canvasDraws(slide) && hasCanvas();

// Whether a slide has a picture of a kind that can move. (A GIF or WebP that does not is drawn the same as HTML.)
const MOVES = /^data:image\/(gif|webp|apng)\b|^(?!data:)[^?#]*\.(gif|webp|apng)(?:[?#]|$)/i;
const hasMovingPicture = (slide) => Array.isArray(slide?.elements)
  && slide.elements.some((el) => el?.type === 'image' && typeof el.src === 'string' && MOVES.test(el.src.slice(0, 2048)));

/**
 * Whether a read-only slide is drawn on canvas, not as HTML: with the `drawOnCanvas` setting on (the caller's
 * general settings), for a layout the canvas draws, in a browser that has one. In the slide show (`plays`) a slide with
 * a moving picture is HTML: the canvas shows a still.
 */
export const drawsOnCanvas = (slide, { drawOnCanvas, plays }) => drawOnCanvas && !(plays && hasMovingPicture(slide)) && canDrawOnCanvas(slide);
