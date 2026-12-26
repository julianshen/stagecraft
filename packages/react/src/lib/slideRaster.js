// A slide drawn on canvas as a picture file, for an export that holds one per slide (PDF; docs/CANVAS-EDITOR.md, K4.3).
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import { buildScene } from '@stagecraft/renderer/canvas/scene.js';
import { createPaintEnv, envMetrics, paintSlide } from '@stagecraft/renderer/canvas/paint.js';
import { decodeImage, ensureAssets, sceneAssets } from '@stagecraft/renderer/canvas/assets.js';

// Picture pixels per slide pixel: small text stays sharp when a page is zoomed or printed. A tall deck gets fewer, to
// stay within what a phone allows one canvas.
const SCALE = 2;
const MAX_PIXELS = 4096 * 4096;
// JPEG because a PDF holds one as it is. jsPDF unpacks a PNG: the 14-slide sample deck came to 87 MB that way at half
// this size, or took 12 s to pack again, against 3 MB in a second.
const QUALITY = 0.95;

const IMAGE_WAIT = 30_000; // ms, as the HTML screenshots wait

// Asked for as another site's picture must be for its pixels to be read back. A site that doesn't allow that leaves the
// placeholder in the export, where drawing it anyway would fail the whole of it. So does one that stalls. The browser may
// hold the picture as the editor loaded it, without that permission, hence the second try past its cache.
const readable = (src) => decodeImage(src, { crossOrigin: 'anonymous' });
const loadReadable = (src, signal) => readable(src).catch(() => fetch(src, { cache: 'reload', signal }).then(() => readable(src)));
async function loadImage(src) {
  const giveUp = new AbortController();
  const timer = setTimeout(() => giveUp.abort(), IMAGE_WAIT);
  const late = new Promise((_, reject) => { giveUp.signal.onabort = () => reject(giveUp.signal.reason); });
  try {
    return await Promise.race([loadReadable(src, giveUp.signal), late]);
  } finally {
    clearTimeout(timer);
  }
}

// Lets go of the decoded pictures `sources` does not name. One that could not be had stays known, not to be waited for again.
function keepOnly(env, sources) {
  for (const [src, img] of env.images) if (img && !sources.includes(src)) env.images.delete(src);
}

/**
 * One export's rasterizer: call it with each slide in turn (`{ slide, deck, sectionName, num, total }`, as SlideCanvas)
 * for the bytes of its JPEG. It has a paint env of its own, and holds the pictures of one slide at a time.
 */
export function slideRasterizer() {
  const env = createPaintEnv({ imageLimit: Infinity }); // a limit could drop a picture the slide needs; keepOnly does it by slide
  const canvas = document.createElement('canvas');
  return async ({ slide, deck, ...place }) => {
    const { w, h } = slideDims(deck);
    const scene = () => buildScene(slide, { w, h }, { deck, ...place, metrics: envMetrics(env) });
    const first = scene();
    keepOnly(env, sceneAssets(first).images);
    await ensureAssets(first, env, { loadImage });
    const scale = Math.min(SCALE, Math.sqrt(MAX_PIXELS / (w * h)));
    canvas.width = Math.floor(w * scale);
    canvas.height = Math.floor(h * scale);
    const ctx = canvas.getContext('2d'); // not `alpha: false`: text on an opaque canvas may be smoothed in colours
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    paintSlide(ctx, scene(), env); // built again: the fonts that came may set a layout differently
    const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', QUALITY); });
    canvas.width = canvas.height = 0; // some 33 MB, on a phone that has little for canvases
    if (!blob) throw new Error('The browser could not make a picture of the slide');
    return new Uint8Array(await blob.arrayBuffer());
  };
}
