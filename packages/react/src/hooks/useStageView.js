import { useLayoutEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { shallowEqual } from '../lib/shallowEqual.js';
import { observeResize } from '../ui/observeResize.js';

const NOTHING = Object.freeze({ x: 0, y: 0, w: 0, h: 0, scale: 0 });

/**
 * The part of the scrolling area that is on the screen, as a box in `frameRef`'s element (the slide's frame, a child
 * of the area), and the screen px per slide px. The stage is this box: a canvas as large as a slide zoomed past the
 * area would cost memory for pixels nobody sees, and one that ends at the slide's edge could not show the selection
 * of an element beyond it. Followed as the area scrolls or either changes size, before the browser paints.
 *
 * `reachAt(scale)` is how far the area scrolls to the right and down, in slide px: the slide, or what is beyond it.
 */
export function useStageView(frameRef, { w: slideW, h: slideH }, reachAt) {
  const [view, setView] = useState(NOTHING);
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const area = frame.parentElement;
    const read = () => {
      const f = frame.getBoundingClientRect();
      const a = area.getBoundingClientRect();
      const left = a.left + area.clientLeft, top = a.top + area.clientTop;
      // The frame is wider than the slide needs where the area is too low for it (its height is capped): the slide is
      // then as large as the height allows, as ScaledSlide draws it.
      const scale = Math.min(f.width / slideW, f.height / slideH);
      const reach = reachAt(scale);
      // Within what the slide gives the area to scroll: a stage past its end would hold the area open at a size the
      // slide no longer has.
      const seen = (start, shown, scroll, end) => Math.max(0, Math.floor(Math.min(shown, Math.max(shown, end - start + scroll) - scroll)));
      return {
        x: left - f.left, y: top - f.top,
        w: seen(left, area.clientWidth, area.scrollLeft, Math.max(f.right, f.left + reach.w * scale)), h: seen(top, area.clientHeight, area.scrollTop, Math.max(f.bottom, f.top + reach.h * scale)),
        scale,
      };
    };
    const update = (now) => setView((prev) => (shallowEqual(prev, now) ? prev : now));
    update(read());
    const follow = () => { const now = read(); flushSync(() => update(now)); };
    const stop = observeResize([frame, area], follow);
    area.addEventListener('scroll', follow, { passive: true });
    return () => { stop(); area.removeEventListener('scroll', follow); };
  }, [frameRef, slideW, slideH, reachAt]);
  return view;
}
