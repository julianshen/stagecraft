import { lazy, Suspense, useState } from 'react';
import { readGeneralSettings } from '../../lib/generalSettings.js';
import { canDrawOnCanvas } from '../../lib/drawsOnCanvas.js';
import CanvasSlide from './CanvasSlide.jsx';

// The stage brings Konva, so it is fetched when it is first used. HTML stands in until then, and if it never comes.
const StageSlide = lazy(() => import('./stage/StageSlide.jsx').catch(() => ({ default: CanvasSlide })));

/**
 * The slide being edited: on a canvas stage with the `editOnCanvas` setting on (as it was when the editor opened), for
 * a slide the canvas draws, where the host asks for the `stage`; else as HTML, by `renderSlide`. (The stage draws Stagecraft's
 * own slides: a host whose `renderSlide` draws others must not see them change when they are edited.)
 */
export default function SlideSurface({ stage, ...props }) {
  const [{ editOnCanvas }] = useState(readGeneralSettings);
  const html = <CanvasSlide {...props} />;
  if (!stage || !editOnCanvas || !canDrawOnCanvas(props.slide)) return html;
  // Not to be used while it stands in: a gesture or a text begun on it would be lost when the stage takes its place.
  return <Suspense fallback={<CanvasSlide {...props} editRef={undefined} inert />}><StageSlide {...props} /></Suspense>;
}
