// Pixel helpers for the canvas tests (the `chromium` project).

/** The RGBA at slide point (x, y) on a canvas painted at `k` device px per slide px. */
export const pixelAt = (ctx, k, x, y) => [...ctx.getImageData(Math.floor(x * k), Math.floor(y * k), 1, 1).data];

/** Whether an RGBA's colour is within `tol` of an RGB on every channel. */
export const near = (actual, expected, tol = 12) => actual.slice(0, 3).every((c, i) => Math.abs(c - expected[i]) <= tol);

let probe;
/** A CSS colour (oklch included) as [r, g, b, alpha 0–1], read back through a canvas pixel (alpha in 255ths). */
export function cssRgba(css) {
  probe ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = '#000'; // so a colour the canvas rejects reads as black, not as the last one
  probe.fillStyle = css;
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
  return [r, g, b, a / 255];
}

/** A 1×1 PNG of one colour as a data URL, made by the browser itself. */
export function solidPng(color) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  return canvas.toDataURL('image/png');
}
