// Assets gate the paint (docs/CANVAS-EDITOR.md §6, decision 5): every image a
// scene shows is decoded, and every font its text uses is loaded, before the
// paint can be right. Interactive surfaces paint at once and repaint when
// ensureAssets reports a change (an image still decoding draws nothing
// meanwhile); anything that serialises pixels — thumbnail bitmaps, PDF,
// toBlob — awaits it first, so a cold export never captures a blank image or
// a fallback font.
//
// Decodes are cached on the paint env by source, so the editor, thumbnails and
// the presenter share one decoded image; `sharedPaintEnv` is that common env.
//
// This is the legacy store (URL keys, `<img>` decode that applies EXIF, a count
// cap, never closes); it retires with the old K scene. The canonical picture
// path is `canvas/imageCache.js` (session/asset/region keys, stored-raster
// decode, byte cap, closes bitmaps) — do not merge the two.
import { createPaintEnv, canvasFont, tableFonts, graphicFont } from './paint.js';
import { getSharedFontAvailability } from '../text/fontReadiness.js';

/** The env every surface shares unless it brings its own (tests, workers). */
export const sharedPaintEnv = createPaintEnv();

// A CSS font shorthand for a text node — size is irrelevant to which face loads.
const fontSpec = (n) => `${n.italic ? 'italic' : 'normal'} ${n.bold ? 'bold' : 'normal'} 16px ${canvasFont(n.fontFamily)}`;

// Characters outside the Latin block a web font's first piece holds: a font cut by script (as Google serves them)
// loads each piece only for a text that needs it.
const beyondLatin = (text) => Array.from(text).filter((c) => c.codePointAt(0) > 0xff);

/** The distinct image sources and font specs a scene needs, and `text`: each spec's characters beyond Latin. */
export function sceneAssets(scene) {
  const images = new Set(), text = new Map();
  const use = (font, ...texts) => {
    if (!text.has(font)) text.set(font, new Set());
    for (const words of texts) for (const c of beyondLatin(words)) text.get(font).add(c);
  };
  const useText = ({ paragraphs }) => {
    for (const { runs, label } of paragraphs) {
      if (label) use(fontSpec(runs[0]), label); // a bullet is in the type of the text it stands before
      for (const r of runs) use(fontSpec(r), r.text);
    }
  };
  for (const n of scene.nodes) {
    if (n.kind === 'image' && n.src) images.add(n.src);
    if (n.kind === 'text') useText(n);
    if (n.kind === 'table' && n.lines) {
      const [header, body] = tableFonts(16);
      use(header, ...n.lines[0]);
      use(body, ...n.lines.slice(1).flat());
      for (const { node } of n.texts ?? []) useText(node);
    }
    if (n.kind === 'graphic') for (const it of n.graphic.items) if (it.kind === 'text') use(graphicFont({ ...it.font, fontSize: 16 }), it.text);
  }
  return { images: [...images], fonts: [...text.keys()], text };
}

/**
 * An image source decoded for drawing (an <img>, which applies EXIF orientation as the DOM does). `crossOrigin` as the
 * element's: a canvas drawn with another site's picture that was loaded without it can't be read back.
 */
export async function decodeImage(src, { crossOrigin = null } = {}) {
  const img = new Image();
  img.crossOrigin = crossOrigin;
  img.src = src;
  await img.decode();
  return img;
}

// Store a decode, keeping at most env.imageLimit. The least recently painted
// goes first (paint's touchImage keeps on-screen pictures fresh); it isn't
// closed, since a canvas may still draw it, and it decodes again on the next
// ensureAssets that needs it.
function store(env, src, img) {
  env.images.set(src, img);
  while (env.images.size > env.imageLimit) env.images.delete(env.images.keys().next().value);
}

// Decode `src` into env.images (false on failure), sharing an in-flight decode. Either way what is drawn changes:
// from nothing to the picture, or to its placeholder.
function loadInto(env, src, loadImage) {
  if (!env.pending.has(src)) {
    env.pending.set(src, Promise.resolve()
      .then(() => loadImage(src))
      .then((img) => { store(env, src, img); return true; }, () => { store(env, src, false); return true; })
      .finally(() => env.pending.delete(src)));
  }
  return env.pending.get(src);
}

// Load what `keys` stand for in env.fonts (a font spec, or some of its characters), sharing the load with every
// caller that asks while it is in flight; once settled each is 'done'. A face that arrives bumps the font epoch once.
// One the browser already has is done at once, with nothing to repaint.
function loadFace(env, keys, isAvailable, load) {
  const settle = (value) => { for (const key of keys) env.fonts.set(key, value); };
  if (isAvailable()) {
    settle('done');
    return false;
  }
  const loading = Promise.resolve()
    .then(load)
    .then((faces) => faces.length > 0, () => false) // a failure leaves the fallback, which is what then measures
    .then((arrived) => {
      if (arrived) env.fontEpoch += 1;
      settle('done');
      return arrived;
    });
  settle(loading);
  return loading;
}

// The loads (a promise each) a font spec and its `chars` beyond Latin still wait for, started if nobody has.
function loadFont(env, spec, chars, fonts, fontAvailability) {
  const keyOf = (c) => `${spec}\n${c}`;
  const waits = [spec, ...[...chars].map(keyOf)].map((key) => env.fonts.get(key)).filter((known) => known && known !== 'done');
  if (!env.fonts.has(spec)) {
    waits.push(loadFace(env, [spec], () => (fontAvailability ? fontAvailability.isAvailable(spec) : fonts.check?.(spec)), () => fonts.load(spec)));
  }
  // The availability signal answers for a family, not for its characters: only the browser knows those.
  const fresh = [...chars].filter((c) => !env.fonts.has(keyOf(c)));
  if (fresh.length) {
    const text = fresh.join('');
    waits.push(loadFace(env, fresh.map(keyOf), () => fonts.check?.(spec, text), () => fonts.load(spec, text)));
  }
  return waits;
}

/**
 * Make everything `scene` draws ready on `env`. Resolves to whether anything
 * changed (an image decoded or failed to, or a font arrived — which bumps `env.fontEpoch`,
 * so cached text layouts measured with the fallback are dropped), i.e. whether
 * a surface that already painted should paint again.
 */
export async function ensureAssets(scene, env = sharedPaintEnv, { loadImage = decodeImage, fonts = globalThis.document?.fonts, fontAvailability = getSharedFontAvailability() } = {}) {
  const { images, text } = sceneAssets(scene);
  const changes = [
    ...images.filter((src) => !env.images.has(src)).map((src) => loadInto(env, src, loadImage)),
    ...(fonts?.load ? [...text].flatMap(([spec, chars]) => loadFont(env, spec, chars, fonts, fontAvailability)) : []),
  ];
  return (await Promise.all(changes)).some(Boolean);
}
