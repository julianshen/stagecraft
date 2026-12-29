// A slide drawn on a <canvas> by the Phase K painter: the read-only surface
// thumbnails, the sorter, the presenter and Home cards show with the
// `drawOnCanvas` setting on (see SlidePicture).
//
// The backing store is the CSS size × devicePixelRatio, so text and edges are
// crisp at any size; the painter works in slide px under one transform. The
// slide paints at once, then again when ensureAssets has decoded its pictures
// and loaded its fonts (a template layout is laid out again with those).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useCanvasPixelRatio } from '../../lib/useDevicePixelRatio.js';
import { paintSlide } from '@stagecraft/renderer/canvas/paint.js';
import { sharedPaintEnv } from '@stagecraft/renderer/canvas/assets.js';
import { useSceneAssets } from '../../hooks/useSceneAssets.js';
import { useSlideScene } from '../../hooks/useSlideScene.js';
import { useNearScreen } from '../../lib/useNearScreen.js';

/** The text a slide's scene shows, in z-order — the canvas's accessible label. */
const nodeText = (n) => {
  if (n.kind === 'text') return [n.content];
  if (n.kind === 'table') return n.lines?.flat() ?? [];
  if (n.kind === 'graphic') return n.graphic.items.filter((item) => item.kind === 'text').map((item) => item.text);
  return [];
};
export const sceneText = (scene) => scene.nodes.flatMap(nodeText).map((text) => text.trim()).filter(Boolean).join('. ');

const CONTAIN = Object.freeze({ height: '100%', objectFit: 'contain' });

/**
 * `sectionName`, `num` and `total` are the slide's place in the deck, which the template layouts print.
 * `fit="contain"` fills the container's box with the slide whole inside it (else the height follows the width).
 */
export default function SlideCanvas({ slide, deck, sectionName, num, total, width, fit, env = sharedPaintEnv, label, className, style }) {
  const canvasRef = useRef(null);
  const [measured, setMeasured] = useState(0);
  const near = useNearScreen(canvasRef);
  const dpr = useCanvasPixelRatio();
  const scene = useSlideScene(slide, { deck, sectionName, num, total }, env);
  const { w: slideW, h: slideH } = scene;
  const cssW = width ?? measured;
  const assetsRev = useSceneAssets(scene, env, cssW, near);

  // Track the width the slide is shown at (unless one was given): the container's, or less in a frame too low for it.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (width != null) return undefined;
    const measure = (w, h) => {
      const byHeight = (h * slideW) / slideH;
      setMeasured(fit === 'contain' && byHeight < w - 1 ? byHeight : w); // under a pixel is rounding
    };
    measure(canvas.offsetWidth, canvas.offsetHeight); // the layout size, as the observer's contentRect (untransformed by a scaled ancestor)
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([{ contentRect }]) => measure(contentRect.width, contentRect.height));
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [width, fit, slideW, slideH]);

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
    // Each way by itself: a height rounded up to a whole pixel would leave a last row that shows the slide before.
    ctx.setTransform(canvas.width / scene.w, 0, 0, canvas.height / scene.h, 0, 0);
    paintSlide(ctx, scene, env);
  }, [scene, cssW, dpr, env, assetsRev, near]);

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
      style={{ display: 'block', width: width ?? '100%', aspectRatio: `${scene.w} / ${scene.h}`, ...(fit === 'contain' && CONTAIN), ...style }}
    />
  );
}
