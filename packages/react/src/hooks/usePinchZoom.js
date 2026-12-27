import { useEffect, useLayoutEffect, useRef } from 'react';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const middle = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * Zoom and pan a scrolling slide area with two fingers, and zoom it with a trackpad pinch (a wheel event with
 * `ctrlKey`, which is how browsers report one).
 *
 * `area` is the scroll container and `frame` the zoomed content inside it. `value` is the zoom in whatever unit
 * the caller keeps (a factor of fit, a percentage), changed multiplicatively and kept within [min, max]. The point
 * of the slide under the fingers (or the pointer) stays under them: the scroll is corrected after the new size is
 * laid out. A second finger landing calls `onGestureStart` first, so a one-finger gesture already under way (a
 * drag, a marquee) is ended without committing, and the press is kept from the slide.
 *
 * A double tap on the area around the slide (not on it, where a double tap types) calls `onDoubleTapAround`. What is on
 * it is what is in `frame`, unless `onSlide(event)` says otherwise.
 *
 * The area has `touch-action: none` (set by the caller), so the browser neither pans nor zooms the page there and
 * delivers every finger as pointer events.
 */
export function usePinchZoom({ area, frame, value, onChange, min, max, onGestureStart, onDoubleTapAround, onSlide = (e) => frame.current?.contains(e.target), enabled = true }) {
  const latest = useRef({});
  latest.current = { value, onChange, min, max, onGestureStart, onDoubleTapAround, onSlide };
  // Where the slide must sit once the next size is laid out: a point of the slide as fractions of its box, and
  // the screen point it belongs under.
  const anchor = useRef(null);
  // The zoom last asked for and not yet drawn. Two moves can land before React draws (Chromium reports one sample
  // of two moving fingers as two pointermoves), so the second must replace the first even when it asks for the
  // zoom on screen: the last request wins.
  const wanted = useRef(null);

  const place = () => {
    const target = anchor.current;
    const node = area.current;
    const content = frame.current;
    if (!target || !node || !content) return;
    const r = content.getBoundingClientRect();
    node.scrollLeft += r.left + target.fx * r.width - target.x;
    node.scrollTop += r.top + target.fy * r.height - target.y;
  };
  useLayoutEffect(() => {
    place();
    anchor.current = null;
    wanted.current = null;
  }, [value]);

  useEffect(() => {
    const node = area.current;
    if (!enabled || !node) return undefined;
    const touches = new Map();
    let pinch = null;
    // A tap on the area around the slide, and the one before it, for the double tap.
    let tap = null;
    let lastTap = null;

    const anchorAt = (point) => {
      const r = frame.current?.getBoundingClientRect();
      if (!r || !r.width || !r.height) return null;
      return { fx: (point.x - r.left) / r.width, fy: (point.y - r.top) / r.height };
    };
    // Zoom to `next` keeping the slide point `at` under the screen point `to`.
    const zoomTo = (next, at, to) => {
      const { value: now, onChange: set, min: lo, max: hi } = latest.current;
      const v = clamp(next, lo, hi);
      anchor.current = { ...at, ...to };
      if (v !== (wanted.current ?? now)) {
        wanted.current = v;
        set(v);
      }
      // Already drawn at this zoom: place it now, as React draws nothing when the zoom ends where it was.
      if (v === now) {
        place();
        anchor.current = null;
      }
    };

    // Start the pinch from the first two fingers as they are now: when it begins, and again when one of them
    // leaves while two remain, so the zoom carries on from where it is instead of from where it began.
    const beginPinch = () => {
      const [a, b] = [...touches.values()];
      const at = anchorAt(middle(a, b));
      pinch = at && { gap: distance(a, b) || 1, from: latest.current.value, at };
    };

    function down(e) {
      if (e.pointerType !== 'touch') return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      tap = touches.size === 1 && !latest.current.onSlide(e) ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp } : null;
      if (touches.size !== 2) {
        if (pinch) e.stopPropagation();
        return;
      }
      latest.current.onGestureStart?.();
      beginPinch();
      e.stopPropagation();
      e.preventDefault();
    }
    function move(e) {
      if (!touches.has(e.pointerId)) return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 10) tap = null;
      if (!pinch || touches.size < 2) return;
      e.stopPropagation();
      const [a, b] = [...touches.values()];
      zoomTo(pinch.from * (distance(a, b) / pinch.gap), pinch.at, middle(a, b));
    }
    function up(e) {
      if (!touches.delete(e.pointerId)) return;
      if (pinch) e.stopPropagation();
      if (touches.size === 0) pinch = null;
      else if (pinch && touches.size >= 2) beginPinch();
      if (tap?.id === e.pointerId && e.type === 'pointerup' && e.timeStamp - tap.t < 300) {
        const twice = lastTap && tap.t - lastTap.t < 400 && Math.hypot(tap.x - lastTap.x, tap.y - lastTap.y) < 30;
        lastTap = twice ? null : tap;
        if (twice) latest.current.onDoubleTapAround?.();
      }
      tap = null;
    }
    function wheel(e) {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const to = { x: e.clientX, y: e.clientY };
      const at = anchorAt(to);
      if (at) zoomTo(latest.current.value * Math.exp(-e.deltaY / 100), at, to);
    }

    node.addEventListener('pointerdown', down, true);
    node.addEventListener('pointermove', move, true);
    node.addEventListener('pointerup', up, true);
    node.addEventListener('pointercancel', up, true);
    node.addEventListener('wheel', wheel, { passive: false });
    return () => {
      node.removeEventListener('pointerdown', down, true);
      node.removeEventListener('pointermove', move, true);
      node.removeEventListener('pointerup', up, true);
      node.removeEventListener('pointercancel', up, true);
      node.removeEventListener('wheel', wheel);
    };
  }, [area, frame, enabled]);
}
