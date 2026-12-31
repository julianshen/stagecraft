import { lazy, Suspense } from 'react';
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import { useSlideFrame } from '../../hooks/useSlideFrame.js';
import SlideCanvas from '../ui/SlideCanvas.jsx';

let canvasWorks; // asked of the browser once it has said yes
const hasCanvas = () => (canvasWorks ||= !!document.createElement('canvas').getContext('2d'));

// The stage brings Konva, so it is fetched when it is first used.
const StageSlide = lazy(() => import('./stage/StageSlide.jsx').catch(() => ({ default: NoStage })));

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
function NoStage(props) {
  return (
    <StillSlide {...props}>
      <p role="status" className="absolute inset-x-0 bottom-0 m-0 bg-foreground px-3 py-2 text-center text-xs text-background">
        This slide can’t be edited, because the editor’s canvas did not load. Reload the page to try again.
      </p>
    </StillSlide>
  );
}

/** The slide being edited, on a canvas stage; the slide alone stands in until that has loaded, and if it can't be. */
export default function SlideSurface(props) {
  if (!hasCanvas()) return <NoStage {...props} />;
  return <Suspense fallback={<StillSlide {...props} />}><StageSlide {...props} /></Suspense>;
}
