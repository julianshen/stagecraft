// A slide to look at, not edit, fitted to its container.
import { memo, useEffect } from 'react';
import { buildScene } from '@stagecraft/renderer/canvas/scene.js';
import { ensureAssets } from '@stagecraft/renderer/canvas/assets.js';
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import { mayMove } from '../../lib/movingPictures.js';
import { PlayingSlide } from './PlayingSlide.jsx';
import SlideCanvas from './SlideCanvas.jsx';

const hasMovingPicture = ({ elements }) => Array.isArray(elements) && elements.some((el) => el?.type === 'image' && mayMove(el.src));

/**
 * `align="start"` puts a slide its container has room around at the top left, not in the middle; `style` styles its box.
 * `plays` is for the slide show: moving pictures move.
 * Memoised: the presenter renders every second, for its clock.
 */
export default memo(function SlidePicture({ align, style, plays, ...props }) {
  if (plays && hasMovingPicture(props.slide)) return <PlayingSlide key={props.slide.id} {...props} align={align} style={style} />;
  return <SlideCanvas {...props} fit="contain" style={align === 'start' ? { objectPosition: 'left top', ...style } : style} />;
});

/** Decodes the pictures of a slide that is about to be shown (none if there is none), so that it comes on complete. */
export function usePreloadedSlide(slide, deck) {
  useEffect(() => {
    if (slide) ensureAssets(buildScene(slide, slideDims(deck))); // its own elements: no layout has a picture in it
  }, [slide, deck]);
}
