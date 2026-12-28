import { editorHostFor, useLayoutSize } from '../ui/layoutSize.jsx';

/** Whether the slide is typed on by touch (a phone layout, a touch screen): its type is too small there to read or type in. */
export function useTouchTyping() {
  return editorHostFor(useLayoutSize()) === 'phone'
    || (typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches));
}
