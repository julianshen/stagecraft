import React, { useEffect, useMemo, useRef, useState } from 'react';
import { readGeneralSettings } from '../../lib/generalSettings.js';
import { buildRulerTicks } from '../../konva/rulerGeometry.js';
import { slideScale } from '../../hooks/useSlideFrame.js';
import { observeResize } from '../../ui/observeResize.js';

const UNMEASURED = Object.freeze({ x: 0, y: 0, scale: 0 });
// Whole class names, so the stylesheet build finds them.
const TICK_CLASS = { x: 'ruler-tick-x', y: 'ruler-tick-y' };

// One ruler's ticks, in slide px scaled to the screen. They are rebuilt when the scale changes; a scroll only
// moves the strip that holds them.
function Ticks({ axis, length, scale }) {
  const ticks = useMemo(() => (scale > 0 ? buildRulerTicks(length, scale) : []), [length, scale]);
  return ticks.map((tick) => (
    <span
      key={tick.value}
      className={`${TICK_CLASS[axis]}${tick.major ? '' : ' minor'}`}
      {...{ [`data-ruler-${axis}`]: tick.value }}
      style={axis === 'x' ? { left: tick.value * scale } : { top: tick.value * scale }}
    >
      {tick.label !== null && <span>{tick.label}</span>}
    </span>
  ));
}

/**
 * The rulers along the top and left of the slide area. They measure the slide: 0 is at its left and top edge,
 * in slide px, and they follow it as it is zoomed, scrolled or replaced. `area` is the scroller that holds the
 * slide frame and `slide` the slide's size (`slideDims`). The scale is that of the slide
 * drawn in the frame (`slideScale`).
 */
export default function Ruler({ area, slide }) {
  // Settings→General "Show rulers" (AC-5.1), read ONCE per mount: the Settings
  // and editor views never coexist, so a toggle flip is picked up by the
  // remount on the next view switch — no storage listener needed (same policy
  // as useSlideGestures' snap-to-grid read).
  const [{ showRulers }] = useState(readGeneralSettings);
  const [view, setView] = useState(UNMEASURED);
  const across = useRef(null);
  const down = useRef(null);
  const width = slide?.w ?? 0;
  const height = slide?.h ?? 0;

  // An effect, not a layout effect: the scroller is a later sibling, and its ref is set after this
  // component's layout effects have run.
  useEffect(() => {
    const scroller = area?.current;
    if (!showRulers || !scroller || !width) return undefined;
    let frame = null;
    let stopResize = () => {};
    const measure = () => {
      const found = scroller.querySelector('.slide-frame');
      if (found !== frame) {
        // Another slide can bring another frame: watch the one that is there.
        frame = found;
        stopResize();
        stopResize = observeResize([scroller, frame], measure);
      }
      const paper = frame?.getBoundingClientRect();
      // No slide to measure: no ticks.
      if (!paper?.width || !across.current || !down.current) { setView(UNMEASURED); return; }
      const next = {
        x: paper.left - across.current.getBoundingClientRect().left,
        y: paper.top - down.current.getBoundingClientRect().top,
        scale: slideScale(paper, { w: width, h: height }),
      };
      setView((prev) => (prev.x === next.x && prev.y === next.y && prev.scale === next.scale ? prev : next));
    };
    measure();
    scroller.addEventListener('scroll', measure, { passive: true });
    // The frame is a child of the scroller: one that appears or is replaced is picked up here. What happens
    // inside the frame (a drag, typing) cannot move it, so it is not watched.
    const mutations = typeof MutationObserver === 'undefined' ? null : new MutationObserver(measure);
    mutations?.observe(scroller, { childList: true });
    return () => {
      stopResize();
      scroller.removeEventListener('scroll', measure);
      mutations?.disconnect();
    };
  }, [area, showRulers, width, height]);

  if (!showRulers) return null;
  return (
    <>
      <div className="canvas-ruler box-border canvas-ruler-h">
        <div ref={across} className="ruler-track">
          <div className="ruler-strip" style={{ transform: `translateX(${view.x}px)` }}>
            <Ticks axis="x" length={width} scale={view.scale} />
          </div>
        </div>
      </div>
      <div className="canvas-ruler box-border canvas-ruler-v">
        <div ref={down} className="ruler-track">
          <div className="ruler-strip" style={{ transform: `translateY(${view.y}px)` }}>
            <Ticks axis="y" length={height} scale={view.scale} />
          </div>
        </div>
      </div>
    </>
  );
}
