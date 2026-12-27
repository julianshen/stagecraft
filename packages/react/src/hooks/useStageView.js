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
 */
export function useStageView(frameRef, slideW) {
  const [view, setView] = useState(NOTHING);
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const area = frame.parentElement;
    const read = () => {
      const f = frame.getBoundingClientRect();
      const a = area.getBoundingClientRect();
      const left = a.left + area.clientLeft, top = a.top + area.clientTop;
      // Within what the slide gives the area to scroll: a stage past its end would hold the area open at a size the
      // slide no longer has.
      const seen = (start, shown, scroll, end) => Math.max(0, Math.floor(Math.min(shown, Math.max(shown, end - start + scroll) - scroll)));
      return {
        x: left - f.left, y: top - f.top,
        w: seen(left, area.clientWidth, area.scrollLeft, f.right), h: seen(top, area.clientHeight, area.scrollTop, f.bottom),
        scale: f.width / slideW,
      };
    };
    const update = (now) => setView((prev) => (shallowEqual(prev, now) ? prev : now));
    update(read());
    const follow = () => { const now = read(); flushSync(() => update(now)); };
    const stop = observeResize([frame, area], follow);
    area.addEventListener('scroll', follow, { passive: true });
    return () => { stop(); area.removeEventListener('scroll', follow); };
  }, [frameRef, slideW]);
  return view;
}
