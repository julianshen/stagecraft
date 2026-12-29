// A slide to look at, not edit, fitted to its container: on a <canvas> with the `drawOnCanvas` setting on
// (Settings → General; docs/CANVAS-EDITOR.md, K4), else as HTML. HTML also stands in where the browser has no canvas,
// and for a layout the canvas does not draw.
import { memo, useEffect, useState } from 'react';
import { buildScene } from '@stagecraft/renderer/canvas/scene.js';
import { ensureAssets } from '@stagecraft/renderer/canvas/assets.js';
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import { readGeneralSettings } from '../../lib/generalSettings.js';
import { drawsOnCanvas } from '../../lib/drawsOnCanvas.js';
import { Slide } from '../slides/SlideRenderer.jsx';
import { ScaledSlide } from './Primitives.jsx';
import SlideCanvas from './SlideCanvas.jsx';

// Whether `slide` is drawn on canvas, by the setting as it was when the component mounted.
function useOnCanvas(slide, plays) {
  const [settings] = useState(readGeneralSettings);
  return drawsOnCanvas(slide, { ...settings, plays });
}

/**
 * `align` places a slide its container has room around, and `style` styles its box, both as ScaledSlide's.
 * `fallback` is shown in place of HTML: for a caller that must not show it (its fills can name a picture to fetch).
 * `plays` is for the slide show: moving pictures move.
 * Memoised: the presenter renders every second, for its clock.
 */
export default memo(function SlidePicture({ align, style, fallback, plays, ...props }) {
  if (useOnCanvas(props.slide, plays)) {
    return <SlideCanvas {...props} fit="contain" style={align === 'start' ? { objectPosition: 'left top', ...style } : style} />;
  }
  return fallback ?? <ScaledSlide align={align} style={style} size={slideDims(props.deck)}><Slide {...props} /></ScaledSlide>;
});

/** Decodes the pictures of a slide that is about to be shown (none if there is none), so that it comes on complete. */
export function usePreloadedSlide(slide, deck) {
  const onCanvas = useOnCanvas(slide); // whether or not HTML will play it: it is fetched either way
  useEffect(() => {
    if (onCanvas) ensureAssets(buildScene(slide, slideDims(deck))); // its own elements: no layout has a picture in it
  }, [onCanvas, slide, deck]);
}
