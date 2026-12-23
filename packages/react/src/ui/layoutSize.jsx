import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { observeResize } from './observeResize.js';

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

/**
 * Which editor a size class gets: the phone's one column (compact, or any box too short for a slide strip, such
 * as a phone held sideways), the tablet's rail with a drawer, or the wide three columns. A surface made for one
 * of them goes when the host changes, and only then.
 */
export function editorHostFor(layout) {
  if (layout.size === 'compact' || layout.short) return 'phone';
  return layout.size === 'medium' ? 'tablet' : 'wide';
}

const lengthOf = (value) => (/^-?[\d.]+px$/.test(value) ? parseFloat(value) : NaN);
const EDGES = {
  width: ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'],
  height: ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'],
};

/**
 * The room inside a shell: its content box, unrounded and in its own pixels. This is the box a ResizeObserver
 * watches and a container query measures, so the class, the notifications and (later) the CSS agree at a
 * threshold. `offsetWidth` rounds and includes the border; a bounding rectangle grows with a scaled ancestor.
 * A box that is not laid out has no length to read and comes back as NaN.
 */
export function contentBoxOf(node) {
  const computed = getComputedStyle(node);
  const side = (axis) => {
    if (computed.display === 'none') return NaN;
    const length = lengthOf(computed[axis]);
    if (computed.boxSizing !== 'border-box') return length;
    return length - EDGES[axis].reduce((sum, edge) => sum + (lengthOf(computed[edge]) || 0), 0);
  };
  return { width: side('width'), height: side('height') };
}

const LayoutSizeContext = createContext(WIDE_LAYOUT);

export const LayoutSizeProvider = ({ layout, children }) => (
  <LayoutSizeContext.Provider value={layout}>{children}</LayoutSizeContext.Provider>
);

/** The size class of the nearest shell; wide where there is none. */
export const useLayoutSize = () => useContext(LayoutSizeContext);

// A surface marked `data-sc-layout-bound` exists only in the host it was made for (the phone's Edit panel): a
// new host replaces it. A field removed from the page is not blurred, so typing still in it would be lost;
// it is left first, which commits it as leaving any field does, while everything it belongs to is still there.
function endTypingIn(node) {
  const active = node.ownerDocument.activeElement;
  if (active && node.contains(active) && active.closest('[data-sc-layout-bound]')) active.blur();
}

/**
 * For a shell's root element: `ref` goes on it, `attrs` are spread on it (the hooks CSS keys on), and `layout`
 * goes to a `LayoutSizeProvider`.
 *
 * The box is measured in the ref callback itself, which React calls while it commits the root and before the
 * browser paints: a narrow host never shows a frame of the wide layout. It also means a shell that renders a
 * different root element later is measured on that one.
 */
export function useLayoutSizeRoot() {
  const [layout, setLayout] = useState(WIDE_LAYOUT);
  const current = useRef(WIDE_LAYOUT);
  const stop = useRef(null);
  const ref = useCallback((node) => {
    stop.current?.();
    stop.current = null;
    if (!node) return;
    const measure = () => {
      const box = contentBoxOf(node);
      const next = layoutSizeFor(box.width, box.height, current.current);
      if (editorHostFor(next) !== editorHostFor(current.current)) endTypingIn(node);
      current.current = next;
      setLayout(next);
    };
    measure();
    stop.current = observeResize(node, measure);
  }, []);

  return {
    ref,
    layout,
    attrs: { 'data-sc-layout-size': layout.size, 'data-sc-layout-short': layout.short ? '' : undefined },
  };
}
