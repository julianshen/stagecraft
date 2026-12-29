import { CSS_NAMES } from './cssNames.js';

const FALLBACK = '#4f46e5';
const channel = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
const rgbHex = (channels) => `#${channels.map(channel).join('')}`;

function hslHex([h, s, l]) {
  const spread = s * Math.min(l, 1 - l);
  return rgbHex([0, 8, 4].map((n) => {
    const k = (((n + h / 30) % 12) + 12) % 12;
    return 255 * (l - spread * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  }));
}

const DEGREES = { deg: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 };

// `rgb()`, `hsl()` or `oklch()`, with commas or spaces: its name, and its numbers, a percentage as [part of 1], an angle in degrees.
function functional(css) {
  const [, name, args] = css.match(/^(rgb|hsl|oklch)a?\(([^()]*)\)$/) ?? [];
  const parts = args?.trim().split(/[\s,/]+/).map((part) => {
    if (part === 'none') return 0;
    const [, number, unit] = part.match(/^([-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?)(%|deg|grad|rad|turn)?$/) ?? [];
    return number === undefined ? null : unit === '%' ? [Number(number) / 100] : Number(number) * (DEGREES[unit] ?? 1);
  });
  return parts && (parts.length === 3 || parts.length === 4) && !parts.includes(null) ? { name, parts } : null;
}
const of = (part, whole) => (Array.isArray(part) ? part[0] * whole : part);

// A colour in any way CSS commonly writes one, as #rrggbb without its alpha; null for what is none.
function readCss(value) {
  const css = value.trim().toLowerCase();
  if (/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(css)) {
    return css.length < 7 ? `#${[...css.slice(1, 4)].map((c) => c + c).join('')}` : css.slice(0, 7);
  }
  if (CSS_NAMES.has(css)) return CSS_NAMES.get(css);
  const read = functional(css);
  if (!read) return null;
  const [a, b, c] = read.parts;
  if (read.name === 'rgb') return rgbHex([a, b, c].map((v) => of(v, 255)));
  if (read.name === 'hsl') return hslHex([of(a, 360), of(b, 100) / 100, of(c, 100) / 100]);
  return `#${oklchChannels(Math.max(0, Math.min(1, of(a, 1))), Math.max(0, of(b, 0.4)), of(c, 360)).toLowerCase()}`;
}

// A stored colour as the lowercase #rrggbb that <input type=color>, the canvas and the export need. A deck an agent or
// a host wrote can hold any CSS colour, which the HTML slide shows; indigo stands in for what is no colour.
export const toHex = (fill) => (typeof fill === 'string' && readCss(fill)) || FALLBACK;

/** How opaque a stored colour is, 0–1, which `toHex` leaves out: 1 unless it says otherwise, 0 for `transparent`. */
export function alphaOf(v) {
  if (typeof v !== 'string') return 1;
  const css = v.trim().toLowerCase();
  if (css === 'transparent') return 0;
  const [, one, two] = css.match(/^#(?:[0-9a-f]{3}([0-9a-f])|[0-9a-f]{6}([0-9a-f]{2}))$/) ?? [];
  if (one ?? two) return parseInt(two ?? one + one, 16) / 255;
  return Math.max(0, Math.min(1, of(functional(css)?.parts[3] ?? 1, 1)));
}

// Is `v` a #rgb or #rrggbb hex string? The form the editor and the write gates
// store a colour in; `toHex` reads the others.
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
  return oklchChannels(...parts.slice(1).map(Number));
}

function oklchChannels(L, C, H) {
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
