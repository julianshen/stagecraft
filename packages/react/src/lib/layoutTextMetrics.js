import { textMetrics } from '@stagecraft/renderer/canvas/paint.js';

const FONTS = ['Inter', 'JetBrains Mono'].flatMap((family) => [400, 500, 600, 700].map((weight) => `${weight} 16px "${family}"`));

const FONT_WAIT = 3000; // ms: a stalled font server must not hold an export up

/**
 * Text metrics for the PPTX export (writePptx's `textMetrics`), measured as this browser draws the template layouts,
 * once their fonts are in (or a few seconds have passed). Undefined without a canvas; the export then uses its built-in widths.
 */
export async function layoutTextMetrics() {
  let timer;
  await Promise.race([
    Promise.allSettled(FONTS.map((spec) => document.fonts?.load(spec))),
    new Promise((resolve) => { timer = setTimeout(resolve, FONT_WAIT); }),
  ]);
  clearTimeout(timer);
  try {
    const metrics = textMetrics();
    metrics.font?.({ fontSize: 16 }); // a canvas that has no 2D context fails here, not in the export
    return metrics;
  } catch {
    return undefined;
  }
}
