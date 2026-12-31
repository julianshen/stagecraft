import { lazy, Suspense, useState } from 'react';
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import { useSlideFrame } from '../../hooks/useSlideFrame.js';
import { Button } from '../ui/Primitives.jsx';
import SlideCanvas from '../ui/SlideCanvas.jsx';

let canvasWorks; // asked of the browser once it has said yes
const hasCanvas = () => (canvasWorks ||= !!document.createElement('canvas').getContext('2d'));

// The stage brings Konva, so it is fetched when it is first used. One that did not come is forgotten: React keeps what a
// `lazy` gave for good, so the next to ask, an editor opened later or Try again, needs one of its own.
let stage = null;
const askForStage = () => (stage ??= lazy(() => import('./stage/StageSlide.jsx').catch(() => { stage = null; return { default: NoStage }; })));

// The slide where the stage puts it, to look at.
function StillSlide({ slide, deckCtx, fit, zoom, magnify, children }) {
  const { frameRef, style } = useSlideFrame({ fit, zoom, magnify, size: slideDims(deckCtx.deck) });
  return (
    <div className="slide-frame" ref={frameRef} style={style}>
      <SlideCanvas slide={slide} {...deckCtx} fit="contain" />
      {children}
    </div>
  );
}
function NoStage({ onRetry, ...props }) {
  return (
    <StillSlide {...props}>
      <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-center gap-2 bg-background px-3 py-2 text-center text-xs text-foreground">
        <span role="status">This slide can’t be edited, because the editor’s canvas did not load.</span>
        {onRetry && <Button onClick={onRetry}>Try again</Button>}
      </div>
    </StillSlide>
  );
}

/** The slide being edited, on a canvas stage; the slide alone stands in until that has loaded, and if it can't be. */
export default function SlideSurface(props) {
  const [Stage, setStage] = useState(askForStage);
  if (!hasCanvas()) return <NoStage {...props} />;
  return <Suspense fallback={<StillSlide {...props} />}><Stage {...props} onRetry={() => setStage(askForStage)} /></Suspense>;
}
