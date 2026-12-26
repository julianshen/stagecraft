import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { flattenDeck } from '@stagecraft/core/lib/deckOrder.js';
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import { readGeneralSettings } from '@stagecraft/react/lib/generalSettings.js';
import { drawsOnCanvas } from '@stagecraft/react/lib/drawsOnCanvas.js';
import { slideRasterizer } from '@stagecraft/react/lib/slideRaster.js';
import { Slide } from '@stagecraft/react/components/slides/SlideRenderer.jsx';

// The longest side of a PDF page (14,400 pt) in jsPDF's px, which are 4/3 pt each; it cuts a longer page short.
const MAX_SIDE = 10800;

/**
 * Export a deck to a multi-page PDF, one page the size of the slide per slide,
 * entirely client-side (mirrors `exportToPPTX`'s contract, minus notes — a PDF
 * is a visual artifact).
 *
 * With the `canvasRenderer` setting on, a page is the slide as the canvas draws
 * it (`slideRasterizer`). Otherwise, and for a layout the canvas does not draw,
 * it is a screenshot of the slide's HTML (`htmlPng`).
 *
 * The heavy deps (`jspdf`, `modern-screenshot`) are **dynamically imported** so
 * they stay out of the eager bundle and only load when an export needs them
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
  const settings = readGeneralSettings();
  const canvasJpeg = slideRasterizer();
  let doc;

  for (let i = 0; i < slides.length; i++) {
    const slide = slides[i];
    const props = { slide, deck, sectionName: slide.sectionName, num: start + i + 1, total: all.length };
    const onCanvas = drawsOnCanvas(slide, settings);
    const { w, h } = slideDims(onCanvas ? deck : null); // a slide's HTML has one size, whatever the deck's
    const image = await (onCanvas ? canvasJpeg(props) : htmlPng(props, w, h));
    const orientation = w >= h ? 'landscape' : 'portrait'; // jsPDF swaps the sides of a page that is not as it says
    const fit = Math.min(1, MAX_SIDE / Math.max(w, h));
    const page = [w * fit, h * fit];
    if (doc) doc.addPage(page, orientation);
    else doc = new jsPDF({ orientation, unit: 'px', format: page });
    // Named: jsPDF would tell pictures apart by the first half of their bytes, which slides alike in their upper part
    // could share (not as Chromium writes a JPEG, but another browser may).
    doc.addImage(image, onCanvas ? 'JPEG' : 'PNG', 0, 0, ...page, `slide ${i + 1}`);
  }

  doc.save(`${safeFilename(deck?.title)}.pdf`);
}

// A slide's HTML as a PNG data URL: rendered off-screen at its true size — the
// RAW slide node, never the ScaledSlide (which applies transform: scale()) — and
// rasterized via `modern-screenshot` (SVG `<foreignObject>` → the browser's own
// paint engine), so gradients / clip-path shapes / drop-shadows / inline SVG
// reproduce natively — the reason this beats html2canvas for this content.
async function htmlPng(props, width, height) {
  const { domToPng } = await import('modern-screenshot');
  // Fonts must be loaded before capture or the raster falls back to system
  // fonts — the #1 fidelity gotcha of DOM rasterization.
  await document.fonts?.ready;
  // In-document, since fonts/layout/SVG only resolve for an attached node.
  const host = document.createElement('div');
  host.className = 'stagecraft-editor';
  host.style.cssText = `position:fixed;left:-99999px;top:0;width:${width}px;height:${height}px;`;
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    flushSync(() => { root.render(createElement(Slide, props)); });
    return await domToPng(host, { width, height });
  } finally {
    root.unmount();
    host.remove();
  }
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
