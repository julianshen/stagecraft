import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { ScaledSlide } from '../ui/Primitives.jsx';
import { textTypeStyle, canRotate, canRotateTogether, hitBox } from '@stagecraft/core/lib/elements.js';
import { useSlideGestures } from '../../hooks/useSlideGestures.js';
import { observeResize } from '../../ui/observeResize.js';
import { contentBoxOf, useLayoutSize } from '../../ui/layoutSize.jsx';
import { TABLE_STYLE, tableMetrics, tableRowCount, isTableData } from '@stagecraft/core/lib/tableData.js';
import { getTableCell, setTableCell } from '@stagecraft/core/lib/tableElement.js';

const HANDLE_CURSOR = {
  nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize',
  n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize',
};
const HANDLE_POS = {
  nw: [0, 0], n: [0.5, 0], ne: [1, 0],
  w: [0, 0.5], e: [1, 0.5],
  sw: [0, 1], s: [0.5, 1], se: [1, 1],
};
// The selection's colour: frames, handles, the marquee and the field typing on the slide.
const SELECTION = 'oklch(0.62 0.2 265)';
// The lift of a field typing on the slide off what it covers.
const FIELD_SHADOW = '0 4px 12px rgba(0,0,0,0.18)';
// Screen px kept free around a fitted slide (both sides together), so its shadow and edge are seen.
const FIT_MARGIN = 16;
// Rotate a box about its centre — shared by the hit-box outline and the
// selection frame so both track the rotated content identically (one source of
// truth for the transform + origin).
const rotStyle = (rot) => (rot ? { transform: `rotate(${rot}deg)`, transformOrigin: 'center' } : null);

// The 8 resize handles + rotate knob inside a selection frame (one element or a
// group). The enclosing frame positions/rotates the box; this fills it.
// onResize(handle, event) and onRotate(event) wire the gesture to either the
// single-element (resizeElement/rotateElement) or group (resizeGroup/rotateGroup) path.
// Without `onRotate` there is no knob (see canRotate).
function TransformHandles({ w, h, onResize, onRotate }) {
  return (
    <>
      {Object.entries(HANDLE_POS).map(([hk, [fx, fy]]) => (
        <div
          key={hk}
          className="sel-handle box-border"
          data-handle={hk}
          style={{ position: 'absolute', left: w * fx - 4, top: h * fy - 4, cursor: HANDLE_CURSOR[hk], pointerEvents: 'auto' }}
          onPointerDown={(e) => onResize(hk, e)}
        />
      ))}
      {onRotate && (
        <>
          {/* stem from the top-center handle up to the rotate knob */}
          <div style={{ position: 'absolute', left: w / 2 - 0.5, top: -22, width: 1, height: 22, background: SELECTION }} />
          <div
            className="rotate-handle"
            style={{ position: 'absolute', left: w / 2 - 6, top: -28, width: 12, height: 12, borderRadius: '50%', border: `1.5px solid ${SELECTION}`, background: 'white', cursor: 'grab', pointerEvents: 'auto' }}
            onPointerDown={onRotate}
          />
        </>
      )}
    </>
  );
}

// A caret Range at a viewport point, across browsers: Chrome/Safari expose
// caretRangeFromPoint; Firefox exposes caretPositionFromPoint instead.
function caretRangeAt(x, y) {
  if (document.caretRangeFromPoint) return document.caretRangeFromPoint(x, y);
  const pos = document.caretPositionFromPoint?.(x, y);
  if (pos) {
    const r = document.createRange();
    r.setStart(pos.offsetNode, pos.offset);
    r.collapse(true);
    return r;
  }
  return null;
}

// The frame's size. Fit sizes it to the room (times `magnify` once zoomed past fit); otherwise it is `zoom` % of
// the area's width. Up to the width of the area the frame is also capped to the area, as it always was; zoomed
// past that it is its full size and the area scrolls (usePinchZoom keeps the zoom's focus in view).
function frameStyle(fit, fitWidth, zoom, magnify) {
  const past = fit ? magnify > 1 : zoom > 92;
  const width = fit ? (fitWidth == null ? '100%' : fitWidth * magnify) : `${zoom}%`;
  return { width, aspectRatio: '16/9', ...(past && { maxWidth: 'none', maxHeight: 'none' }) };
}

export default function CanvasSlide({ slide, deckCtx, renderSlide, zoom, fit = false, selectedIds = [], onSelectElement, onUpdateElements, onChangeElement, onKeyboardDone, editRef, gestureRef, onMarqueeSelect, drawTool = null, onDrawElement, magnify = 1 }) {
  const frameRef = useRef(null);
  const overlayRef = useRef(null);
  const [scale, setScale] = useState(0.5);

  useEffect(() => {
    function update() {
      const el = frameRef.current;
      if (!el) return;
      setScale(el.getBoundingClientRect().width / 1920);
    }
    update();
    return observeResize(frameRef.current, update);
  }, []);

  // `fit`: the whole slide in the room it has, whichever of width and height runs out first. A percentage width
  // (the zoom below) follows only the width, so a short, wide area would cut the slide off.
  const [fitWidth, setFitWidth] = useState(null);
  useLayoutEffect(() => {
    const area = fit ? frameRef.current?.parentElement : null;
    if (!area) { setFitWidth(null); return undefined; }
    const measure = () => {
      const room = contentBoxOf(area);
      if (room.width > 0 && room.height > 0) setFitWidth(Math.max(0, Math.floor(Math.min(room.width - FIT_MARGIN, (room.height - FIT_MARGIN) * 16 / 9))));
    };
    measure();
    return observeResize(area, measure);
  }, [fit]);

  // Typing on the slide (see beginTyping): the open field's draft, or null.
  const [fieldEdit, setFieldEdit] = useState(null); // { kind: 'cell' | 'text', slideId, id, initial, row?, column?, rows?, columns? }
  const fieldRef = useRef(null);
  // Coerce + drop falsy entries at the source so every downstream use (drag map,
  // selection, hit boxes) gets real elements — matches the export's filtering and
  // guards against a malformed deck/MCP write ({} or a null entry).
  const baseElements = (Array.isArray(slide.elements) ? slide.elements : []).filter(Boolean);
  // Latest elements for the marquee's pointer-up (the deck can change mid-drag).
  const baseElementsRef = useRef(baseElements);
  baseElementsRef.current = baseElements;
  // The element the open field types in, while it is on this slide and still of its kind.
  const edited = fieldEdit && fieldEdit.slideId === slide.id
    ? baseElements.find((x) => x.id === fieldEdit.id && (fieldEdit.kind === 'text' ? x.type === 'text' : x.type === 'table' && isTableData(x)))
    : null;
  const {
    elements, live, selected, selectedSet, single, groupBox, guides, marquee, penStroke,
    startMove, startResize, startRotate, startGroupResize, startGroupRotate, startOnSlide, abort, toSlide,
  } = useSlideGestures({
    frameRef, scale, slideId: slide.id, baseElements, selectedIds, drawTool,
    onSelectElement, onMarqueeSelect, onUpdateElements, onDrawElement,
    // A press on the selected table or text box, like a double press, types in it.
    onTypeIn: onChangeElement ? beginTyping : undefined,
    // A finger has no double press to spare (a phone would zoom), so on touch a tap on the slide's own text puts
    // the caret there, as a double press does with a mouse.
    onTapSlide: (e) => focusTextAt(overlayRef.current, e.clientX, e.clientY),
  });
  // A second finger landing (a pinch, see usePinchZoom) ends the gesture the first one began, uncommitted.
  useEffect(() => {
    if (!gestureRef) return undefined;
    gestureRef.current = { abort };
    return () => { gestureRef.current = null; };
  }, [gestureRef, abort]);
  // While a text box is typed in, its own text gives way to the field over it, so it is not shown twice.
  const hidden = edited?.type === 'text' ? edited.id : null;
  const liveSlide = live || hidden
    ? { ...slide, elements: hidden ? elements.map((e) => (e.id === hidden ? { ...e, content: '' } : e)) : elements }
    : slide;
  // Selection-frame box in screen px (only meaningful when there's a target).
  const fw = single ? single.w * scale : 0;
  const fh = single ? single.h * scale : 0;
  const gw = groupBox ? (groupBox.x2 - groupBox.x1) * scale : 0;
  const gh = groupBox ? (groupBox.y2 - groupBox.y1) * scale : 0;

  // Typing on the slide: in a table's cell (TABLE-EL T2) or a text box. A field opens over the cell or the box
  // with its text, focused in the same event as the press that opens it, which is what lets a phone show its
  // keyboard. A draft belongs to its slide and element and remembers the text it started from: it is written
  // back only if it was typed in, only to that element on that slide, and (for a cell) only while the table has
  // the shape it had, so a slide or a table that changed underneath is never written over. The typing itself
  // lives in the field, so a keystroke redraws the field alone, not the slide.
  const layoutSize = useLayoutSize();
  const slideIdRef = useRef(slide.id);
  slideIdRef.current = slide.id;
  // An input method composing (Chinese, Japanese, …): a commit waits for the composition to end, with its text.
  const composing = useRef(false);
  const closeWhenComposed = useRef(null);
  // Set while a field is given up (Escape): giving focus back to the editor blurs the field, and that blur must
  // not write the draft it is giving up.
  const discarding = useRef(false);
  // The field's text as it was set when it opened: a field may store text differently (an <input> drops line
  // breaks), and a draft nobody typed in is never written back.
  const untouched = useRef(null);
  const cellOf = (el, clientX, clientY) => {
    if (!frameRef.current) return null;
    const at = toSlide(clientX, clientY);
    const { rowH, colW } = tableMetrics(el);
    const clampTo = (n, max) => Math.min(max - 1, Math.max(0, Math.floor(n)));
    return {
      row: clampTo((at.y - el.y) / rowH, tableRowCount(el)),
      column: clampTo((at.x - el.x) / colW, el.columns.length),
    };
  };
  const cellDraft = (el, row, column) => ({
    kind: 'cell', slideId: slide.id, id: el.id, row, column, rows: tableRowCount(el), columns: el.columns.length, initial: getTableCell(el, row, column),
  });
  // What a draft edits: the same key is the same field.
  const keyOf = (edit) => (edit ? `${edit.kind}:${edit.slideId}:${edit.id}:${edit.row ?? ''}:${edit.column ?? ''}` : '');
  const fieldKey = keyOf(fieldEdit);
  // A field that opens or moves on (another cell) starts from its draft's text.
  useLayoutEffect(() => {
    if (!fieldEdit || !fieldRef.current) return;
    fieldRef.current.value = fieldEdit.initial;
    untouched.current = fieldRef.current.value;
  }, [fieldEdit]);
  const openField = (draft) => {
    flushSync(() => setFieldEdit(draft));
    fieldRef.current?.focus({ preventScroll: true });
    fieldRef.current?.select();
  };
  // Typing starts in a table (in the cell under `point`, or its first cell) or a text box. False for an element
  // that cannot be typed in on the slide.
  function beginTyping(el, point) {
    if (el?.type === 'table') {
      if (!isTableData(el)) return true;
      const cell = point ? cellOf(el, point.clientX, point.clientY) : { row: 0, column: 0 };
      if (cell) openField(cellDraft(el, cell.row, cell.column));
      return true;
    }
    if (el?.type !== 'text') return false;
    openField({ kind: 'text', slideId: slide.id, id: el.id, initial: typeof el.content === 'string' ? el.content : '' });
    return true;
  }
  // Enter or F2 on the selected table or text box (the editor's `edit.text` command) opens it from the keyboard.
  const editSelected = () => { if (single) beginTyping(single); };
  useEffect(() => {
    if (!editRef) return undefined;
    editRef.current = editSelected;
    return () => { editRef.current = null; };
  });
  // Writes a draft's text to the element it was opened on, if that element is still on the slide it was opened
  // on and the text was typed in.
  const commit = (edit, text) => {
    const el = edit && edit.slideId === slideIdRef.current ? baseElementsRef.current.find((x) => x.id === edit.id) : null;
    if (!el || typeof text !== 'string' || text === edit.initial || text === untouched.current) return;
    if (edit.kind === 'text') {
      if (el.type === 'text') onChangeElement?.({ ...el, content: text }, { isolated: true });
      return;
    }
    if (!isTableData(el) || tableRowCount(el) !== edit.rows || el.columns.length !== edit.columns) return; // rows or columns moved: its cell is not where it was
    const next = setTableCell(el, edit.row, edit.column, text);
    if (next !== el) onChangeElement?.(next, { isolated: true });
  };
  // `keep` writes the draft back; while an input method is composing, closing waits for its final text.
  const close = (keep) => {
    if (discarding.current) return;
    if (keep && composing.current) { closeWhenComposed.current = fieldEdit; return; }
    if (keep) commit(fieldEdit, fieldRef.current?.value);
    setFieldEdit(null);
  };
  const compositionProps = {
    onCompositionStart: () => { composing.current = true; },
    onCompositionEnd: (e) => {
      composing.current = false;
      const pending = closeWhenComposed.current;
      closeWhenComposed.current = null;
      // Only the field that was composing when its close was asked for is written, with its final text.
      if (!pending || keyOf(pending) !== fieldKey) return;
      commit(fieldEdit, e.currentTarget.value);
      setFieldEdit(null);
    },
  };
  // A press inside the field is the field's own (the caret, a selection): it neither starts a canvas gesture
  // nor reaches the slide text underneath. So is its menu (a right-click or a long press: Cut, Copy, Paste,
  // spelling), which the canvas's own menu would replace and close the field with.
  const keepPressInField = {
    onPointerDown: (e) => e.stopPropagation(),
    onDoubleClick: (e) => e.stopPropagation(),
    onContextMenu: (e) => e.stopPropagation(),
  };
  // Leaving the field from the keyboard (Escape, or past the last cell) gives focus back to the editor, so its
  // shortcuts and Enter work again.
  const doneFromKeyboard = () => {
    discarding.current = true;
    try { onKeyboardDone?.(); } finally { discarding.current = false; }
  };
  const stopTyping = () => { setFieldEdit(null); doneFromKeyboard(); };
  // Enter goes down a row, Tab across (wrapping to the next row), Shift+Tab back; past the end, typing stops.
  const stepCell = (by) => {
    const el = edited;
    commit(fieldEdit, fieldRef.current?.value);
    if (!el) { stopTyping(); return; }
    const columns = el.columns.length;
    const at = fieldEdit.row * columns + fieldEdit.column + (by === 'down' ? columns : by === 'next' ? 1 : -1);
    if (at < 0 || at >= tableRowCount(el) * columns) { stopTyping(); return; }
    // The next cell reads its own text from the table as it was before this commit; that cell is not the one
    // just written, so its text is current.
    setFieldEdit(cellDraft(el, Math.floor(at / columns), at % columns));
    requestAnimationFrame(() => fieldRef.current?.select());
  };
  function onFieldKeyDown(e) {
    // Safari ends a composition before the keydown that confirms it, and that keydown is not marked composing;
    // its keyCode, 229, says the input method had it.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(false);
      doneFromKeyboard();
    } else if (fieldEdit.kind === 'cell' && e.key === 'Enter') { e.preventDefault(); stepCell('down'); }
    else if (fieldEdit.kind === 'cell' && e.key === 'Tab') { e.preventDefault(); stepCell(e.shiftKey ? 'previous' : 'next'); }
  }
  // A press anywhere outside the open field closes it (keeping the typing). Safari on an iPhone leaves the focus
  // in a field when the press lands on something that cannot take focus (the canvas around the slide, a label),
  // so its blur cannot be relied on. Presses on the slide itself are the overlay's (it also holds a press while
  // an input method composes).
  const closeOutside = useRef(null);
  closeOutside.current = (target) => {
    const field = fieldRef.current;
    if (!field || field.contains(target) || frameRef.current?.contains(target)) return;
    close(true);
  };
  const fieldOpen = Boolean(fieldEdit);
  useEffect(() => {
    if (!fieldOpen) return undefined;
    const onPress = (e) => closeOutside.current?.(e.target);
    document.addEventListener('pointerdown', onPress, true);
    return () => document.removeEventListener('pointerdown', onPress, true);
  }, [fieldOpen]);
  // A field that closes or changes (another cell, another box) takes its composition with it: one abandoned
  // without its end (its element removed meanwhile) must not hold back the next field's closing.
  useEffect(() => {
    composing.current = false;
    closeWhenComposed.current = null;
  }, [fieldKey]);
  // Another slide, or the element gone: the field goes, keeping nothing it cannot place.
  useEffect(() => { if (fieldEdit && !edited) setFieldEdit(null); }, [fieldEdit, edited]);

  // The interaction overlay sits above the slide, so a double-click on a text
  // field never reaches it. Hit-test through the overlay (briefly disabling its
  // own pointer events), and if the point lands on an editable field, focus it
  // and drop the caret where the user clicked — that starts an inline text edit.
  // A double press types: in the table's cell under the pointer, or in the text under it.
  function onDoublePress(e) {
    // While an input method composes, a double press is held like a press: it opens nothing else, so the final
    // text cannot land in another cell, box or slide text.
    if (composing.current && fieldEdit) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const id = e.target.closest?.('[data-el-id]')?.getAttribute('data-el-id');
    const el = id && baseElementsRef.current.find((x) => x.id === id);
    if (onChangeElement && beginTyping(el, e)) return;
    focusTextAt(e.currentTarget, e.clientX, e.clientY);
  }
  function focusTextAt(overlay, clientX, clientY) {
    const prev = overlay.style.pointerEvents;
    // Hit-test AND read the caret range while the overlay is disabled, so both
    // resolve against the slide text beneath it (not the overlay itself). The
    // restore is in `finally` so a throwing DOM call can't leave the overlay
    // permanently disabled (which would kill all drag/marquee interaction).
    let hit, range;
    try {
      overlay.style.pointerEvents = 'none';
      hit = document.elementFromPoint?.(clientX, clientY);
      range = caretRangeAt(clientX, clientY);
    } finally {
      overlay.style.pointerEvents = prev;
    }
    // Our inline fields always render contenteditable="true" (EditableText sets
    // `contentEditable`), so match that exactly — precise and testable, vs
    // isContentEditable which jsdom doesn't compute.
    const field = hit?.closest?.('[contenteditable="true"]');
    if (!field) return;
    field.focus();
    // Keep the overlay out of the way for the duration of the edit so the
    // pointer reaches the text — repositioning the caret, drag-selecting — and
    // restore it when the field blurs (the editing session ends).
    overlay.style.pointerEvents = 'none';
    field.addEventListener('blur', () => { overlay.style.pointerEvents = prev; }, { once: true });
    const sel = document.getSelection?.();
    if (!sel) return;
    sel.removeAllRanges();
    if (range && field.contains(range.startContainer)) {
      sel.addRange(range); // caret where the user clicked
    } else {
      // Click landed off the text node (padding/edge) — caret at the field's end.
      const end = document.createRange();
      end.selectNodeContents(field);
      end.collapse(false);
      sel.addRange(end);
    }
  }

  return (
    <div className="slide-frame" ref={frameRef} style={frameStyle(fit, fitWidth, zoom, magnify)}>
      <ScaledSlide>
        {renderSlide(liveSlide, deckCtx)}
      </ScaledSlide>

      {/* Interaction overlay — drag empty space to marquee-select, click to deselect.
          With a draw tool active it becomes a drawing surface (crosshair). */}
      {/* `touch-action: none`: a finger on the slide drags, sweeps or taps, and a double tap is a double press (to
          type in a table or a text box); the browser neither pans nor zooms the page under it, which would cancel
          the drag. Two fingers zoom and pan the slide (usePinchZoom, on the area around it). */}
      <div className="elements-overlay" ref={overlayRef} style={{ position: 'absolute', inset: 0, cursor: drawTool ? 'crosshair' : undefined, touchAction: 'none' }}
        onPointerDownCapture={(e) => {
          if (!fieldEdit || e.target === fieldRef.current) return;
          // While an input method composes, a press elsewhere only asks the field to close when the composition
          // ends: it opens nothing and selects nothing, so the final text cannot land in another cell.
          if (composing.current) {
            e.preventDefault();
            e.stopPropagation();
          }
          close(true);
        }}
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
                outline: selectedSet.has(el.id) ? `1.5px solid ${SELECTION}` : '1px solid transparent',
              }}
              onPointerDown={(e) => startMove(e, el)}
            />
          );
        })}

        {/* Selection frame: positioned at the element box and rotated with it,
            so the resize handles and rotate knob sit on the rotated element's
            edges. Handles/knob are placed relative to the box (px within it). */}
        {single && !drawTool && (
          <div
            style={{
              position: 'absolute',
              left: single.x * scale, top: single.y * scale,
              width: fw, height: fh,
              ...rotStyle(single.rot),
              pointerEvents: 'none',
            }}
          >
            <TransformHandles w={fw} h={fh} onResize={(h, e) => startResize(e, single, h)} onRotate={canRotate(single) ? (e) => startRotate(e, single) : null} />
          </div>
        )}

        {/* Group transform frame around a 2+ selection. Its handles scale
            (startGroupResize) and the knob rotates (startGroupRotate) the whole
            selection as a unit. Normally axis-aligned (children rotate
            individually); during a rotate drag it tilts rigidly (its box has a `rot`). */}
        {groupBox && (
          <div
            style={{
              position: 'absolute',
              left: groupBox.x1 * scale, top: groupBox.y1 * scale,
              width: gw, height: gh,
              ...rotStyle(groupBox.rot),
              pointerEvents: 'none',
            }}
          >
            <TransformHandles w={gw} h={gh} onResize={(h, e) => startGroupResize(e, h)} onRotate={canRotateTogether(selected) ? startGroupRotate : null} />
          </div>
        )}

        {guides.map((g) => (
          <div
            key={g.axis}
            className="align-guide"
            style={{
              position: 'absolute',
              background: 'oklch(0.62 0.2 25)',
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

        {edited && (() => {
          // With a mouse the field sits exactly on the box or the cell, at its own type, scaled: the text is typed
          // where it shows. On a phone layout or a touch screen that type is too small to read or type in, so the
          // field is a 16 px card over it (below 16 px a phone zooms the page), big enough to type in and kept
          // inside the slide.
          const coarse = layoutSize.size === 'compact' || layoutSize.short
            || (typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches));
          const frameW = frameRef.current?.clientWidth ?? 0;
          const frameH = frameRef.current?.clientHeight ?? 0;
          const insideFrame = (left, top, width, height) => {
            const w = Math.min(frameW, width);
            const h = Math.min(frameH, height);
            return { left: Math.max(0, Math.min(left, frameW - w)), top: Math.max(0, Math.min(top, frameH - h)), width: w, height: h };
          };
          const field = {
            ref: fieldRef,
            onKeyDown: onFieldKeyDown,
            onBlur: () => close(true),
            ...compositionProps,
            ...keepPressInField,
          };
          const chrome = { position: 'absolute', border: 'none', outline: `2px solid ${SELECTION}`, borderRadius: 2, zIndex: 3 };
          if (fieldEdit.kind === 'text') {
            const t = textTypeStyle(edited);
            const style = coarse
              ? {
                ...insideFrame(edited.x * scale, edited.y * scale, Math.max(edited.w * scale, 160), Math.max(edited.h * scale, 64)),
                fontFamily: t.fontFamily, fontSize: 16, color: TABLE_STYLE.ink, background: 'white', padding: 8, boxShadow: FIELD_SHADOW,
              }
              : {
                left: edited.x * scale, top: edited.y * scale, width: edited.w * scale, height: edited.h * scale,
                ...rotStyle(edited.rot), ...t, fontSize: t.fontSize * scale,
                ...(t.letterSpacing != null && { letterSpacing: t.letterSpacing * scale }), background: 'transparent', padding: 0,
              };
            return <textarea {...field} className="text-box-field" aria-label="Text box" style={{ ...chrome, resize: 'none', overflow: 'hidden', ...style }} />;
          }
          const { rowH, colW, fontSize, padX } = tableMetrics(edited);
          const { row, column } = fieldEdit;
          return (
            <input
              {...field}
              className="table-cell-field"
              aria-label={`Cell, row ${row + 1}, column ${column + 1}`}
              style={{
                ...chrome,
                ...insideFrame((edited.x + column * colW) * scale, (edited.y + row * rowH) * scale, Math.max(colW * scale, coarse ? 140 : 0), Math.max(rowH * scale, coarse ? 40 : 0)),
                padding: `0 ${Math.max(4, padX * scale)}px`,
                fontSize: Math.max(fontSize * scale, coarse ? 16 : 0),
                fontWeight: row === 0 ? TABLE_STYLE.headerWeight : TABLE_STYLE.bodyWeight,
                fontFamily: 'inherit',
                color: TABLE_STYLE.ink,
                background: row === 0 ? TABLE_STYLE.headerFill : TABLE_STYLE.bodyFill,
                boxShadow: FIELD_SHADOW,
              }}
            />
          );
        })()}

        {marquee && (
          <div
            className="marquee-rect"
            style={{
              position: 'absolute',
              left: marquee.x * scale, top: marquee.y * scale, width: marquee.w * scale, height: marquee.h * scale,
              border: `1px solid ${SELECTION}`,
              background: 'oklch(0.62 0.2 265 / 0.12)',
              pointerEvents: 'none',
            }}
          />
        )}
      </div>
    </div>
  );
}
