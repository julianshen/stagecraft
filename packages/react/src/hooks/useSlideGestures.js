import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { geometryOf, canRotate, canRotateTogether, moveElement, resizeElement, elementsInMarquee, rotateElement, snap, snapDrawnBox, expandToGroups, resizeGroup, rotateGroup, selectionBounds, pathFromStroke } from '@stagecraft/core/lib/elements.js';
import { alignSnap } from '@stagecraft/core/lib/align.js';
import { readGeneralSettings } from '../lib/generalSettings.js';
import { shallowEqual } from '../lib/shallowEqual.js';

// Min slide-px between kept freehand points — a pen stroke decimates to this gap
// so a slow drag doesn't store one vertex per raw pointermove (which would bloat
// the polyline + custGeom export and churn the per-move preview).
const PEN_MIN_GAP = 4;
// Screen px a pointer may wander before its press is a drag. Screen, so it is the same at every zoom.
const TREMOR = 3;
const NONE = Object.freeze([]);
const DEGREES = 180 / Math.PI;

// Normalize two sweep corners into a positive-size box.
const boxFromCorners = (a, b) => ({
  x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y),
});

const byId = (els) => new Map(els.map((el) => [el.id, el]));
// The elements of `next` whose geometry differs from where it started. A missing `rot` is 0.
const placeOf = (el) => ({ ...geometryOf(el), rot: el.rot ?? 0 });
const changed = (next, origin) => new Map([...next].filter(([id, el]) => !shallowEqual(placeOf(el), placeOf(origin.get(id)))));
const boundsOf = (els) => {
  const { x1, y1, x2, y2 } = selectionBounds(els);
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
};

/**
 * The box the frame of `selected` goes round, { x, y, w, h, rot? }, or null: one element's own, turned with it, or an
 * axis-aligned one round several, by their boxes as if not turned.
 */
export function frameBox(selected) {
  if (selected.length > 1) return boundsOf(selected);
  if (!selected.length) return null;
  const [{ x, y, w, h, rot }] = selected;
  return { x, y, w, h, rot };
}

// A gesture follows the pointer that began it: another pointer's moves and releases are not its own (a second
// finger, a mouse while a finger is down). Another pointer pressed anywhere while it runs (on the slide, its
// toolbar, the Fit button) ends it uncommitted, before that press does anything else: `interrupt`.
function followPointer(pointerId, { move, up, cancel, interrupt }) {
  const own = (handler) => (ev) => { if (ev.pointerId === pointerId) handler(ev); };
  const listeners = [['pointermove', own(move)], ['pointerup', own(up)], ['pointercancel', own(cancel)]];
  const other = (ev) => { if (ev.pointerId !== pointerId) interrupt(ev); };
  listeners.forEach(([type, handler]) => window.addEventListener(type, handler));
  window.addEventListener('pointerdown', other, true);
  return () => {
    listeners.forEach(([type, handler]) => window.removeEventListener(type, handler));
    window.removeEventListener('pointerdown', other, true);
  };
}

/**
 * The pointer gestures of the slide being edited: move, resize, rotate, the same for a group, marquee, shape
 * drawing and the pen. It draws nothing: a surface (CanvasSlide's HTML, the canvas stage) starts a gesture with the
 * pointerdown it got, React's or the browser's, and draws what comes back, all in slide px.
 *
 * A gesture previews in state and commits once, on release: an `onUpdateElements` Map of the elements that changed,
 * or an `onDrawElement`. `frameRef` is the element the slide fills and `scale` its screen px per slide px;
 * `size` is the slide's (slideDims), 1920 × 1080 if not given.
 * `onTypeIn(el, event)`: the only selected element was pressed, not dragged. `onTapSlide(event)`: the slide was
 * pressed by a finger where no element is. `gestureRef` is given `{ abort }`, to end a running gesture uncommitted.
 */
export function useSlideGestures({
  frameRef, scale, size: bounds, slide, selectedIds, drawTool = null, gestureRef,
  onSelectElement, onMarqueeSelect, onUpdateElements, onDrawElement, onTypeIn, onTapSlide,
}) {
  // A gesture ends in a later event than the one that began it, and the deck may have changed in between (a
  // table cell committed by the same press). Its commit goes through the callback of the latest COMMITTED
  // render, which a host that checks revisions needs. That callback is the current slide's, so a gesture never
  // outlives its slide: see the effect on `slide.id` below.
  const commitElements = useRef(onUpdateElements);
  useLayoutEffect(() => { commitElements.current = onUpdateElements; });
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  // Coerce + drop falsy entries at the source so every downstream use (drag map,
  // selection, hit boxes) gets real elements — matches the export's filtering and
  // guards against a malformed deck/MCP write ({} or a null entry).
  const baseElements = (Array.isArray(slide.elements) ? slide.elements : []).filter(Boolean);
  // Latest elements for the marquee's pointer-up (the deck can change mid-drag).
  const baseElementsRef = useRef(baseElements);
  baseElementsRef.current = baseElements;

  // Settings→General "Snap to grid" (AC-5.2), read ONCE per mount: the Settings
  // and editor views never coexist, so a toggle flip is picked up by the canvas
  // remount on the next view switch — no storage listener needed.
  const [{ snapToGrid }] = useState(readGeneralSettings);
  // With snapping off, grid 1 turns every snap() into plain integer rounding —
  // effectively the raw pointer geometry. undefined → the lib's 8px default.
  const grid = snapToGrid ? undefined : 1;
  // A draw commit is re-snapped by createElement (Editor forwards the opts to it
  // verbatim), so with snapping off the grid override must ride along in them.
  const drawOpts = (o) => (snapToGrid ? o : { ...o, grid: 1 });

  // What the running gesture has made of the slide, or null: { map (id → element), guides?, tilt? } of a move, resize
  // or rotation, { marquee } the box swept by the marquee or a draw tool, or { penStroke } the pen's points.
  // `tilt` is the group's box as it was, turned by the swept angle, so the frame turns rigidly instead of
  // re-fitting to the rotated children every frame (the wobble).
  const [preview, setPreview] = useState(null);

  // Ends the running gesture, uncommitted, and clears its preview. Null when none runs.
  const running = useRef(null);
  const abort = useCallback(() => running.current?.(), []);
  // A gesture belongs to the slide it began on. When the slide changes under a held pointer (a key, a thumbnail,
  // a host edit) it is abandoned, uncommitted: its targets are that slide's elements, and the commit callback is
  // now the new slide's. This also runs on unmount.
  useEffect(() => abort, [slide.id, abort]);
  // A second finger landing (a pinch, see usePinchZoom) ends the gesture the first one began.
  useEffect(() => {
    if (!gestureRef) return undefined;
    gestureRef.current = { abort };
    return () => { gestureRef.current = null; };
  }, [gestureRef, abort]);

  const selectedSet = new Set(selectedIds);
  const elements = preview?.map ? baseElements.map((el) => preview.map.get(el.id) || el) : baseElements;
  const selected = elements.filter((el) => selectedSet.has(el.id));
  const single = selected.length === 1 ? selected[0] : null;

  const toSlide = (clientX, clientY, rect = frameRef.current.getBoundingClientRect()) => {
    const s = scaleRef.current || 1;
    return { x: (clientX - rect.left) / s, y: (clientY - rect.top) / s };
  };

  // The scaffold every gesture shares. `onMove` and `onRelease` get where the pointer is: its slide point (x, y),
  // the one it was pressed at (`start`), the slide distance covered (dx, dy), whether it is past the tremor now
  // (`away`) and has been at all (`swept`), so a click, which can emit a pointermove of 0, is no drag, and whether
  // the event had a position (`known`). The release position is authoritative: a fast flick may emit no pointermove
  // past the tremor.
  function begin(e, { onMove, onRelease, onInterrupt }) {
    // Primary button only: a right press belongs to the context menu.
    if (running.current || e.button !== 0 || !frameRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* unsupported */ }
    // The slide does not scroll during a gesture, so the frame is measured once.
    const rect = frameRef.current.getBoundingClientRect();
    const { clientX, clientY } = e;
    const start = toSlide(clientX, clientY, rect);
    let swept = false;
    const where = (ev) => {
      const sx = ev.clientX - clientX, sy = ev.clientY - clientY;
      const s = scaleRef.current || 1;
      const away = Math.abs(sx) > TREMOR || Math.abs(sy) > TREMOR;
      swept ||= away;
      return { ...toSlide(ev.clientX, ev.clientY, rect), start, dx: sx / s, dy: sy / s, away, swept, known: Number.isFinite(sx) && Number.isFinite(sy) };
    };
    const end = () => {
      stopFollowing();
      running.current = null;
      setPreview(null);
    };
    const stopFollowing = followPointer(e.pointerId, {
      move: (ev) => onMove(where(ev)),
      up: (ev) => { end(); onRelease(where(ev), ev); },
      cancel: end,
      interrupt: () => { end(); onInterrupt?.(); },
    });
    running.current = end;
  }

  // Drags `targets` to what `at` makes of them: { map (id → element), guides?, tilt? }. Commits, in one update, the
  // elements whose geometry changed, so a snap-back writes nothing and is a click (`onClick`). `settle` says where a
  // pointer released near its start leaves them, given the last preview: there, unless it says otherwise.
  function transform(e, targets, at, { onClick, onInterrupt, settle = (_, latest) => latest } = {}) {
    let latest = null;
    begin(e, {
      onMove(p) {
        if (!p.away) return;
        const next = at(p);
        latest = next.map;
        setPreview(next);
      },
      onRelease(p, ev) {
        const map = p.away ? at(p).map : settle(p, latest);
        const moved = map && changed(map, byId(targets));
        if (moved?.size) commitElements.current?.(moved);
        else onClick?.(ev);
      },
      onInterrupt,
    });
  }

  // A press on an element. A draw tool draws over it.
  function startMove(e, el) {
    if (drawTool) { startOnSlide(e); return; }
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
    // Snap a lone dragged element against the others (and the slide edges/centre).
    // The Settings toggle reads "8px grid with smart guides", so snapToGrid=false
    // disables the alignment guides along with the grid.
    const others = snapToGrid && targets.length === 1 ? baseElements.filter((x) => x.id !== targets[0].id) : null;
    // A second pointer ends the move before it began (a pinch over this element): the press's selection goes too.
    const before = selectedIds;
    transform(e, targets, ({ dx, dy }) => {
      const moved = targets.map((t) => moveElement(t, dx, dy, { grid, bounds }));
      if (!others) return { map: byId(moved) };
      const { x, y, guides: lines } = alignSnap(moved[0], others, { bounds });
      return { map: byId([{ ...moved[0], x, y }]), guides: lines };
    }, {
      onClick: !inSelection ? undefined
        : additive ? () => onSelectElement?.(el.id, true)
          : selected.length === 1 ? (ev) => onTypeIn?.(el, ev) : undefined,
      onInterrupt: inSelection ? undefined : () => onMarqueeSelect?.(before),
    });
  }

  const startResize = (e, el, handle) => transform(e, [el], ({ dx, dy }) => ({ map: byId([resizeElement(el, handle, dx, dy, { grid, bounds })]) }));

  // The knob goes round the element's centre: `rot` is the pointer's angle. Released where it was pressed it is a
  // click, wherever it has been: the element would otherwise snap to the knob's own angle.
  const startRotate = (e, el) => transform(e, [el], ({ x, y }) => ({ map: byId([rotateElement(el, x, y)]) }), { settle: () => null });

  // The group's gestures follow the pointer all the way back, so a drag out and back to the start commits nothing.
  // A release without coordinates keeps the last preview.
  function transformGroup(e, at) {
    transform(e, selected, at, { settle: (p, latest) => (p.swept && p.known ? at(p).map : latest) });
  }
  const selectedOf = (els) => byId(els.filter((el) => selectedSet.has(el.id)));
  // The drag scales every selected child from the edge opposite the handle.
  const startGroupResize = (e, handle) => transformGroup(e, ({ dx, dy }) => ({ map: selectedOf(resizeGroup(baseElements, selectedIds, handle, dx, dy)) }));
  // The angle the pointer sweeps about the bbox centre is the delta every selected child turns by (orbit + own rot),
  // and the frame with them.
  function startGroupRotate(e) {
    const box = boundsOf(selected);
    const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    const angle = (p) => Math.atan2(p.y - cy, p.x - cx) * DEGREES;
    transformGroup(e, (p) => {
      const rot = angle(p) - angle(p.start);
      return { map: selectedOf(rotateGroup(baseElements, selectedIds, rot, [cx, cy])), tilt: { ...box, rot } };
    });
  }

  // Freehand: the stroke becomes a `path` (pathFromStroke → box + normalized points). A click draws nothing.
  function startPen(e) {
    const points = [];
    // Keeps a point far enough from the last (squared compare — no per-pointermove sqrt).
    const add = ({ x, y, start }) => {
      if (!points.length) points.push(start);
      const last = points[points.length - 1];
      const dx = x - last.x, dy = y - last.y;
      if (dx * dx + dy * dy >= PEN_MIN_GAP * PEN_MIN_GAP) points.push({ x, y });
    };
    begin(e, {
      onMove(p) {
        const kept = points.length || 1; // the start is always kept
        add(p);
        if (points.length > kept) setPreview({ penStroke: [...points] });
      },
      onRelease(p) {
        if (!p.swept) return;
        add(p);
        if (points.length < 2) return; // nothing past the start survived decimation — draw nothing
        onDrawElement?.('path', drawOpts(pathFromStroke(points.map((q) => [q.x, q.y]))));
      },
    });
  }

  const sweep = (p) => { if (p.away) setPreview({ marquee: boxFromCorners(p.start, p) }); };

  // A sweep defines the new element's box, grid-snapped and floored per type (snapDrawnBox) so a draw aligns like
  // move/resize and an on-axis sweep can't make a degenerate one; a click drops a default-size one at the point.
  function startDraw(e, type) {
    begin(e, {
      onMove: sweep,
      onRelease(p) {
        onDrawElement?.(type, drawOpts(p.away
          ? snapDrawnBox(type, boxFromCorners(p.start, p), { grid })
          : { x: snap(p.start.x, grid), y: snap(p.start.y, grid) }));
      },
    });
  }

  // A press on the slide where no element is: the active draw tool's, or a marquee. The marquee selects the elements
  // it overlaps on release (Shift adds them to the selection); a click deselects, but a Shift-click keeps it.
  function startOnSlide(e) {
    if (drawTool === 'pen') { startPen(e); return; }
    if (drawTool) { startDraw(e, drawTool); return; }
    const additive = !!e.shiftKey;
    const touch = e.pointerType === 'touch';
    begin(e, {
      onMove: sweep,
      onRelease(p, ev) {
        if (p.away) {
          const hit = elementsInMarquee(baseElementsRef.current, p.start.x, p.start.y, p.x, p.y);
          onMarqueeSelect?.(additive ? [...new Set([...selectedSet, ...hit])] : hit);
        } else if (!additive) {
          onSelectElement?.(null);
          if (touch) onTapSlide?.(ev);
        }
      },
    });
  }

  // The frame round the selection. Several elements' handles scale and turn them as a unit. None while drawing.
  let frame = null;
  if (!drawTool && single) {
    frame = {
      ...frameBox(selected),
      onResize: (e, handle) => startResize(e, single, handle),
      onRotate: canRotate(single) ? (e) => startRotate(e, single) : null,
    };
  } else if (!drawTool && selected.length) {
    frame = {
      ...(preview?.tilt ?? frameBox(selected)),
      onResize: startGroupResize,
      onRotate: canRotateTogether(selected) ? startGroupRotate : null,
    };
  }

  return {
    // `baseElements` are the slide's, `elements` as the gesture has them so far (`live`); `single` is the only selected
    // element. `frame`: { x, y, w, h, rot, onResize(event, handle), onRotate(event) or null }, or null.
    baseElements, elements, live: Boolean(preview?.map), selectedSet, single, frame,
    guides: preview?.guides ?? NONE, marquee: preview?.marquee ?? null, penStroke: preview?.penStroke ?? null,
    startMove, startOnSlide, toSlide,
  };
}
