// A slide drawn on a <canvas> by the Phase K painter: the read-only surface
// thumbnails and the sorter show with the `canvasRenderer` setting on (see
// SlidePicture), and the presenter and Home cards switch to next (K4).
//
// The backing store is the CSS size × devicePixelRatio, so text and edges are
// crisp at any size; the painter works in slide px under one transform. The
// slide paints at once, then again when ensureAssets has decoded its pictures
// and loaded its fonts (a template layout is laid out again with those). The width follows the container (or `width`), and the
// height the deck's slide size.
import { useEffect, useLayoutEffect, useMemo, useRef, useReducer, useState } from 'react';
import { useDevicePixelRatio } from '../../lib/useDevicePixelRatio.js';
import { buildScene } from '@stagecraft/renderer/canvas/scene.js';
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import { paintSlide, envMetrics } from '@stagecraft/renderer/canvas/paint.js';
import { ensureAssets, sharedPaintEnv } from '@stagecraft/renderer/canvas/assets.js';
import { COMPILED_LAYOUTS } from '@stagecraft/core/lib/slideLayouts.js';
import { DECK_CHROME_FIELDS } from '../slides/SlideRenderer.jsx';
import { shallowEqual } from '../../lib/shallowEqual.js';

const MAX_DPR = 3; // a 4×+ backing store costs memory for no visible gain
/** The text a slide's scene shows, in z-order — the canvas's accessible label. */
const nodeText = (n) => (n.kind === 'text' ? [n.content] : n.kind === 'table' && n.lines ? n.lines.flat() : []);
export const sceneText = (scene) => scene.nodes.flatMap(nodeText).map((text) => text.trim()).filter(Boolean).join('. ');

const NONE = Object.freeze({});

// The last value that was shallowly different, so an equal copy keeps its identity.
function useSteady(value) {
  const ref = useRef(value);
  if (!shallowEqual(ref.current, value)) ref.current = value;
  return ref.current;
}

// Whether `ref`'s element is on the screen or within a screenful of it (true where a browser cannot say).
function useNearScreen(ref) {
  const [near, setNear] = useState(false);
  useLayoutEffect(() => {
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return undefined; }
    const { top, bottom } = ref.current.getBoundingClientRect();
    setNear(bottom >= -window.innerHeight && top <= 2 * window.innerHeight); // before the first paint; the observer answers after it
    const io = new IntersectionObserver((entries) => setNear(entries.at(-1).isIntersecting), { rootMargin: '100%', scrollMargin: '100%' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [ref]);
  return near;
}

/** `sectionName`, `num` and `total` are the slide's place in the deck, which the template layouts print. */
export default function SlideCanvas({ slide: givenSlide, deck, sectionName, num, total, width, env = sharedPaintEnv, label, className, style }) {
  const canvasRef = useRef(null);
  const [measured, setMeasured] = useState(0);
  const near = useNearScreen(canvasRef);
  const dpr = Math.min(useDevicePixelRatio(), MAX_DPR);
  const [assetsRev, assetsChanged] = useReducer((n) => n + 1, 0);
  // The scene's render key (docs/CANVAS-EDITOR.md §6, decision 2): the slide, the slide size, and for a template layout
  // what it prints (its place in the deck, the deck's details) and the fonts it was laid out with. An unrelated deck
  // edit changes none of them (flattenDeck wraps every slide anew, hence the comparison by value), so it doesn't
  // rebuild every thumbnail.
  const slide = useSteady(givenSlide);
  const prints = COMPILED_LAYOUTS.has(slide?.layout);
  const chrome = useSteady(prints ? Object.fromEntries(DECK_CHROME_FIELDS.map((field) => [field, deck?.[field]])) : NONE);
  const place = useSteady(prints ? { sectionName, num, total } : NONE);
  const { w: slideW, h: slideH } = slideDims(deck);
  const fontEpoch = prints ? env.fontEpoch : 0; // not read by the memo: the metrics follow the env's fonts
  const scene = useMemo(
    () => buildScene(slide, { w: slideW, h: slideH }, { deck: chrome, ...place, metrics: prints ? envMetrics(env) : undefined }),
    [slide, chrome, place, prints, slideW, slideH, env, fontEpoch],
  );
  const cssW = width ?? measured;

  // Track the container's width (unless one was given).
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (width != null) return undefined;
    setMeasured(canvas.offsetWidth); // the layout width, as the observer's contentRect (untransformed by a scaled ancestor)
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([entry]) => setMeasured(entry.contentRect.width));
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [width]);

  // Size the backing store (only when its pixel size changes) and paint.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    // Off the screen it holds no pixels: a phone gives all of a page's canvases a fixed amount of memory between them.
    if (!near) { canvas.width = canvas.height = 0; return; }
    if (!(cssW > 0)) return;
    const pw = Math.round(cssW * dpr), ph = Math.round((cssW * scene.h * dpr) / scene.w);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return; // no canvas support (jsdom)
    const k = canvas.width / scene.w;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    paintSlide(ctx, scene, env);
  }, [scene, cssW, dpr, env, assetsRev, near]);

  // Render again (a new layout if fonts came, then a repaint) once the scene's pictures have decoded and its fonts have loaded.
  // Re-checked after a resize too: a picture the bounded image cache dropped
  // while this canvas sat unpainted decodes again (a cheap no-op otherwise).
  useEffect(() => {
    if (!near) return undefined;
    let live = true;
    ensureAssets(scene, env).then((changed) => { if (changed && live) assetsChanged(); });
    return () => { live = false; };
  }, [scene, cssW, env, near]);

  // Free the backing store when the canvas goes (thumbnail rails mount many).
  // The canvas is captured on mount: React clears the ref before this cleanup runs.
  useEffect(() => {
    const canvas = canvasRef.current;
    return () => { canvas.width = canvas.height = 0; };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={label ?? (sceneText(scene) || (typeof slide?.title === 'string' ? slide.title : ''))}
      className={className}
      style={{ display: 'block', width: width ?? '100%', aspectRatio: `${scene.w} / ${scene.h}`, ...style }}
    />
  );
}
