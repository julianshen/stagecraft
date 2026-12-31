// A slide drawn on a <canvas>: the read-only surface that thumbnails, the
// sorter, the presenter and Home cards show (see SlidePicture).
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
/** What a screen reader is told a picture of a slide is. */
export const slideLabel = (scene, slide) => sceneText(scene) || (typeof slide?.title === 'string' ? slide.title : '');

const CONTAIN = Object.freeze({ height: '100%', objectFit: 'contain' });

/** How wide, in CSS px, a slide is shown in an element: `width`, or what its container makes it. And whether that is near the screen, and leaves room beside the slide. */
export function useShown(boxRef, { w: slideW, h: slideH }, width, fit) {
  const [measured, setMeasured] = useState(0);
  const [roomBeside, setRoomBeside] = useState(false); // the slide is of another shape than the box it is fitted in
  const near = useNearScreen(boxRef);
  // Track the width the slide is shown at (unless one was given): the container's, or less in a frame too low for it.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (width != null) return undefined;
    const measure = (w, h) => {
      const byHeight = (h * slideW) / slideH;
      const beside = fit === 'contain' && Math.abs(byHeight - w) > 1; // under a pixel is rounding
      setRoomBeside(beside);
      setMeasured(beside ? Math.min(byHeight, w) : w);
    };
    measure(box.offsetWidth, box.offsetHeight); // the layout size, as the observer's contentRect (untransformed by a scaled ancestor)
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([{ contentRect }]) => measure(contentRect.width, contentRect.height));
    ro.observe(box);
    return () => ro.disconnect();
  }, [boxRef, width, fit, slideW, slideH]);
  return { cssW: width ?? measured, near, roomBeside };
}

// Paints a scene on the canvas, as large as it is shown, and again when any of these changes.
function usePainted(canvasRef, scene, env, { cssW, near }, assetsRev) {
  const dpr = useCanvasPixelRatio();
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
  }, [canvasRef, scene, cssW, dpr, env, assetsRev, near]);

  // Free the backing store when the canvas goes (thumbnail rails mount many).
  // The canvas is captured on mount: React clears the ref before this cleanup runs.
  useEffect(() => {
    const canvas = canvasRef.current;
    return () => { canvas.width = canvas.height = 0; };
  }, [canvasRef]);
}

const canvasStyle = (scene, width) => ({ display: 'block', width: width ?? '100%', aspectRatio: `${scene.w} / ${scene.h}` });

/**
 * `sectionName`, `num` and `total` are the slide's place in the deck, which the template layouts print.
 * `fit="contain"` fills the container's box with the slide whole inside it (else the height follows the width).
 */
export default function SlideCanvas({ slide, deck, sectionName, num, total, width, fit, env = sharedPaintEnv, label, className, style }) {
  const canvasRef = useRef(null);
  const scene = useSlideScene(slide, { deck, sectionName, num, total }, env);
  const shown = useShown(canvasRef, scene, width, fit);
  const assetsRev = useSceneAssets(scene, env, shown.cssW, shown.near);
  usePainted(canvasRef, scene, env, shown, assetsRev);
  // The slide's colour is behind it too: in a box of part pixels its picture can end a pixel short (WebKit), and what
  // is under the canvas would show there as a line.
  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={label ?? slideLabel(scene, slide)}
      className={className}
      style={{ ...canvasStyle(scene, width), ...(!shown.roomBeside && { backgroundColor: scene.background }), ...(fit === 'contain' && CONTAIN), ...style }}
    />
  );
}

/** A canvas laid over the box of a slide that draws a scene. The caller measures the box (useShown) and loads the assets (useSceneAssets). */
export function SceneCanvas({ scene, env, shown, assetsRev }) {
  const canvasRef = useRef(null);
  usePainted(canvasRef, scene, env, shown, assetsRev);
  return <canvas ref={canvasRef} aria-hidden="true" style={{ ...canvasStyle(scene), position: 'absolute', left: 0, top: 0 }} />;
}
