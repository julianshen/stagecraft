// The slide surface where there is no canvas (jsdom): the same gestures and typing as the canvas stage, on plain
// elements that a test can find and press. For what the editor does with a surface; how the stage itself draws and
// answers a pointer is tests/canvas-editor.browser.test.jsx's. Use:
//   vi.mock('<…>/components/editor/SlideSurface.jsx', () => import('<…>/tests/helpers/domSurface.jsx'));
import React, { useLayoutEffect, useRef } from 'react';
import { hitBox } from '@stagecraft/core/lib/elements.js';
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import { useSlideGestures } from '@stagecraft/react/hooks/useSlideGestures.js';
import { useSlideTyping } from '@stagecraft/react/hooks/useSlideTyping.js';
import { HANDLES } from '@stagecraft/react/components/editor/slideChrome.js';
import SlideField from '@stagecraft/react/components/editor/SlideField.jsx';

const SCALE = 1;
const idAt = (e) => e.target.closest?.('[data-el-id]')?.dataset.elId;

export default function DomSurface({ slide, deckCtx, selectedIds = [], drawTool = null, editRef, surfaceRef = { current: null }, onChangeElement, onTypeField, onKeyboardDone, ...on }) {
  const frameRef = useRef(null);
  const fieldsRef = useRef([]); // no layout's text: nothing here draws it
  const { baseElements, elements, selectedSet, single, frame, guides, marquee, penStroke, startMove, startOnSlide, toSlide } = useSlideGestures({
    ...on, frameRef, scale: SCALE, size: slideDims(deckCtx?.deck), slide, selectedIds, drawTool, onTypeIn: (el, e) => beginTyping(el, e),
  });
  const { edited, beginTyping, onPressOver, onDoublePress, field } = useSlideTyping({
    slide, baseElements, single, toSlide, frameRef, onChangeElement, onKeyboardDone, editRef, fieldsRef, onTypeField,
  });
  useLayoutEffect(() => {
    surfaceRef.current = { elementAt: idAt, covers: (e) => frameRef.current.contains(e.target) };
    return () => { surfaceRef.current = null; };
  });
  return (
    <div className="slide-frame" ref={frameRef}>
      <div className="elements-overlay" style={{ cursor: drawTool ? 'crosshair' : undefined }} onPointerDownCapture={onPressOver} onPointerDown={startOnSlide}
        onDoubleClick={(e) => onDoublePress(e, () => baseElements.find((el) => el.id === idAt(e)), () => {})}>
        {elements.map((el) => {
          const { x, y, w, h } = hitBox(el);
          return (
            <div key={el.id} data-el-id={el.id} className={`el-hit${selectedSet.has(el.id) ? ' selected' : ''}`}
              style={{ left: x * SCALE, top: y * SCALE, width: w * SCALE, height: h * SCALE, transform: el.rot ? `rotate(${el.rot}deg)` : undefined, pointerEvents: drawTool ? 'none' : undefined }}
              onPointerDown={(e) => startMove(e, el)} />
          );
        })}
        {frame && (
          <div style={{ left: frame.x * SCALE, top: frame.y * SCALE, width: frame.w * SCALE, height: frame.h * SCALE, transform: frame.rot ? `rotate(${frame.rot}deg)` : undefined }}>
            {HANDLES.map(({ id }) => <div key={id} className="sel-handle" data-handle={id} onPointerDown={(e) => frame.onResize(e, id)} />)}
            {frame.onRotate && <div className="rotate-handle" onPointerDown={frame.onRotate} />}
          </div>
        )}
        {guides.map((g) => <div key={g.axis} className="align-guide" />)}
        {marquee && <div className="marquee-rect" />}
        {penStroke?.length >= 2 && <svg><polyline points={penStroke.map((p) => `${p.x},${p.y}`).join(' ')} /></svg>}
        {edited && <SlideField edited={edited} field={field} scale={SCALE} frame={frameRef.current} />}
      </div>
    </div>
  );
}
