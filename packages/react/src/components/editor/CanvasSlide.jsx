import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { ScaledSlide } from '../ui/Primitives.jsx';
import { hitBox } from '@stagecraft/core/lib/elements.js';
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import { slideScale, useSlideFrame } from '../../hooks/useSlideFrame.js';
import { useSlideGestures } from '../../hooks/useSlideGestures.js';
import { useSlideTyping } from '../../hooks/useSlideTyping.js';
import { editableTextAt, typeInText } from '../../lib/editableText.js';
import { observeResize } from '../../ui/observeResize.js';
import { GUIDE, HANDLES, HANDLE_PX, KNOB_PX, KNOB_STEM_PX, SELECTION, SELECTION_PX, SWEPT, rotStyle } from './slideChrome.js';
import SlideField from './SlideField.jsx';

// The 8 resize handles + rotate knob inside a selection frame (one element or a
// group). The enclosing frame positions/rotates the box; this fills it.
// onResize(event, handle) and onRotate(event) start the gesture.
// Without `onRotate` there is no knob (see canRotate).
function TransformHandles({ w, h, onResize, onRotate }) {
  return (
    <>
      {HANDLES.map(({ id: hk, at: [fx, fy], cursor }) => (
        <div
          key={hk}
          className="sel-handle box-border"
          data-handle={hk}
          style={{ position: 'absolute', left: w * fx - HANDLE_PX / 2, top: h * fy - HANDLE_PX / 2, cursor, pointerEvents: 'auto' }}
          onPointerDown={(e) => onResize(e, hk)}
        />
      ))}
      {onRotate && (
        <>
          {/* stem from the top-center handle up to the rotate knob */}
          <div style={{ position: 'absolute', left: w / 2 - 0.5, top: -KNOB_STEM_PX, width: 1, height: KNOB_STEM_PX, background: SELECTION }} />
          <div
            className="rotate-handle"
            style={{ position: 'absolute', left: w / 2 - KNOB_PX / 2, top: -KNOB_STEM_PX - KNOB_PX / 2, width: KNOB_PX, height: KNOB_PX, borderRadius: '50%', border: `${SELECTION_PX}px solid ${SELECTION}`, background: 'white', cursor: 'grab', pointerEvents: 'auto' }}
            onPointerDown={onRotate}
          />
        </>
      )}
    </>
  );
}

// The id of the element an event is on, or undefined.
const elementIdAt = (e) => e.target.closest?.('[data-el-id]')?.getAttribute('data-el-id');

export default function CanvasSlide({ slide, deckCtx, renderSlide, zoom, fit = false, selectedIds = [], onSelectElement, onUpdateElements, onChangeElement, onKeyboardDone, editRef, gestureRef, surfaceRef, onMarqueeSelect, drawTool = null, onDrawElement, magnify = 1, inert = false }) {
  const size = slideDims(deckCtx?.deck);
  const { frameRef, style: frameStyle } = useSlideFrame({ fit, zoom, magnify, size });
  const overlayRef = useRef(null);
  const [scale, setScale] = useState(0.5);

  useEffect(() => {
    function update() {
      const el = frameRef.current;
      if (!el) return;
      setScale(slideScale(el.getBoundingClientRect(), size));
    }
    update();
    return observeResize(frameRef.current, update);
  }, [size.w, size.h]);

  const {
    baseElements, elements, live, selectedSet, single, frame, guides, marquee, penStroke, startMove, startOnSlide, toSlide,
  } = useSlideGestures({
    frameRef, scale, size, slide, selectedIds, drawTool, gestureRef,
    onSelectElement, onMarqueeSelect, onUpdateElements, onDrawElement,
    // A press on the selected table or text box, like a double press, types in it.
    onTypeIn: onChangeElement ? (el, e) => beginTyping(el, e) : undefined,
    // A finger has no double press to spare (a phone would zoom), so on touch a tap on the slide's own text puts
    // the caret there, as a double press does with a mouse.
    onTapSlide: (e) => focusTextAt(overlayRef.current, e.clientX, e.clientY),
  });
  const { edited, beginTyping, onPressOver, holding, field } = useSlideTyping({
    slide, baseElements, single, toSlide, frameRef, onChangeElement, onKeyboardDone, editRef,
  });
  // While a text box is typed in, its own text gives way to the field over it, so it is not shown twice.
  const hidden = edited?.type === 'text' ? edited.id : null;
  const liveSlide = live || hidden
    ? { ...slide, elements: hidden ? elements.map((e) => (e.id === hidden ? { ...e, content: '' } : e)) : elements }
    : slide;

  // What the editor asks the surface about a pointer or mouse event: the element under it, and whether it is on the
  // slide (or on what an element has beyond it).
  useLayoutEffect(() => {
    if (!surfaceRef) return undefined;
    surfaceRef.current = { elementAt: elementIdAt, covers: (e) => frameRef.current.contains(e.target) };
    return () => { surfaceRef.current = null; };
  }, [surfaceRef]);

  // The interaction overlay sits above the slide, so a double-click on a text
  // field never reaches it. Hit-test through the overlay (briefly disabling its
  // own pointer events), and if the point lands on an editable field, focus it
  // and drop the caret where the user clicked — that starts an inline text edit.
  // A double press types: in the table's cell under the pointer, or in the text under it.
  function onDoublePress(e) {
    // While an input method composes, a double press is held like a press: it opens nothing else, so the final
    // text cannot land in another cell, box or slide text.
    if (holding()) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const id = elementIdAt(e);
    const el = id && baseElements.find((x) => x.id === id);
    if (onChangeElement && beginTyping(el, e)) return;
    focusTextAt(e.currentTarget, e.clientX, e.clientY);
  }
  function focusTextAt(overlay, clientX, clientY) {
    const prev = overlay.style.pointerEvents;
    // Hit-test AND read the caret range while the overlay is disabled, so both
    // resolve against the slide text beneath it (not the overlay itself). The
    // restore is in `finally` so a throwing DOM call can't leave the overlay
    // permanently disabled (which would kill all drag/marquee interaction).
    let text;
    try {
      overlay.style.pointerEvents = 'none';
      text = editableTextAt(clientX, clientY);
    } finally {
      overlay.style.pointerEvents = prev;
    }
    if (!text) return;
    typeInText(text);
    // Keep the overlay out of the way for the duration of the edit so the
    // pointer reaches the text — repositioning the caret, drag-selecting — and
    // restore it when the field blurs (the editing session ends).
    overlay.style.pointerEvents = 'none';
    text.field.addEventListener('blur', () => { overlay.style.pointerEvents = prev; }, { once: true });
  }

  return (
    <div className="slide-frame" ref={frameRef} style={frameStyle} inert={inert ? '' : undefined}>
      <ScaledSlide size={size}>
        {renderSlide(liveSlide, deckCtx)}
      </ScaledSlide>

      {/* Interaction overlay — drag empty space to marquee-select, click to deselect.
          With a draw tool active it becomes a drawing surface (crosshair). */}
      {/* `touch-action: none`: a finger on the slide drags, sweeps or taps, and a double tap is a double press (to
          type in a table or a text box); the browser neither pans nor zooms the page under it, which would cancel
          the drag. Two fingers zoom and pan the slide (usePinchZoom, on the area around it). */}
      <div className="elements-overlay" ref={overlayRef} style={{ position: 'absolute', inset: 0, cursor: drawTool ? 'crosshair' : undefined, touchAction: 'none' }}
        onPointerDownCapture={onPressOver}
        onPointerDown={startOnSlide} onDoubleClick={onDoublePress}>
        {elements.map((el) => {
          // Click/selection target is padded to a minimum (hitBox) so a thin rule
          // is grabbable and shows a visible outline. Only the click+outline pads:
          // the VISUAL (ElementsLayer), the resize handles below, and marquee
          // selection (`elementsInMarquee`) all use the element's true geometry —
          // marquee tests what visually intersects the sweep, padding is just for
          // acquiring a precise thin target by click.
          const hb = hitBox(el);
          return (
            <div
              key={el.id}
              data-el-id={el.id}
              className={`el-hit${selectedSet.has(el.id) ? ' selected' : ''}`}
              style={{
                position: 'absolute',
                left: hb.x * scale, top: hb.y * scale, width: hb.w * scale, height: hb.h * scale,
                // Match the rotated content so the outline and hit area sit on the
                // element (move is a screen translation, so the math is unchanged).
                ...rotStyle(el.rot),
                cursor: 'move',
                // In draw mode, let the pointer fall through to the overlay so a
                // sweep starting over an element still draws a new one.
                pointerEvents: drawTool ? 'none' : undefined,
                outline: selectedSet.has(el.id) ? `${SELECTION_PX}px solid ${SELECTION}` : '1px solid transparent',
              }}
              onPointerDown={(e) => startMove(e, el)}
            />
          );
        })}

        {/* The frame round the selection (one element's, turned with it, or a group's), with its handles and
            rotate knob. */}
        {frame && (
          <div
            style={{
              position: 'absolute',
              left: frame.x * scale, top: frame.y * scale,
              width: frame.w * scale, height: frame.h * scale,
              ...rotStyle(frame.rot),
              pointerEvents: 'none',
            }}
          >
            <TransformHandles w={frame.w * scale} h={frame.h * scale} onResize={frame.onResize} onRotate={frame.onRotate} />
          </div>
        )}

        {guides.map((g) => (
          <div
            key={g.axis}
            className="align-guide"
            style={{
              position: 'absolute',
              background: GUIDE,
              pointerEvents: 'none',
              ...(g.axis === 'v'
                ? { left: g.pos * scale, top: 0, width: 1, height: '100%' }
                : { top: g.pos * scale, left: 0, height: 1, width: '100%' }),
            }}
          />
        ))}

        {/* Live freehand preview while the pen draws (screen px = slide × scale);
            it commits to a `path` element on release. */}
        {penStroke && penStroke.length >= 2 && (
          <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', overflow: 'visible' }}>
            <polyline
              points={penStroke.map((p) => `${p.x * scale},${p.y * scale}`).join(' ')}
              fill="none" stroke={SELECTION} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"
            />
          </svg>
        )}

        {edited && <SlideField edited={edited} field={field} scale={scale} frame={frameRef.current} />}

        {marquee && (
          <div
            className="marquee-rect"
            style={{
              position: 'absolute',
              left: marquee.x * scale, top: marquee.y * scale, width: marquee.w * scale, height: marquee.h * scale,
              border: `1px solid ${SELECTION}`,
              background: SWEPT,
              pointerEvents: 'none',
            }}
          />
        )}
      </div>
    </div>
  );
}
