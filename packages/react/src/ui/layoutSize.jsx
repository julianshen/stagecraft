import React, { createContext, useContext, useLayoutEffect, useState } from 'react';

/**
 * The size class of an editor shell, taken from the room the shell itself is given, not from the window: an
 * editor embedded in a narrow column of a wide page is a narrow editor. `short` marks a landscape phone, where
 * there is no height for a slide strip.
 */
export const LAYOUT_MEDIUM_MIN = 640;
export const LAYOUT_WIDE_MIN = 1024;
export const LAYOUT_SHORT_MAX = 480;

// One object per class, so a state holding it changes only when a threshold is crossed.
const CLASSES = Object.fromEntries(
  ['compact', 'medium', 'wide'].flatMap((size) => [false, true].map((short) => [`${size}:${short}`, Object.freeze({ size, short })]))
);
export const WIDE_LAYOUT = CLASSES['wide:false'];

/** A box with no width cannot be measured (hidden, detached, no layout engine): the class it had stands. */
export function layoutSizeFor(width, height, previous = WIDE_LAYOUT) {
  if (!(width > 0)) return previous;
  const size = width < LAYOUT_MEDIUM_MIN ? 'compact' : width < LAYOUT_WIDE_MIN ? 'medium' : 'wide';
  const short = size !== 'wide' && height > 0 && height < LAYOUT_SHORT_MAX;
  return CLASSES[`${size}:${short}`];
}

const LayoutSizeContext = createContext(WIDE_LAYOUT);

export const LayoutSizeProvider = ({ layout, children }) => (
  <LayoutSizeContext.Provider value={layout}>{children}</LayoutSizeContext.Provider>
);

/** The size class of the nearest shell; wide where there is none. */
export const useLayoutSize = () => useContext(LayoutSizeContext);

/**
 * For a shell's root element: `ref` goes on it, `attrs` are spread on it (the hooks CSS keys on), and `layout`
 * goes to a `LayoutSizeProvider`. `ref` is a callback ref, so a shell that renders a different root element
 * (the playground's presenting branch) is measured on the one that is mounted.
 */
export function useLayoutSizeRoot() {
  const [node, setNode] = useState(null);
  const [layout, setLayout] = useState(WIDE_LAYOUT);

  // A layout effect: the class is known before the first paint, so a narrow host never shows the wide layout.
  useLayoutEffect(() => {
    if (!node) return undefined;
    const measure = () => setLayout((previous) => layoutSizeFor(node.offsetWidth, node.offsetHeight, previous));
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);

  return {
    ref: setNode,
    layout,
    attrs: { 'data-sc-layout-size': layout.size, 'data-sc-layout-short': layout.short ? '' : undefined },
  };
}
