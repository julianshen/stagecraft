// A slide to look at, not edit, filling its container's width: on a <canvas> with the `canvasRenderer` setting on
// (Settings → General; docs/CANVAS-EDITOR.md, K4), else as HTML. HTML also stands in where the browser has no canvas,
// and for a layout the canvas does not draw.
import { COMPILED_LAYOUTS } from '@stagecraft/core/lib/slideLayouts.js';
import { readGeneralSettings } from '../../lib/generalSettings.js';
import { Slide } from '../slides/SlideRenderer.jsx';
import { ScaledSlide } from './Primitives.jsx';
import SlideCanvas from './SlideCanvas.jsx';

const canvasDraws = (slide) => slide.layout === 'blank' || COMPILED_LAYOUTS.has(slide.layout);

let canvasWorks; // asked of the browser once it has said yes
const hasCanvas = () => (canvasWorks ||= !!document.createElement('canvas').getContext('2d'));

export default function SlidePicture(props) {
  if (readGeneralSettings().canvasRenderer && canvasDraws(props.slide) && hasCanvas()) return <SlideCanvas {...props} />;
  return <ScaledSlide><Slide {...props} /></ScaledSlide>;
}
