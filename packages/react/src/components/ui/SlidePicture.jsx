// A slide to look at, not edit, fitted to its container: on a <canvas> with the `canvasRenderer` setting on
// (Settings → General; docs/CANVAS-EDITOR.md, K4), else as HTML. HTML also stands in where the browser has no canvas,
// and for a layout the canvas does not draw.
import { memo, useEffect, useState } from 'react';
import { buildScene, canvasDraws } from '@stagecraft/renderer/canvas/scene.js';
import { ensureAssets } from '@stagecraft/renderer/canvas/assets.js';
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import { readGeneralSettings } from '../../lib/generalSettings.js';
import { Slide } from '../slides/SlideRenderer.jsx';
import { ScaledSlide } from './Primitives.jsx';
import SlideCanvas from './SlideCanvas.jsx';

let canvasWorks; // asked of the browser once it has said yes
const hasCanvas = () => (canvasWorks ||= !!document.createElement('canvas').getContext('2d'));

// Whether `slide` is drawn on canvas, by the setting as it was when the component mounted.
function useOnCanvas(slide) {
  const [{ canvasRenderer }] = useState(readGeneralSettings);
  return canvasRenderer && canvasDraws(slide) && hasCanvas();
}

/**
 * `align` places a slide its container has room around, and `style` styles its box, both as ScaledSlide's.
 * `fallback` is shown in place of HTML: for a caller that must not show it (its fills can name a picture to fetch).
 * Memoised: the presenter renders every second, for its clock.
 */
export default memo(function SlidePicture({ align, style, fallback, ...props }) {
  if (useOnCanvas(props.slide)) {
    return <SlideCanvas {...props} fit="contain" style={align === 'start' ? { objectPosition: 'left top', ...style } : style} />;
  }
  return fallback ?? <ScaledSlide align={align} style={style}><Slide {...props} /></ScaledSlide>;
});

/** Decodes the pictures of a slide that is about to be shown (none if there is none), so that it comes on complete. */
export function usePreloadedSlide(slide, deck) {
  const onCanvas = useOnCanvas(slide);
  useEffect(() => {
    if (onCanvas) ensureAssets(buildScene(slide, slideDims(deck))); // its own elements: no layout has a picture in it
  }, [onCanvas, slide, deck]);
}
