// A slide drawn on a <canvas> by the Phase K painter: the read-only surface
// thumbnails and the sorter show with the `canvasRenderer` setting on (see
// SlidePicture), and the presenter and Home cards switch to next (K4).
//
// The backing store is the CSS size × devicePixelRatio, so text and edges are
// crisp at any size; the painter works in slide px under one transform. The
// slide paints at once, then again when ensureAssets has decoded its pictures
// and loaded its fonts (a template layout is laid out again with those). The width follows the container (or `width`), and the
// height the deck's slide size.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useDevicePixelRatio } from '../../lib/useDevicePixelRatio.js';
import { buildScene } from '@stagecraft/renderer/canvas/scene.js';
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import { paintSlide, textMetrics } from '@stagecraft/renderer/canvas/paint.js';
import { ensureAssets, sharedPaintEnv } from '@stagecraft/renderer/canvas/assets.js';
import { COMPILED_LAYOUTS } from '@stagecraft/core/lib/slideLayouts.js';
import { DECK_CHROME_FIELDS } from '../slides/SlideRenderer.jsx';
import { shallowEqual } from '../../lib/shallowEqual.js';

const MAX_DPR = 3; // a 4×+ backing store costs memory for no visible gain
/** The text a slide's scene shows, in z-order — the canvas's accessible label. */
const nodeText = (n) => (n.kind === 'text' ? [n.content] : n.kind === 'table' && n.lines ? n.lines.flat() : []);
export const sceneText = (scene) => scene.nodes.flatMap(nodeText).map((text) => text.trim()).filter(Boolean).join('. ');

// Every slide drawn with one env measures through one set of metrics, which keeps each font's line height.
const metricsByEnv = new WeakMap();
function metricsFor(env) {
  if (!metricsByEnv.has(env)) metricsByEnv.set(env, textMetrics(env));
  return metricsByEnv.get(env);
}

// The last value that was shallowly different, so an equal copy keeps its identity.
function useSteady(value) {
  const ref = useRef(value);
  if (!shallowEqual(ref.current, value)) ref.current = value;
  return ref.current;
}

/** `sectionName`, `num` and `total` are the slide's place in the deck, which the template layouts print. */
export default function SlideCanvas({ slide: givenSlide, deck, sectionName, num, total, width, env = sharedPaintEnv, label, className, style }) {
  const canvasRef = useRef(null);
  const paintRef = useRef(() => {});
  const [measured, setMeasured] = useState(0);
  const dpr = Math.min(useDevicePixelRatio(), MAX_DPR);
  // The scene's render key (docs/CANVAS-EDITOR.md §6, decision 2): the slide, its place in the deck, the deck fields
  // the layouts print, the slide size, and the fonts it was laid out with. An unrelated deck edit changes none of them
  // (flattenDeck wraps every slide anew, hence the comparison by value), so it doesn't rebuild every thumbnail.
  const slide = useSteady(givenSlide);
  const chrome = useSteady(Object.fromEntries(DECK_CHROME_FIELDS.map((field) => [field, deck?.[field]])));
  const { w: slideW, h: slideH } = slideDims(deck);
  const [fontEpoch, setFontEpoch] = useState(env.fontEpoch);
  const scene = useMemo(
    () => buildScene(slide, { w: slideW, h: slideH }, {
      deck: chrome, sectionName, num, total, metrics: COMPILED_LAYOUTS.has(slide?.layout) ? metricsFor(env) : undefined,
    }),
    // fontEpoch is not read here: the metrics follow the env's fonts, so new fonts mean a new layout.
    [slide, chrome, sectionName, num, total, slideW, slideH, env, fontEpoch],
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
    if (!(cssW > 0)) return;
    const pw = Math.round(cssW * dpr), ph = Math.round((cssW * scene.h * dpr) / scene.w);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    paintRef.current = () => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return; // no canvas support (jsdom)
      const k = canvas.width / scene.w;
      ctx.setTransform(k, 0, 0, k, 0, 0);
      paintSlide(ctx, scene, env);
    };
    paintRef.current();
  }, [scene, cssW, dpr, env]);

  // Repaint once the scene's pictures have decoded and its fonts have loaded.
  // Re-checked after a resize too: a picture the bounded image cache dropped
  // while this canvas sat unpainted decodes again (a cheap no-op otherwise).
  useEffect(() => {
    let live = true;
    ensureAssets(scene, env).then((changed) => {
      if (!changed || !live) return;
      setFontEpoch(env.fontEpoch); // new fonts: a new layout, painted as it renders
      paintRef.current();
    });
    return () => { live = false; };
  }, [scene, cssW, env]);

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
