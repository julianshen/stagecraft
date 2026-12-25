// What writePptx wrote, read back from its XML.
import JSZip from 'jszip';
import { writePptx } from '../../packages/pptx/src/lib/pptxExport.js';

export const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
export const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
export const EMU_PER_PX = 4762.5; // 914,400 EMU per inch at 192 slide px per inch

export const all = (node, ns, tag) => [...node.getElementsByTagNameNS(ns, tag)];

/** The deck's exported slides, in order, as XML documents. */
export async function exportedSlides(deck, options) {
  const zip = await JSZip.loadAsync(await writePptx(deck, options));
  const count = Object.keys(zip.files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)).length;
  return Promise.all(Array.from({ length: count }, async (_, i) => (
    new DOMParser().parseFromString(await zip.file(`ppt/slides/slide${i + 1}.xml`).async('string'), 'application/xml'))));
}
