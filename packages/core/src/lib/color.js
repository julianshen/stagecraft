// Normalize a fill to a lowercase #rrggbb hex for <input type=color>, which
// requires exactly that form. Expands #rgb shorthand; falls back to indigo for
// a non-hex value. Shared by the inspector (PropsPanel) and the inline
// formatting toolbar so both render the same swatch for the same stored colour.
export function toHex(fill) {
  if (typeof fill !== 'string') return '#4f46e5';
  let h = fill.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(h)) h = '#' + h.slice(1).split('').map((c) => c + c).join('');
  return /^#[0-9a-f]{6}$/.test(h) ? h : '#4f46e5';
}

// Is `v` a #rgb or #rrggbb hex string? Used to gate a fill colour to a value
// that renders identically on the canvas (CSS) and in the export (`toHex`) — a
// CSS colour name renders on canvas but exports as the indigo fallback.
export const isHexColor = (v) => typeof v === 'string' && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(v);

// The channel-by-channel midpoint of two colours as #rrggbb. Used by the export
// to approximate a gradient fill with a single solid (pptxgenjs has no shape
// gradient), so the PPTX colour sits between the two CSS stops. toHex normalises
// each input (expands shorthand, indigo fallback) so the channels are never NaN.
export function mixHex(a, b) {
  const ca = hexToRgb(a), cb = hexToRgb(b);
  const avg = (k) => Math.round((ca[k] + cb[k]) / 2).toString(16).padStart(2, '0');
  return `#${avg('r')}${avg('g')}${avg('b')}`;
}

/** A colour's { r, g, b } channels (0–255), via toHex (so shorthand expands and junk falls back to indigo). */
export function hexToRgb(c) {
  const h = toHex(c);
  return { r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) };
}

/** A colour as pptx/DrawingML hex: upper-case RRGGBB without the '#'; toHex supplies the canonical hex + fallback, so a bad value can't break the export. */
export const pptxHex = (c) => toHex(c).slice(1).toUpperCase();

// OKLCH → OKLab → linear sRGB → gamma (D65): an oklch() colour as RRGGBB (no '#'), clipped to the sRGB gamut.
export function oklchToHex(str) {
  const parts = str.match(/oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/);
  if (!parts) throw new Error(`oklchToHex: not an oklch() string: ${str}`);
  const [L, C, H] = parts.slice(1).map(Number);
  const a = C * Math.cos((H * Math.PI) / 180), b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;
  const gam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
  const hx = (v) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0').toUpperCase();
  return hx(gam(r)) + hx(gam(g)) + hx(gam(bl));
}

/** A CSS colour of the slide graphics (oklch(), white or hex) as #rrggbb, for a surface that takes only hex. */
export const cssHex = (c) => (String(c).startsWith('oklch(') ? `#${oklchToHex(c).toLowerCase()}` : toHex(c === 'white' ? '#ffffff' : c));
