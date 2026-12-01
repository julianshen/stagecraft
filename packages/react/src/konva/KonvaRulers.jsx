import { memo } from 'react';
import { useDevicePixelRatio } from '../lib/useDevicePixelRatio.js';
import { buildRulerTicks, RULER_GUTTER_PX, RULER_LABEL_FONT_SIZE_PX } from './rulerGeometry.js';

function snapToDevicePixel(value, ratio) {
  return Math.round(value * ratio) / ratio;
}

function RulerTicks({ axis, ticks, scale, ratio, origin }) {
  return ticks.map(tick => {
    const position = snapToDevicePixel(origin, ratio) + snapToDevicePixel(tick.value * scale, ratio);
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

function KonvaRulers({ sceneWidth, sceneHeight, scale, paperLeft, paperTop, contentLeft, contentTop }) {
  const ratio = useDevicePixelRatio();
  const horizontalTicks = buildRulerTicks(sceneWidth, scale);
  const verticalTicks = buildRulerTicks(sceneHeight, scale);

  return (
    <div
      className="stagecraft-konva-rulers"
      data-konva-rulers
      style={{
        '--konva-ruler-gutter': `${RULER_GUTTER_PX}px`,
        '--konva-ruler-label-size': `${RULER_LABEL_FONT_SIZE_PX}px`,
        '--konva-ruler-pixel-scale': `${1 / ratio}`,
      }}
    >
      <div className="stagecraft-konva-ruler-horizontal" data-konva-ruler="horizontal" aria-hidden="true">
        <div className="stagecraft-konva-ruler-track stagecraft-konva-ruler-track-x" style={{ width: `${sceneWidth * scale}px` }}>
          <RulerTicks axis="x" ticks={horizontalTicks} scale={scale} ratio={ratio} origin={paperLeft - contentLeft} />
        </div>
      </div>
      <div className="stagecraft-konva-ruler-vertical" data-konva-ruler="vertical" aria-hidden="true">
        <div className="stagecraft-konva-ruler-track stagecraft-konva-ruler-track-y" style={{ height: `${sceneHeight * scale}px` }}>
          <RulerTicks axis="y" ticks={verticalTicks} scale={scale} ratio={ratio} origin={paperTop - contentTop} />
        </div>
      </div>
      <div className="stagecraft-konva-ruler-corner" data-konva-ruler="corner" aria-hidden="true" />
    </div>
  );
}

export default memo(KonvaRulers);
