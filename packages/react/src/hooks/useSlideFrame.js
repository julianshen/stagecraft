import { useLayoutEffect, useRef, useState } from 'react';
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import { contentBoxOf } from '../ui/layoutSize.jsx';
import { observeResize } from '../ui/observeResize.js';

// Screen px kept free around a fitted slide (both sides together), so its shadow and edge are seen.
const FIT_MARGIN = 16;

/**
 * The screen px per slide px in a frame of a size (its client rect): the frame can be wider than its slide needs, where
 * the area is too low for it (its height is capped), and the slide is then as large as the height allows. What lies
 * over the slide must use this too, not the width alone.
 */
export const slideScale = ({ width, height }, { w, h }) => Math.min(width / w, height / h);

/**
 * The frame that holds the slide being edited (`.slide-frame`): the ref and the style of its element, a child of the
 * area that scrolls it. `fit` sizes it to the room (times `magnify` once zoomed past fit); otherwise it is `zoom` % of
 * the area's width. Up to the width of the area the frame is also capped to the area, as it always was; zoomed past
 * that it is its full size and the area scrolls (usePinchZoom keeps the zoom's focus in view). `size` is the slide's.
 */
export function useSlideFrame({ fit = false, zoom, magnify = 1, size: { w, h } = slideDims() }) {
  const frameRef = useRef(null);
  // `fit`: the whole slide in the room it has, whichever of width and height runs out first. A percentage width
  // follows only the width, so a short, wide area would cut the slide off.
  const [fitWidth, setFitWidth] = useState(null);
  useLayoutEffect(() => {
    const area = fit ? frameRef.current?.parentElement : null;
    if (!area) { setFitWidth(null); return undefined; }
    const measure = () => {
      const room = contentBoxOf(area);
      if (room.width > 0 && room.height > 0) setFitWidth(Math.max(0, Math.floor(Math.min(room.width - FIT_MARGIN, (room.height - FIT_MARGIN) * w / h))));
    };
    measure();
    return observeResize(area, measure);
  }, [fit, w, h]);

  const past = fit ? magnify > 1 : zoom > 92;
  const width = fit ? (fitWidth == null ? '100%' : fitWidth * magnify) : `${zoom}%`;
  return { frameRef, style: { width, aspectRatio: `${w}/${h}`, ...(past && { maxWidth: 'none', maxHeight: 'none' }) } };
}
