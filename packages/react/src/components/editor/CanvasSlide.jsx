import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { ScaledSlide } from '../ui/Primitives.jsx';
import { fontStack, lineSpacingOf, canRotate, canRotateTogether, moveElement, resizeElement, elementsInMarquee, rotateElement, hitBox, snap, snapDrawnBox, expandToGroups, resizeGroup, rotateGroup, selectionBounds, pathFromStroke } from '@stagecraft/core/lib/elements.js';
import { alignSnap } from '@stagecraft/core/lib/align.js';
import { readGeneralSettings } from '../../lib/generalSettings.js';
import { observeResize } from '../../ui/observeResize.js';
import { contentBoxOf, useLayoutSize } from '../../ui/layoutSize.jsx';
import { TABLE_STYLE, tableMetrics, tableRowCount, isTableData } from '@stagecraft/core/lib/tableData.js';
import { setTableCell } from '@stagecraft/core/lib/tableElement.js';

const HANDLE_CURSOR = {
  nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize',
  n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize',
};
const HANDLE_POS = {
  nw: [0, 0], n: [0.5, 0], ne: [1, 0],
  w: [0, 0.5], e: [1, 0.5],
  sw: [0, 1], s: [0.5, 1], se: [1, 1],
};
// Min slide-px between kept freehand points — a pen stroke decimates to this gap
// so a slow drag doesn't store one vertex per raw pointermove.
const PEN_MIN_GAP = 4;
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
          <div style={{ position: 'absolute', left: w / 2 - 0.5, top: -22, width: 1, height: 22, background: 'oklch(0.62 0.2 265)' }} />
          <div
            className="rotate-handle"
            style={{ position: 'absolute', left: w / 2 - 6, top: -28, width: 12, height: 12, borderRadius: '50%', border: '1.5px solid oklch(0.62 0.2 265)', background: 'white', cursor: 'grab', pointerEvents: 'auto' }}
            onPointerDown={onRotate}
          />
        </>
      )}
    </>
  );
}

// Normalize two sweep corners into a positive-size box — shared by the draw
// gesture's commit and the marquee/draw preview rectangle.
const boxFromCorners = (x1, y1, x2, y2) => ({
  x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1),
});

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

export default function CanvasSlide({ slide, deckCtx, renderSlide, zoom, fit = false, selectedIds = [], onSelectElement, onUpdateElements, onChangeElement, onKeyboardDone, editRef, onMarqueeSelect, drawTool = null, onDrawElement }) {
  // A gesture ends in a later event than the one that began it, and the deck may have changed in between (a
  // table cell committed by the same press). Its commit goes through the callback of the latest COMMITTED
  // render, which a host that checks revisions needs. That callback is the current slide's, so a gesture never
  // outlives its slide: see the effect on `slide.id` below.
  const commitElements = useRef(onUpdateElements);
  useLayoutEffect(() => { commitElements.current = onUpdateElements; });
  const frameRef = useRef(null);
  const [scale, setScale] = useState(0.5);
  const scaleRef = useRef(scale);
  scaleRef.current = scale;

  // Settings→General "Snap to grid" (AC-5.2), read ONCE per mount: the Settings
  // and editor views never coexist, so a toggle flip is picked up by the canvas
  // remount on the next view switch — no storage listener needed.
  const [{ snapToGrid }] = useState(readGeneralSettings);
  // With snapping off, grid 1 turns every snap() into plain integer rounding —
  // effectively the raw pointer geometry. undefined → the lib's 8px default.
  const geomGrid = snapToGrid ? undefined : 1;
  const geomOpts = { grid: geomGrid };
  // A draw commit is re-snapped by createElement (Editor forwards the opts to it
  // verbatim), so with snapping off the grid override must ride along in them.
  const drawOpts = (o) => (snapToGrid ? o : { ...o, grid: 1 });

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

  // Typing in a text box on the slide: { id, text } while its field is open (see beginTextEdit).
  const [textEdit, setTextEdit] = useState(null);
  const textFieldRef = useRef(null);
  // Live drag preview: a map id→element while dragging (commits once on pointer-up).
  const [drag, setDrag] = useState(null);
  // During a group ROTATE drag: {x1,y1,x2,y2,rot} — the pre-drag bbox + swept
  // angle, so the frame tilts rigidly instead of re-fitting to the rotated
  // children every frame (the wobble). Null for resize / move / idle.
  const [frameTilt, setFrameTilt] = useState(null);
  // Live marquee rectangle (slide coords) while rubber-band selecting on empty space.
  const [marquee, setMarquee] = useState(null);
  // Live freehand stroke (slide-coord points) while drawing with the pen tool.
  const [penStroke, setPenStroke] = useState(null);
  // Active alignment guide lines (slide coords) while dragging a single element.
  const [guides, setGuides] = useState([]);
  const dragCleanup = useRef(null);
  // A gesture belongs to the slide it began on. When the slide changes under a held pointer (a key, a thumbnail,
  // a host edit) it is abandoned, uncommitted: its targets are that slide's elements, and the commit callback is
  // now the new slide's. This also runs on unmount.
  const slideId = slide?.id;
  useEffect(() => () => {
    dragCleanup.current?.();
    setDrag(null); setFrameTilt(null); setMarquee(null); setPenStroke(null); setGuides([]);
  }, [slideId]);

  // Coerce + drop falsy entries at the source so every downstream use (drag map,
  // selection, hit boxes) gets real elements — matches the export's filtering and
  // guards against a malformed deck/MCP write ({} or a null entry).
  const baseElements = (Array.isArray(slide.elements) ? slide.elements : []).filter(Boolean);
  // Latest elements for the marquee's pointer-up (the deck can change mid-drag).
  const baseElementsRef = useRef(baseElements);
  baseElementsRef.current = baseElements;
  // Map a screen point to slide coords against a cached frame rect (px → 1920×1080).
  const toSlide = (rect, cx, cy) => {
    const s = scaleRef.current || 1;
    return { x: (cx - rect.left) / s, y: (cy - rect.top) / s };
  };

  const selectedSet = new Set(selectedIds);
  const elements = drag ? baseElements.map((e) => drag.get(e.id) || e) : baseElements;
  // While a text box is typed in, its own text gives way to the field over it, so it is not shown twice.
  const hidden = textEdit && textEdit.slideId === slide.id ? textEdit.id : null;
  const liveSlide = drag || hidden
    ? { ...slide, elements: hidden ? elements.map((e) => (e.id === hidden ? { ...e, content: '' } : e)) : elements }
    : slide;
  const selected = elements.filter((e) => selectedSet.has(e.id));
  // Resize handles only when exactly one element is selected.
  const resizeTarget = selected.length === 1 ? selected[0] : null;
  // Selection-frame box in screen px (only meaningful when there's a target).
  const fw = resizeTarget ? resizeTarget.w * scale : 0;
  const fh = resizeTarget ? resizeTarget.h * scale : 0;
  // A 2+ selection gets a group transform frame: an axis-aligned bbox whose
  // handles scale / rotate the whole selection as a unit (resizeGroup/rotateGroup).
  const groupBounds = !drawTool && selected.length >= 2 ? selectionBounds(selected) : null;
  // While rotating, draw the pre-drag bbox tilted by the swept angle (frameTilt)
  // so the frame stays rigid; otherwise the live axis-aligned bbox.
  const frameBox = frameTilt ?? groupBounds;
  const gw = frameBox ? (frameBox.x2 - frameBox.x1) * scale : 0;
  const gh = frameBox ? (frameBox.y2 - frameBox.y1) * scale : 0;
  // The marquee/draw preview rectangle (slide coords), normalized from its corners.
  const marqueeBox = marquee ? boxFromCorners(marquee.x1, marquee.y1, marquee.x2, marquee.y2) : null;

  // Drag `targets` (array): each pointermove maps the screen delta to slide
  // coords and applies `apply(el, dx, dy)`; commits once on pointer-up.
  // Typing on the slide: in a table's cell (TABLE-EL T2) or a text box. A field opens over the cell or the box
  // with its text, focused in the same event as the press that opens it, which is what lets a phone show its
  // keyboard. A draft belongs to its slide and element and remembers the text it started from: it is written
  // back only if it was typed in, only to that element on that slide, and (for a cell) only while the table has
  // the shape it had, so a slide or a table that changed underneath is never written over.
  const [cellEdit, setCellEdit] = useState(null); // { slideId, id, row, column, rows, columns, initial, text }
  const layoutSize = useLayoutSize();
  const cellFieldRef = useRef(null);
  const slideIdRef = useRef(slide.id);
  slideIdRef.current = slide.id;
  // An input method composing (Chinese, Japanese, …): a commit waits for the composition to end, with its text.
  const composing = useRef(false);
  const closeWhenComposed = useRef(null);
  // Set while a field is given up (Escape): giving focus back to the editor blurs the field, and that blur must
  // not write the draft it is giving up.
  const discarding = useRef(false);
  const cellOf = (el, clientX, clientY) => {
    const frame = frameRef.current?.getBoundingClientRect();
    if (!frame || !isTableData(el)) return null;
    const s = scaleRef.current || 1;
    const { rowH, colW } = tableMetrics(el);
    const clampTo = (n, max) => Math.min(max - 1, Math.max(0, Math.floor(n)));
    return {
      row: clampTo(((clientY - frame.top) / s - el.y) / rowH, tableRowCount(el)),
      column: clampTo(((clientX - frame.left) / s - el.x) / colW, el.columns.length),
    };
  };
  const cellText = (el, row, column) => (row === 0 ? el.columns[column] : el.rows[row - 1][column]);
  const cellDraft = (el, row, column) => {
    const text = cellText(el, row, column);
    return { slideId: slide.id, id: el.id, row, column, rows: tableRowCount(el), columns: el.columns.length, initial: text, text };
  };
  const focusField = (ref) => {
    const field = ref.current;
    field?.focus({ preventScroll: true });
    field?.select();
  };
  const openCell = (el, row, column) => {
    flushSync(() => setCellEdit(cellDraft(el, row, column)));
    focusField(cellFieldRef);
  };
  function beginCellEdit(el, clientX, clientY) {
    const cell = cellOf(el, clientX, clientY);
    if (cell) openCell(el, cell.row, cell.column);
  }
  function beginTextEdit(el) {
    const text = typeof el.content === 'string' ? el.content : '';
    flushSync(() => setTextEdit({ slideId: slide.id, id: el.id, initial: text, text }));
    focusField(textFieldRef);
  }
  // Enter or F2 on the selected table or text box (the editor's `edit.text` command) opens it from the keyboard.
  const editSelected = () => {
    const el = selected.length === 1 ? selected[0] : null;
    if (el?.type === 'table' && isTableData(el)) openCell(el, 0, 0);
    else if (el?.type === 'text') beginTextEdit(el);
  };
  useEffect(() => {
    if (!editRef) return undefined;
    editRef.current = editSelected;
    return () => { editRef.current = null; };
  });
  // The element a draft may still write to: the same one, on the slide it was opened on.
  const ownerOf = (edit) => (edit && edit.slideId === slideIdRef.current
    ? baseElementsRef.current.find((x) => x.id === edit.id) : null);
  const commitText = (edit, text = edit?.text) => {
    const el = ownerOf(edit);
    if (!el || el.type !== 'text' || text === edit.initial) return;
    onChangeElement?.({ ...el, content: text }, { isolated: true });
  };
  const commitCell = (edit, text = edit?.text) => {
    const el = ownerOf(edit);
    if (!el || !isTableData(el) || text === edit.initial) return;
    if (tableRowCount(el) !== edit.rows || el.columns.length !== edit.columns) return; // rows or columns moved: its cell is not where it was
    const next = setTableCell(el, edit.row, edit.column, text);
    if (next !== el) onChangeElement?.(next, { isolated: true });
  };
  // `keep` writes the draft back; while an input method is composing, closing waits for its final text.
  const closeText = (keep) => {
    if (discarding.current) return;
    if (keep && composing.current) { closeWhenComposed.current = textEdit; return; }
    if (keep) commitText(textEdit);
    setTextEdit(null);
  };
  const closeCell = (keep) => {
    if (discarding.current) return;
    if (keep && composing.current) { closeWhenComposed.current = cellEdit; return; }
    if (keep) commitCell(cellEdit);
    setCellEdit(null);
  };
  const compositionProps = (kind) => ({
    onCompositionStart: () => { composing.current = true; },
    onCompositionEnd: (e) => {
      composing.current = false;
      const pending = closeWhenComposed.current;
      closeWhenComposed.current = null;
      // Only the field that was composing when its close was asked for is written, with its final text (the
      // draft itself has moved on with every keystroke, so it is matched by what it edits, not by identity).
      const current = kind === 'cell' ? cellEdit : textEdit;
      const sameField = pending && current && pending.slideId === current.slideId && pending.id === current.id
        && pending.row === current.row && pending.column === current.column;
      if (!sameField) return;
      const text = e.currentTarget.value;
      if (kind === 'cell') { commitCell(current, text); setCellEdit(null); } else { commitText(current, text); setTextEdit(null); }
    },
  });
  // A press inside the field is the field's own (the caret, a selection): it neither starts a canvas gesture
  // nor reaches the slide text underneath.
  const keepPressInField = { onPointerDown: (e) => e.stopPropagation(), onDoubleClick: (e) => e.stopPropagation() };
  // Leaving the field from the keyboard (Escape, or past the last cell) gives focus back to the editor, so its
  // shortcuts and Enter work again.
  const doneFromKeyboard = () => {
    discarding.current = true;
    try { onKeyboardDone?.(); } finally { discarding.current = false; }
  };
  // Enter goes down a row, Tab across (wrapping to the next row), Shift+Tab back; past the end, typing stops.
  const stepCell = (by) => {
    const el = ownerOf(cellEdit);
    commitCell(cellEdit);
    if (!el || !isTableData(el)) { setCellEdit(null); doneFromKeyboard(); return; }
    const columns = el.columns.length;
    const at = by === 'down' ? cellEdit.row * columns + cellEdit.column + columns
      : cellEdit.row * columns + cellEdit.column + (by === 'next' ? 1 : -1);
    if (at < 0 || at >= tableRowCount(el) * columns) { setCellEdit(null); doneFromKeyboard(); return; }
    // The next cell reads its own text from the table as it was before this commit; that cell is not the one
    // just written, so its text is current.
    setCellEdit(cellDraft(el, Math.floor(at / columns), at % columns));
    requestAnimationFrame(() => cellFieldRef.current?.select());
  };
  function onCellKeyDown(e) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); stepCell('down'); }
    else if (e.key === 'Tab') { e.preventDefault(); stepCell(e.shiftKey ? 'previous' : 'next'); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeCell(false); doneFromKeyboard(); }
  }
  function onTextKeyDown(e) {
    if (e.key !== 'Escape' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    closeText(false);
    doneFromKeyboard();
  }
  // A press anywhere outside the open field closes it (keeping the typing). Safari on an iPhone leaves the focus
  // in a field when the press lands on something that cannot take focus (the canvas around the slide, a label),
  // so its blur cannot be relied on. Presses on the slide itself are the overlay's (it also holds a press while
  // an input method composes).
  const closeOutside = useRef(null);
  closeOutside.current = (target) => {
    const field = cellFieldRef.current || textFieldRef.current;
    if (!field || field.contains(target) || frameRef.current?.contains(target)) return;
    if (cellEdit) closeCell(true);
    if (textEdit) closeText(true);
  };
  const fieldOpen = Boolean(cellEdit || textEdit);
  useEffect(() => {
    if (!fieldOpen) return undefined;
    const onPress = (e) => closeOutside.current?.(e.target);
    document.addEventListener('pointerdown', onPress, true);
    return () => document.removeEventListener('pointerdown', onPress, true);
  }, [fieldOpen]);
  // A field that closes or changes (another cell, another box) takes its composition with it: one abandoned
  // without its end (its element removed meanwhile) must not hold back the next field's closing.
  const fieldKey = cellEdit ? `cell:${cellEdit.slideId}:${cellEdit.id}:${cellEdit.row}:${cellEdit.column}` : textEdit ? `text:${textEdit.slideId}:${textEdit.id}` : '';
  useEffect(() => {
    composing.current = false;
    closeWhenComposed.current = null;
  }, [fieldKey]);
  // Another slide, or the element gone: the field goes, keeping nothing it cannot place.
  const editedText = textEdit && textEdit.slideId === slide.id && baseElements.find((x) => x.id === textEdit.id && x.type === 'text');
  useEffect(() => { if (textEdit && !editedText) setTextEdit(null); }, [textEdit, editedText]);
  const editedTable = cellEdit && cellEdit.slideId === slide.id && baseElements.find((x) => x.id === cellEdit.id && x.type === 'table' && isTableData(x));
  useEffect(() => { if (cellEdit && !editedTable) setCellEdit(null); }, [cellEdit, editedTable]);

  function startDrag(e, targets, apply, onClick, snapOthers) {
    if (dragCleanup.current) return;
    e.stopPropagation();
    e.preventDefault();
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* unsupported */ }
    const startX = e.clientX, startY = e.clientY;
    const origin = new Map(targets.map((t) => [t.id, t]));
    // Snap to alignment guides only for a single-element move (snapOthers given).
    const snapping = snapOthers && targets.length === 1;
    let latest = new Map();
    // Ignore sub-threshold jitter so a click (which can emit a 0-delta
    // pointermove) isn't treated as a drag — important now that snapping can
    // nudge an element to a non-grid position, which would otherwise turn a
    // click near a guide into a spurious move-commit. (Matches marquee/rotate.)
    const swept = (cx, cy) => Math.abs(cx - startX) > 3 || Math.abs(cy - startY) > 3;
    // Map a screen position to the dragged elements' new geometry (+ any
    // alignment guides). Shared by move() and up() so the release position is
    // authoritative — a fast flick may emit no pointermove past the threshold.
    const computeAt = (cx, cy) => {
      const s = scaleRef.current || 1;
      const dx = (cx - startX) / s, dy = (cy - startY) / s;
      const map = new Map(targets.map((t) => [t.id, apply(t, dx, dy)]));
      if (snapping) {
        const id = targets[0].id;
        const m = map.get(id);
        const r = alignSnap(m, snapOthers);
        map.set(id, { ...m, x: r.x, y: r.y });
        return { map, guides: r.guides };
      }
      return { map, guides: [] };
    };
    function move(ev) {
      if (!swept(ev.clientX, ev.clientY)) return;
      const { map, guides } = computeAt(ev.clientX, ev.clientY);
      latest = map;
      setGuides(guides);
      setDrag(latest);
    }
    function removeListeners() {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      dragCleanup.current = null;
      setGuides([]); // clear guides when the gesture ends
    }
    // A canceled gesture (pointercancel never fires pointerup) discards the
    // drag — detach listeners and clear the preview so the lifecycle isn't stuck.
    function cancel() {
      removeListeners();
      setDrag(null);
    }
    function up(ev) {
      removeListeners();
      setDrag(null);
      // The release position is authoritative: a fast flick can deliver no
      // pointermove past the sweep threshold, leaving `latest` empty. Recompute
      // from the release coords when it swept (matches startRotate).
      if (swept(ev.clientX, ev.clientY)) latest = computeAt(ev.clientX, ev.clientY).map;
      // One atomic commit, carrying only elements whose geometry actually
      // changed. A click or a snap-back-to-origin gesture moves nothing, so it
      // commits nothing and is treated as a click instead.
      const moved = new Map();
      latest.forEach((el, id) => {
        const o = origin.get(id);
        if (!o || el.x !== o.x || el.y !== o.y || el.w !== o.w || el.h !== o.h) moved.set(id, el);
      });
      if (moved.size) commitElements.current?.(moved);
      else onClick?.(ev);
    }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    dragCleanup.current = removeListeners;
  }

  function startMove(e, el) {
    // Primary button only — a right-press belongs to the context menu (which
    // selects the element itself), not to a drag or a shift-toggle.
    if (e.button !== 0) return;
    const inSelection = selectedSet.has(el.id);
    const additive = !!e.shiftKey;
    // Select on pointer-down so a drag has the right targets. Shift-removing an
    // already-selected element is deferred to pointer-up (only when it's a click,
    // not a drag) so shift-dragging a selected element still moves the selection.
    if (!inSelection) onSelectElement?.(el.id, additive);
    // Drag the whole selection when the grabbed element is part of it. Otherwise
    // drag the grabbed element's GROUP (expandToGroups → just [el] if ungrouped),
    // so a group moves as a unit on the first drag — the pointer-down selection
    // above is async, so the targets can't read it yet. A shift-grab adds that set.
    const grabIds = new Set(expandToGroups(baseElements, [el.id]));
    const grabbed = baseElements.filter((x) => grabIds.has(x.id));
    const targets = inSelection ? selected : additive ? [...new Set([...selected, ...grabbed])] : grabbed;
    const typesIn = !additive && inSelection && selected.length === 1 && onChangeElement ? el.type : null;
    const onClick = additive && inSelection ? () => onSelectElement?.(el.id, true)
      : typesIn === 'table' ? (ev) => beginCellEdit(el, ev.clientX, ev.clientY)
        : typesIn === 'text' ? () => beginTextEdit(el) : undefined;
    // Snap a lone dragged element against the others (and the slide edges/centre).
    // The Settings toggle reads "8px grid with smart guides", so snapToGrid=false
    // disables the alignment guides along with the grid.
    const snapOthers = snapToGrid && targets.length === 1 ? baseElements.filter((x) => x.id !== targets[0].id) : null;
    startDrag(e, targets, (t, dx, dy) => moveElement(t, dx, dy, geomOpts), onClick, snapOthers);
  }
  function startResize(e, el, handle) {
    startDrag(e, [el], (t, dx, dy) => resizeElement(t, handle, dx, dy, geomOpts));
  }

  // Rotate the single selected element: the handle drags around the element's
  // center, with `rot` derived from the pointer angle (commits on pointer-up).
  function startRotate(e, el) {
    if (dragCleanup.current) return;
    if (e.button !== 0) return;
    const frame = frameRef.current;
    if (!frame) return;
    e.stopPropagation();
    e.preventDefault();
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* unsupported */ }
    const rect = frame.getBoundingClientRect();
    const startX = e.clientX, startY = e.clientY;
    // A real drag past a screen-pixel threshold — a click on the handle must not
    // rotate (it would otherwise snap the element to the handle's angle).
    const swept = (cx, cy) => Math.abs(cx - startX) > 3 || Math.abs(cy - startY) > 3;
    function move(ev) {
      if (!swept(ev.clientX, ev.clientY)) return;
      const p = toSlide(rect, ev.clientX, ev.clientY);
      setDrag(new Map([[el.id, rotateElement(el, p.x, p.y)]]));
    }
    function removeListeners() {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      dragCleanup.current = null;
    }
    function up(ev) {
      removeListeners();
      setDrag(null);
      if (!swept(ev.clientX, ev.clientY)) return; // a click, not a rotation
      // The release position is authoritative (a fast flick may deliver no
      // pointermove). Commit only when the angle actually changed — a missing
      // rot means the default 0°, so normalize before comparing.
      const p = toSlide(rect, ev.clientX, ev.clientY);
      const rotated = rotateElement(el, p.x, p.y);
      if (rotated.rot !== (el.rot ?? 0)) commitElements.current?.(new Map([[el.id, rotated]]));
    }
    function cancel() { removeListeners(); setDrag(null); }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    dragCleanup.current = removeListeners;
  }

  // Only the selected elements out of a full transformed array (for preview/commit).
  function selectedMap(next) {
    return new Map(next.filter((el) => el && selectedSet.has(el.id)).map((el) => [el.id, el]));
  }
  // Shared pointer scaffold for the group bbox handles: tracks the drag in slide
  // space, previews via setDrag, commits the CHANGED selection on pointer-up.
  // `computeMap` (current slide point, start slide point) → Map<id, transformed
  // el>; `origin` is the pre-drag geometry, used to drop no-op writes (as startDrag does).
  // `previewFrame` (optional, same args) → the frame's own {x1,y1,x2,y2,rot} for a
  // rigid preview (rotate uses it; resize leaves it null → axis-aligned recompute).
  function beginGroupDrag(e, computeMap, origin, previewFrame) {
    if (dragCleanup.current || e.button !== 0) return;
    const frame = frameRef.current;
    if (!frame) return;
    e.stopPropagation();
    e.preventDefault();
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* unsupported */ }
    const rect = frame.getBoundingClientRect();
    const startX = e.clientX, startY = e.clientY;
    const start = toSlide(rect, startX, startY);
    const swept = (cx, cy) => Math.abs(cx - startX) > 3 || Math.abs(cy - startY) > 3;
    let latest = null, hasSwept = false; // committed on pointer-up only once a real drag has swept
    function move(ev) {
      if (!swept(ev.clientX, ev.clientY)) return;
      hasSwept = true;
      const p = toSlide(rect, ev.clientX, ev.clientY);
      latest = computeMap(p, start);
      setDrag(latest);
      if (previewFrame) setFrameTilt(previewFrame(p, start));
    }
    function removeListeners() {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      dragCleanup.current = null;
      setFrameTilt(null); // the tilt is transient — back to the axis-aligned bbox when the gesture ends
    }
    function up(ev) {
      removeListeners();
      setDrag(null);
      const releaseHasCoords = Number.isFinite(ev.clientX) && Number.isFinite(ev.clientY);
      // A real gesture either swept during the drag or releases past the threshold
      // (a no-move flick); a pure click / sub-threshold tremor never commits.
      if (!hasSwept && !(releaseHasCoords && swept(ev.clientX, ev.clientY))) return;
      // Recompute from the release when it carries coords — so "drag out then back
      // to start" recomputes to a no-op the origin filter drops; a coordless flick
      // keeps the last previewed transform.
      if (releaseHasCoords) latest = computeMap(toSlide(rect, ev.clientX, ev.clientY), start);
      if (!latest) return;
      // Commit only elements whose geometry actually changed — a swept-but-net-
      // zero drag (or a snap-back) shouldn't write the deck / push an undo entry.
      const moved = new Map();
      latest.forEach((el, id) => {
        const o = origin?.get(id);
        // Normalize rot (a zero-delta rotation stamps rot:0 on an unrotated
        // element — 0 == "no rot", not a change), like the single-element path.
        if (!o || el.x !== o.x || el.y !== o.y || el.w !== o.w || el.h !== o.h || (el.rot ?? 0) !== (o.rot ?? 0)) moved.set(id, el);
      });
      if (moved.size) commitElements.current?.(moved);
    }
    function cancel() { removeListeners(); setDrag(null); }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    dragCleanup.current = removeListeners;
  }
  // Group resize: the slide-space drag delta scales every selected child from
  // the edge opposite the dragged handle (resizeGroup operates on the bbox).
  function startGroupResize(e, handle) {
    const base = baseElements, ids = selectedIds;
    beginGroupDrag(e, (p, start) => selectedMap(resizeGroup(base, ids, handle, p.x - start.x, p.y - start.y)), selectedMap(base));
  }
  // Group rotate: the angle the pointer sweeps about the bbox centre becomes the
  // delta applied to every selected child (orbit + own rot) via rotateGroup. The
  // frame tilts rigidly by the same delta around the pre-drag bbox `b`.
  function startGroupRotate(e) {
    const base = baseElements, ids = selectedIds;
    const b = selectionBounds(selected), center = [b.cx, b.cy];
    const deltaAt = (p, start) =>
      (Math.atan2(p.y - center[1], p.x - center[0]) - Math.atan2(start.y - center[1], start.x - center[0])) * 180 / Math.PI;
    beginGroupDrag(
      e,
      (p, start) => selectedMap(rotateGroup(base, ids, deltaAt(p, start), center)),
      selectedMap(base),
      (p, start) => ({ ...b, rot: deltaAt(p, start) }),
    );
  }

  // The interaction overlay sits above the slide, so a double-click on a text
  // field never reaches it. Hit-test through the overlay (briefly disabling its
  // own pointer events), and if the point lands on an editable field, focus it
  // and drop the caret where the user clicked — that starts an inline text edit.
  // A double press types: in the table's cell under the pointer, or in the text under it.
  function onDoublePress(e) {
    // While an input method composes, a double press is held like a press: it opens nothing else, so the final
    // text cannot land in another cell, box or slide text.
    if (composing.current && (cellEdit || textEdit)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const id = e.target.closest?.('[data-el-id]')?.getAttribute('data-el-id');
    const el = id && baseElementsRef.current.find((x) => x.id === id);
    if (el?.type === 'table' && onChangeElement) {
      beginCellEdit(el, e.clientX, e.clientY);
      return;
    }
    if (el?.type === 'text' && onChangeElement) {
      beginTextEdit(el);
      return;
    }
    focusTextUnder(e);
  }
  function focusTextUnder(e) {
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

  // Pen tool: capture a freehand stroke (raw slide-coord points) and commit it as
  // a `path` element on release (pathFromStroke → box + normalized points). A live
  // polyline preview tracks the stroke; a click / sub-threshold tremor draws
  // nothing, matching the other draw gestures.
  function startPen(e) {
    if (dragCleanup.current || e.button !== 0) return;
    const frame = frameRef.current;
    if (!frame) return;
    e.preventDefault();
    e.stopPropagation();
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* unsupported */ }
    const rect = frame.getBoundingClientRect();
    const startX = e.clientX, startY = e.clientY;
    const swept = (cx, cy) => Math.abs(cx - startX) > 3 || Math.abs(cy - startY) > 3;
    const pts = [toSlide(rect, startX, startY)];
    let hasSwept = false;
    // Decimate: keep a point only once it's PEN_MIN_GAP slide-px from the last kept
    // one, so a slow stroke doesn't store a vertex per raw pointermove (which would
    // bloat the polyline + custGeom export and churn the per-move preview).
    const farEnough = (p) => {
      const last = pts[pts.length - 1];
      const dx = p.x - last.x, dy = p.y - last.y;
      return dx * dx + dy * dy >= PEN_MIN_GAP * PEN_MIN_GAP; // squared compare — no per-pointermove sqrt
    };
    setPenStroke([...pts]);
    function move(ev) {
      if (swept(ev.clientX, ev.clientY)) hasSwept = true;
      const p = toSlide(rect, ev.clientX, ev.clientY);
      if (!farEnough(p)) return;
      pts.push(p);
      setPenStroke([...pts]);
    }
    function removeListeners() {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      dragCleanup.current = null;
      setPenStroke(null);
    }
    function up(ev) {
      removeListeners();
      if (!hasSwept && !swept(ev.clientX, ev.clientY)) return; // a click — draws nothing
      const p = toSlide(rect, ev.clientX, ev.clientY); // the release is authoritative (a no-move flick)
      if (farEnough(p)) pts.push(p);
      if (pts.length < 2) return; // nothing past the start survived decimation — draw nothing
      onDrawElement?.('path', drawOpts(pathFromStroke(pts.map((q) => [q.x, q.y]))));
    }
    function cancel() { removeListeners(); }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    dragCleanup.current = removeListeners;
  }

  // Draw a new element: with a draw tool active, a sweep on the canvas defines
  // the element's box; a click (no sweep) drops a default-size one at the point.
  // Reuses the marquee rectangle as the live preview; commits via onDrawElement.
  function startDraw(e, type) {
    const frame = frameRef.current;
    if (!frame) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = frame.getBoundingClientRect();
    const startX = e.clientX, startY = e.clientY;
    const start = toSlide(rect, startX, startY);
    const swept = (cx, cy) => Math.abs(cx - startX) > 3 || Math.abs(cy - startY) > 3;
    function move(ev) {
      if (!swept(ev.clientX, ev.clientY)) return;
      const p = toSlide(rect, ev.clientX, ev.clientY);
      setMarquee({ x1: start.x, y1: start.y, x2: p.x, y2: p.y });
    }
    function removeListeners() {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      dragCleanup.current = null;
      setMarquee(null);
    }
    function up(ev) {
      removeListeners();
      // The release position is authoritative (a fast flick may emit no move).
      if (swept(ev.clientX, ev.clientY)) {
        const p = toSlide(rect, ev.clientX, ev.clientY);
        // Grid-snap + per-type floor the drawn box (snapDrawnBox), so a draw
        // aligns like move/resize and an on-axis sweep can't make a degenerate one.
        onDrawElement?.(type, drawOpts(snapDrawnBox(type, boxFromCorners(start.x, start.y, p.x, p.y), geomOpts)));
      } else {
        onDrawElement?.(type, drawOpts({ x: snap(start.x, geomGrid), y: snap(start.y, geomGrid) })); // click → factory default size
      }
    }
    function cancel() { removeListeners(); }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    dragCleanup.current = removeListeners;
  }

  // Rubber-band selection: a drag on empty canvas sweeps a rectangle and selects
  // the elements it overlaps on pointer-up. A click (no drag) deselects.
  function startMarquee(e) {
    if (dragCleanup.current) return;
    // Primary button only — let right/middle clicks through to the context menu.
    if (e.button !== 0) return;
    // A draw tool turns the empty-canvas sweep into element creation instead. The
    // pen captures a freehand polyline; the shape tools sweep a box.
    if (drawTool === 'pen') return startPen(e);
    if (drawTool) return startDraw(e, drawTool);
    const frame = frameRef.current;
    if (!frame) { onSelectElement?.(null); return; }
    e.preventDefault();
    e.stopPropagation();
    // A finger has no double press to spare (a phone would zoom), so on touch a tap on the slide's own text puts
    // the caret there, as a double press does with a mouse.
    const overlay = e.currentTarget;
    const touch = e.pointerType === 'touch';
    // The slide canvas is a fixed, non-scrolling scaled viewport, so the frame
    // rect is stable for the gesture — cache it once (no per-move layout read).
    const rect = frame.getBoundingClientRect();
    const startX = e.clientX, startY = e.clientY;
    const additive = !!e.shiftKey; // hold Shift to ADD the sweep to the current selection
    const start = toSlide(rect, startX, startY);
    // Sweep past a screen-pixel threshold (zoom-independent), not a jittery click.
    const swept = (cx, cy) => Math.abs(cx - startX) > 3 || Math.abs(cy - startY) > 3;
    function move(ev) {
      if (!swept(ev.clientX, ev.clientY)) return;
      const p = toSlide(rect, ev.clientX, ev.clientY);
      setMarquee({ x1: start.x, y1: start.y, x2: p.x, y2: p.y });
    }
    function removeListeners() {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      dragCleanup.current = null;
    }
    function up(ev) {
      removeListeners();
      setMarquee(null);
      // The release position is authoritative — a fast flick may deliver no
      // pointermove at the release point. A real sweep selects the overlapped
      // (live) elements (Shift adds them to the current selection; a plain sweep
      // replaces it); a bare click deselects, but a Shift-click keeps the selection.
      if (swept(ev.clientX, ev.clientY)) {
        const p = toSlide(rect, ev.clientX, ev.clientY);
        const hit = elementsInMarquee(baseElementsRef.current, start.x, start.y, p.x, p.y);
        onMarqueeSelect?.(additive ? [...new Set([...(selectedIds || []), ...hit])] : hit);
      } else if (!additive) {
        onSelectElement?.(null);
        if (touch) focusTextAt(overlay, ev.clientX, ev.clientY);
      }
    }
    function cancel() { removeListeners(); setMarquee(null); }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    dragCleanup.current = removeListeners;
  }

  return (
    <div className="slide-frame" ref={frameRef} style={{ width: fit ? (fitWidth ?? '100%') : `${Math.min(92, zoom)}%`, aspectRatio: '16/9' }}>
      <ScaledSlide>
        {renderSlide(liveSlide, deckCtx)}
      </ScaledSlide>

      {/* Interaction overlay — drag empty space to marquee-select, click to deselect.
          With a draw tool active it becomes a drawing surface (crosshair). */}
      {/* `touch-action: manipulation`: a double tap on the slide is a double press (to type in a table or a text
          box), not the browser zooming the page. */}
      <div className="elements-overlay" style={{ position: 'absolute', inset: 0, cursor: drawTool ? 'crosshair' : undefined, touchAction: 'manipulation' }}
        onPointerDownCapture={(e) => {
          const inField = e.target === cellFieldRef.current || e.target === textFieldRef.current;
          if (inField) return;
          // While an input method composes, a press elsewhere only asks the field to close when the composition
          // ends: it opens nothing and selects nothing, so the final text cannot land in another cell.
          if (composing.current && (cellEdit || textEdit)) {
            e.preventDefault();
            e.stopPropagation();
          }
          if (cellEdit) closeCell(true);
          if (textEdit) closeText(true);
        }}
        onPointerDown={startMarquee} onDoubleClick={onDoublePress}>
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
                outline: selectedSet.has(el.id) ? '1.5px solid oklch(0.62 0.2 265)' : '1px solid transparent',
              }}
              onPointerDown={(e) => startMove(e, el)}
            />
          );
        })}

        {/* Selection frame: positioned at the element box and rotated with it,
            so the resize handles and rotate knob sit on the rotated element's
            edges. Handles/knob are placed relative to the box (px within it). */}
        {resizeTarget && !drawTool && (
          <div
            style={{
              position: 'absolute',
              left: resizeTarget.x * scale, top: resizeTarget.y * scale,
              width: fw, height: fh,
              ...rotStyle(resizeTarget.rot),
              pointerEvents: 'none',
            }}
          >
            <TransformHandles w={fw} h={fh} onResize={(h, e) => startResize(e, resizeTarget, h)} onRotate={canRotate(resizeTarget) ? (e) => startRotate(e, resizeTarget) : null} />
          </div>
        )}

        {/* Group transform frame around a 2+ selection. Its handles scale
            (startGroupResize) and the knob rotates (startGroupRotate) the whole
            selection as a unit. Normally axis-aligned (children rotate
            individually); during a rotate drag it tilts rigidly via frameTilt. */}
        {groupBounds && (
          <div
            style={{
              position: 'absolute',
              left: frameBox.x1 * scale, top: frameBox.y1 * scale,
              width: gw, height: gh,
              ...rotStyle(frameTilt?.rot),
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
              fill="none" stroke="oklch(0.62 0.2 265)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"
            />
          </svg>
        )}

        {editedText && (() => {
          // With a mouse the field takes the box's place with its own type, scaled: the text is typed where it
          // shows. On a phone layout or a touch screen that type is too small to read or type in, so the field is
          // a 16 px card over the box (below 16 px a phone zooms the page).
          const coarse = layoutSize.size === 'compact' || layoutSize.short
            || (typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches));
          const frameW = frameRef.current?.clientWidth ?? 0;
          const frameH = frameRef.current?.clientHeight ?? 0;
          const width = coarse ? Math.min(frameW, Math.max(editedText.w * scale, 160)) : editedText.w * scale;
          const height = coarse ? Math.min(frameH, Math.max(editedText.h * scale, 64)) : editedText.h * scale;
          // A finger-sized card is kept inside the slide on both axes; with a mouse the field is the box itself.
          const left = coarse ? Math.max(0, Math.min(editedText.x * scale, frameW - width)) : editedText.x * scale;
          const top = coarse ? Math.max(0, Math.min(editedText.y * scale, frameH - height)) : editedText.y * scale;
          const type = coarse
            ? { fontSize: 16, color: TABLE_STYLE.ink, background: 'white', padding: 8, boxShadow: '0 4px 12px rgba(0,0,0,0.18)' }
            : {
              fontSize: (editedText.fontSize ?? 48) * scale,
              fontWeight: editedText.bold ? 700 : 500,
              fontStyle: editedText.italic ? 'italic' : 'normal',
              textAlign: editedText.align || 'left',
              color: editedText.color || 'var(--ink)',
              lineHeight: lineSpacingOf(editedText),
              background: 'transparent',
              padding: 0,
            };
          return (
            <textarea
              ref={textFieldRef}
              className="text-box-field"
              aria-label="Text box"
              value={textEdit.text}
              onChange={(e) => setTextEdit({ ...textEdit, text: e.target.value })}
              onKeyDown={onTextKeyDown}
              onBlur={() => closeText(true)}
              {...compositionProps('text')}
              {...keepPressInField}
              style={{
                position: 'absolute',
                left, top, width, height,
                ...(coarse ? null : rotStyle(editedText.rot)),
                fontFamily: fontStack(editedText.fontFamily),
                border: 'none',
                outline: '2px solid oklch(0.62 0.2 265)',
                borderRadius: 2,
                resize: 'none',
                overflow: 'hidden',
                zIndex: 3,
                ...type,
              }}
            />
          );
        })()}

        {editedTable && (() => {
          const { rowH, colW, fontSize, padX } = tableMetrics(editedTable);
          // On a phone layout or a touch screen the field is at least big enough to type in and 16 px, below which a
          // phone zooms the page; with a mouse on a desktop it sits exactly on the cell, at the cell's own size.
          const coarse = layoutSize.size === 'compact' || layoutSize.short
            || (typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches));
          const frameW = frameRef.current?.clientWidth ?? 0;
          const frameH = frameRef.current?.clientHeight ?? 0;
          const width = Math.min(frameW, Math.max(colW * scale, coarse ? 140 : 0));
          const height = Math.min(frameH, Math.max(rowH * scale, coarse ? 40 : 0));
          const left = Math.max(0, Math.min((editedTable.x + cellEdit.column * colW) * scale, frameW - width));
          const top = Math.max(0, Math.min((editedTable.y + cellEdit.row * rowH) * scale, frameH - height));
          return (
            <input
              ref={cellFieldRef}
              className="table-cell-field"
              aria-label={`Cell, row ${cellEdit.row + 1}, column ${cellEdit.column + 1}`}
              value={cellEdit.text}
              onChange={(e) => setCellEdit({ ...cellEdit, text: e.target.value })}
              onKeyDown={onCellKeyDown}
              onBlur={() => closeCell(true)}
              {...compositionProps('cell')}
              {...keepPressInField}
              style={{
                position: 'absolute',
                left, top, width, height,
                padding: `0 ${Math.max(4, padX * scale)}px`,
                fontSize: Math.max(fontSize * scale, coarse ? 16 : 0),
                fontWeight: cellEdit.row === 0 ? TABLE_STYLE.headerWeight : TABLE_STYLE.bodyWeight,
                fontFamily: 'inherit',
                color: TABLE_STYLE.ink,
                background: cellEdit.row === 0 ? TABLE_STYLE.headerFill : TABLE_STYLE.bodyFill,
                border: 'none',
                outline: '2px solid oklch(0.62 0.2 265)',
                borderRadius: 2,
                boxShadow: '0 4px 12px rgba(0,0,0,0.18)',
                zIndex: 3,
              }}
            />
          );
        })()}

        {marqueeBox && (
          <div
            className="marquee-rect"
            style={{
              position: 'absolute',
              left: marqueeBox.x * scale, top: marqueeBox.y * scale, width: marqueeBox.w * scale, height: marqueeBox.h * scale,
              border: '1px solid oklch(0.62 0.2 265)',
              background: 'oklch(0.62 0.2 265 / 0.12)',
              pointerEvents: 'none',
            }}
          />
        )}
      </div>
    </div>
  );
}
