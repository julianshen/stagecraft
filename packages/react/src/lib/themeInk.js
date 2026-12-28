import { INK } from '@stagecraft/core/lib/elements.js';

const known = new Map(); // CSS colour → hex
let context;

/** The app theme's ink where `element` is, as #rrggbb: what the HTML slide draws text with no colour of its own in. */
export function themeInk(element) {
  const css = getComputedStyle(element).getPropertyValue('--ink').trim() || INK;
  if (!known.has(css)) {
    context ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    context.fillStyle = INK; // stays, if the next is no colour
    context.fillStyle = css;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    known.set(css, `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
  }
  return known.get(css);
}
