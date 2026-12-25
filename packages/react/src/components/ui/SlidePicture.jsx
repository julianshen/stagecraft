// A slide to look at, not edit, fitted to its container: on a <canvas> with the `canvasRenderer` setting on
// (Settings → General; docs/CANVAS-EDITOR.md, K4), else as HTML. HTML also stands in where the browser has no canvas,
// and for a layout the canvas does not draw.
import { useState } from 'react';
import { canvasDraws } from '@stagecraft/renderer/canvas/scene.js';
import { readGeneralSettings } from '../../lib/generalSettings.js';
import { Slide } from '../slides/SlideRenderer.jsx';
import { ScaledSlide } from './Primitives.jsx';
import SlideCanvas from './SlideCanvas.jsx';

// Whole inside its frame, whatever the frame's shape (a 4:3 slide in a 16:9 thumbnail), as ScaledSlide fits.
const FIT = { height: '100%', objectFit: 'contain' };

let canvasWorks; // asked of the browser once it has said yes
const hasCanvas = () => (canvasWorks ||= !!document.createElement('canvas').getContext('2d'));

export default function SlidePicture(props) {
  const [{ canvasRenderer }] = useState(readGeneralSettings);
  if (canvasRenderer && canvasDraws(props.slide) && hasCanvas()) return <SlideCanvas {...props} style={FIT} />;
  return <ScaledSlide><Slide {...props} /></ScaledSlide>;
}
