import React, { useRef } from 'react';

import { cn } from './utils.js';
import { Kbd } from './kbd.jsx';

/**
 * The row vocabulary shared by every menu, popover and the command palette.
 *
 * Before UI-SHADCN there were three hover languages in three adjacent menus (solid accent fill in the
 * context menu, an accent wash in the component menu, plain grey in the theme menu). These helpers make
 * one: hover/focus = `bg-accent` + full-contrast text, selected = `bg-accent-wash` + accent text, and the
 * brand accent fill is reserved for primary actions.
 */
// Row states, kept deliberately separate so the accent cannot leak into ordinary navigation:
//   hover / keyboard focus → neutral surface (bg-accent = --bg-3) with full-contrast text;
//   highlighted (the row a menu has moved its focus to) → the same neutral surface;
//   checked / selected (a theme, a tool, a layout) → the accent wash with accent text.
const menuRowBase = 'flex h-7 w-full items-center gap-2 rounded-sm px-2 text-left text-[12.5px] text-foreground outline-none transition-colors focus-ring-inset';

export const menuRowClass = (selected = false) => cn(
  menuRowBase,
  'hover:bg-accent focus-visible:bg-accent data-[highlighted]:bg-accent',
  selected && 'bg-accent-wash text-primary hover:bg-accent-wash',
);

/**
 * Pointer hover for a list whose keyboard row lives in state. `rowPointer(key)` returns a row's handlers;
 * `onRow(key)` runs when a moving pointer reaches a new row. Chromium sends only boundary events (mouseover),
 * never pointermove, when a list opens or redraws under a resting pointer, so that can't steal the keyboard's
 * row; and a pointer shifting within the row it is already over leaves an arrow key's choice alone.
 * `scope` names what the list is showing (an open, a filter): a row removed without a pointerleave and
 * shown again under the pointer counts as new once the scope changes.
 */
export function useRowPointer(onRow, scope) {
  const over = useRef(null);
  return key => ({
    onPointerMove: () => {
      if (over.current?.key === key && over.current.scope === scope) return;
      over.current = { key, scope };
      onRow(key);
    },
    onPointerLeave: () => {
      if (over.current?.key === key) over.current = null;
    },
  });
}

/**
 * An idle row in a list whose highlight lives in state (`useRowPointer`): no hover fill, because the pointer
 * moves the highlight itself, and a row under a resting pointer must not look chosen beside the keyboard's.
 */
export const menuRowIdleClass = menuRowBase;

/** A menu's current keyboard row: neutral, never the accent. */
export const menuRowHighlightedClass = cn(menuRowBase, 'bg-accent');

export const menuRowDescriptionClass = 'text-[11px] leading-4 text-muted-foreground';

export function MenuSectionLabel({ className, children }) {
  return (
    <div className={cn('px-2 pb-1 pt-2 font-mono text-[10.5px] uppercase tracking-[0.04em] text-muted-foreground', className)}>
      {children}
    </div>
  );
}

export function MenuKbd({ children }) {
  return <Kbd className="ml-auto">{children}</Kbd>;
}

export function MenuSeparator() {
  return <div role="separator" className="my-1 h-px bg-border" />;
}

/** An icon tile in a two-line menu row: 20 px glyph on the muted surface, never an accent fill. */
export function MenuIconTile({ children }) {
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
      {children}
    </span>
  );
}
