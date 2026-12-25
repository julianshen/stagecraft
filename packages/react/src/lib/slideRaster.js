// A slide drawn on canvas as a picture file, for an export that holds one per slide (PDF; docs/CANVAS-EDITOR.md, K4.3).
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import { buildScene, canvasDraws } from '@stagecraft/renderer/canvas/scene.js';
import { createPaintEnv, envMetrics, paintSlide } from '@stagecraft/renderer/canvas/paint.js';
import { decodeImage, ensureAssets } from '@stagecraft/renderer/canvas/assets.js';
import { readGeneralSettings } from './generalSettings.js';

let canvasWorks; // asked of the browser once it has said yes
const hasCanvas = () => (canvasWorks ||= !!document.createElement('canvas').getContext('2d'));

/** Whether `slide` is drawn on canvas: with the `canvasRenderer` setting on, in a browser and for a layout that can be. */
export const drawsOnCanvas = (slide, { canvasRenderer } = readGeneralSettings()) => canvasRenderer && canvasDraws(slide) && hasCanvas();

// Picture pixels per slide pixel. Twice the slide's size keeps small text sharp when a page is zoomed or printed, and
// stays within the 16 million pixels a phone allows one canvas.
const SCALE = 2;
// JPEG because a PDF holds one as it is. jsPDF unpacks a PNG: the 14-slide sample deck came to 87 MB that way at half
// this size, or took 12 s to pack again, against 3 MB in a second.
const QUALITY = 0.95;

// Asked for as another site's picture must be for its pixels to be read back. A site that doesn't allow that leaves the
// placeholder in the export, where drawing it anyway would fail the whole of it.
const loadImage = (src) => decodeImage(src, { crossOrigin: 'anonymous' });

/**
 * One export's rasterizer: call it with each slide in turn (`{ slide, deck, sectionName, num, total }`, as SlideCanvas)
 * for the bytes of its JPEG. It has a paint env of its own, so the pictures it decodes go when the export is done.
 */
export function slideRasterizer() {
  const env = createPaintEnv();
  const canvas = document.createElement('canvas');
  return async ({ slide, deck, ...place }) => {
    const { w, h } = slideDims(deck);
    const scene = () => buildScene(slide, { w, h }, { deck, ...place, metrics: envMetrics(env) });
    await ensureAssets(scene(), env, { loadImage });
    canvas.width = w * SCALE; // which clears it too
    canvas.height = h * SCALE;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    paintSlide(ctx, scene(), env); // built again: the fonts that came may set a layout differently
    const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', QUALITY); });
    if (!blob) throw new Error('The browser could not make a picture of the slide');
    return new Uint8Array(await blob.arrayBuffer());
  };
}
