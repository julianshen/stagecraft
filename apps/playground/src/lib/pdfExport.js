import { flattenDeck } from '@stagecraft/core/lib/deckOrder.js';
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import { slideRasterizer } from '@stagecraft/react/lib/slideRaster.js';

// The longest side of a PDF page (14,400 pt) in jsPDF's px, which are 4/3 pt each; it cuts a longer page short.
const MAX_SIDE = 10800;

/**
 * Export a deck to a multi-page PDF, one page the size of the slide per slide,
 * entirely client-side (mirrors `exportToPPTX`'s contract, minus notes — a PDF
 * is a visual artifact).
 *
 * `jspdf` is heavy, so it is **dynamically imported**: it
 * stays out of the eager bundle and only loads when an export needs it
 * (`pptxgenjs` is eagerly imported and is the >500KB chunk the build warns about
 * — we deliberately do not repeat that here).
 *
 * @param {object} deck
 * @param {{ range?: { from: number, to: number } | null }} [opts]
 *   `range` is inclusive and 1-indexed over the flattened slide order.
 * @returns {Promise<void>} resolves after the download is triggered; rejects if
 *   rendering/rasterization/assembly fails (never resolves on a silent failure).
 */
export async function exportToPDF(deck, { range = null } = {}) {
  const all = flattenDeck(deck);
  // Inclusive, 1-indexed. Clamp the lower bound to 0 as defence-in-depth on the
  // public boundary — a caller passing range.from < 1 must not become a negative
  // slice start (which would grab from the tail). The modal already clamps to ≥1.
  const start = range ? Math.max(0, range.from - 1) : 0;
  const slides = range ? all.slice(start, Math.max(0, range.to)) : all;
  if (!slides.length) return;

  const { jsPDF } = await import('jspdf');
  const jpegOf = slideRasterizer();
  const { w, h } = slideDims(deck);
  const orientation = w >= h ? 'landscape' : 'portrait'; // jsPDF swaps the sides of a page that is not as it says
  const fit = Math.min(1, MAX_SIDE / Math.max(w, h));
  const page = [w * fit, h * fit];
  let doc;

  for (let i = 0; i < slides.length; i++) {
    const slide = slides[i];
    const image = await jpegOf({ slide, deck, sectionName: slide.sectionName, num: start + i + 1, total: all.length });
    if (doc) doc.addPage(page, orientation);
    else doc = new jsPDF({ orientation, unit: 'px', format: page });
    // Named: jsPDF would tell pictures apart by the first half of their bytes, which slides alike in their upper part
    // could share (not as Chromium writes a JPEG, but another browser may).
    doc.addImage(image, 'JPEG', 0, 0, ...page, `slide ${i + 1}`);
  }

  doc.save(`${safeFilename(deck?.title)}.pdf`);
}

// Strip path separators and control characters from a deck title before it
// becomes a download filename. Browsers already strip path parts from the
// download name, but a title with slashes/newlines yields an ugly or malformed
// name — normalise to a clean base and fall back to 'deck' when empty.
function safeFilename(title) {
  const cleaned = String(title || '')
    .replace(/[/\\]+/g, '-')            // path separators -> dash
    .replace(/[\u0000-\u001f]+/g, ' ')  // control chars (newlines/tabs) -> space
    .replace(/\s+/g, ' ')                // collapse whitespace
    .trim();
  return cleaned || 'deck';
}
