import { canvasDraws } from '@stagecraft/renderer/canvas/scene.js';

let canvasWorks; // asked of the browser once it has said yes
const hasCanvas = () => (canvasWorks ||= !!document.createElement('canvas').getContext('2d'));

/** Whether the canvas can draw a slide: a layout it knows, in a browser that has a canvas. */
export const canDrawOnCanvas = (slide) => canvasDraws(slide) && hasCanvas();

/**
 * Whether a read-only slide is drawn on canvas, not as HTML: with the `canvasRenderer` setting on (the caller's
 * general settings), for a layout the canvas draws, in a browser that has one.
 */
export const drawsOnCanvas = (slide, { canvasRenderer }) => canvasRenderer && canDrawOnCanvas(slide);
