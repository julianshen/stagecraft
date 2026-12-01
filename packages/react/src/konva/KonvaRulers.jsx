import { useLayoutEffect, useRef } from 'react';
import { buildRulerTicks, RULER_GUTTER_PX, RULER_LABEL_FONT_SIZE_PX } from './rulerGeometry.js';

function snapToDevicePixel(value, ratio) {
  return Math.round(value * ratio) / ratio;
}

function RulerTicks({ axis, ticks, scale, ratio }) {
  return ticks.map(tick => {
    const position = snapToDevicePixel(tick.value * scale, ratio);
    const isHorizontal = axis === 'x';
    return (
      <span
        key={tick.value}
        className={`stagecraft-konva-ruler-tick${tick.major ? ' is-major' : ''}`}
        {...{ [`data-ruler-${axis}`]: tick.value }}
        style={isHorizontal ? { left: `${position}px` } : { top: `${position}px` }}
      >
        {tick.label !== null && <span className="stagecraft-konva-ruler-label">{tick.label}</span>}
      </span>
    );
  });
}

export default function KonvaRulers({ sceneWidth, sceneHeight, scale, paperLeft, paperTop, scrollContainerRef }) {
  const horizontalTrackRef = useRef(null);
  const verticalTrackRef = useRef(null);
  const devicePixelRatio = typeof window === 'undefined' ? 1 : window.devicePixelRatio;
  const ratio = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0
    ? devicePixelRatio
    : 1;
  const horizontalTicks = buildRulerTicks(sceneWidth, scale);
  const verticalTicks = buildRulerTicks(sceneHeight, scale);

  useLayoutEffect(() => {
    const viewport = scrollContainerRef.current;
    if (!viewport) return undefined;
    let frame = 0;
    const update = () => {
      frame = 0;
      const x = snapToDevicePixel(paperLeft - viewport.scrollLeft, ratio);
      const y = snapToDevicePixel(paperTop - viewport.scrollTop, ratio);
      if (horizontalTrackRef.current) horizontalTrackRef.current.style.transform = `translate3d(${x}px, 0, 0)`;
      if (verticalTrackRef.current) verticalTrackRef.current.style.transform = `translate3d(0, ${y}px, 0)`;
    };
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(update);
    };
    update();
    viewport.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      viewport.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [paperLeft, paperTop, ratio, scrollContainerRef, scale]);

  return (
    <div
      className="stagecraft-konva-rulers"
      data-konva-rulers
      aria-hidden="true"
      style={{
        '--konva-ruler-gutter': `${RULER_GUTTER_PX}px`,
        '--konva-ruler-label-size': `${RULER_LABEL_FONT_SIZE_PX}px`,
        '--konva-ruler-pixel-scale': `${1 / ratio}`,
      }}
    >
      <div className="stagecraft-konva-ruler-horizontal" data-konva-ruler="horizontal">
        <div ref={horizontalTrackRef} className="stagecraft-konva-ruler-track stagecraft-konva-ruler-track-x" style={{ width: `${sceneWidth * scale}px` }}>
          <RulerTicks axis="x" ticks={horizontalTicks} scale={scale} ratio={ratio} />
        </div>
      </div>
      <div className="stagecraft-konva-ruler-vertical" data-konva-ruler="vertical">
        <div ref={verticalTrackRef} className="stagecraft-konva-ruler-track stagecraft-konva-ruler-track-y" style={{ height: `${sceneHeight * scale}px` }}>
          <RulerTicks axis="y" ticks={verticalTicks} scale={scale} ratio={ratio} />
        </div>
      </div>
      <div className="stagecraft-konva-ruler-corner" data-konva-ruler="corner" />
    </div>
  );
}
