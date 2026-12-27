import { lazy, Suspense, useState } from 'react';
import { readGeneralSettings } from '../../lib/generalSettings.js';
import { canDrawOnCanvas } from '../../lib/drawsOnCanvas.js';
import CanvasSlide from './CanvasSlide.jsx';

// The stage brings Konva, so it is fetched when it is first used. HTML stands in until then, and if it never comes.
const StageSlide = lazy(() => import('./stage/StageSlide.jsx').catch(() => ({ default: CanvasSlide })));

/**
 * The slide being edited: on a canvas stage with the `canvasEditor` setting on (as it was when the editor opened), for
 * a slide the canvas draws; else as HTML.
 */
export default function SlideSurface(props) {
  const [{ canvasEditor }] = useState(readGeneralSettings);
  const html = <CanvasSlide {...props} />;
  if (!canvasEditor || !canDrawOnCanvas(props.slide)) return html;
  // Not to be used while it stands in: a gesture or a text begun on it would be lost when the stage takes its place.
  return <Suspense fallback={<CanvasSlide {...props} editRef={undefined} inert />}><StageSlide {...props} /></Suspense>;
}
