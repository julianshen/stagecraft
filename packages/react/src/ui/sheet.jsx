import React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';

import { Dialog, useDialogOpener } from './dialog.jsx';
import { ScopedPortal } from './portal.jsx';
import { cn } from './utils.js';
import Icon from '../components/ui/Icon.jsx';

/**
 * A panel that slides over the editor from an edge: from the bottom on a phone, from the right as a drawer.
 * It is the dialog primitive with a different frame, so it is modal, traps focus, closes on Escape and on a
 * press outside, and hands focus back to what opened it.
 *
 * It is placed against the editor root (the portal host sits inside it and the root is positioned), not the
 * window, so an editor embedded in part of a page keeps its sheets inside its own box.
 */
const FRAME = {
  // `!`: every dialog is capped at 92vw for the centred ones; a sheet spans its editor edge to edge.
  bottom: 'inset-x-0 bottom-0 max-h-[85%] !max-w-none rounded-t-xl border-t pb-[env(safe-area-inset-bottom)]',
  right: 'inset-y-0 right-0 w-[320px] !max-w-full border-l',
};
// A phone zooms the page when a focused field's text is under 16 px.
const PHONE_FIELDS = '[&_input]:text-[16px] [&_select]:text-[16px] [&_textarea]:text-[16px]';

function SheetFrame({ title, side, className, children }) {
  const opener = useDialogOpener();
  return (
    <DialogPrimitive.Content
      data-side={side}
      aria-describedby={undefined}
      className={cn('sheet absolute z-50 flex flex-col border-border bg-popover text-popover-foreground shadow-lg outline-none', FRAME[side], className)}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        opener?.current?.focus?.({ preventScroll: true });
      }}
    >
      <div className="flex shrink-0 items-center justify-between border-b border-border pl-4 pr-1">
        <DialogPrimitive.Title className="text-[14px] font-semibold text-foreground">{title}</DialogPrimitive.Title>
        <DialogPrimitive.Close
          aria-label={`Close ${title}`}
          className="control-reset focus-ring-inset flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
        >
          <Icon name="x" size={18} />
        </DialogPrimitive.Close>
      </div>
      <div className={cn('flex min-h-0 flex-1 flex-col overflow-y-auto', side === 'bottom' && PHONE_FIELDS)}>{children}</div>
    </DialogPrimitive.Content>
  );
}

export function Sheet({ open, onOpenChange, title, side = 'bottom', className, children }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <ScopedPortal>
          <DialogPrimitive.Overlay data-sheet-backdrop="" className="absolute inset-0 z-40 bg-scrim" />
          <SheetFrame title={title} side={side} className={className}>{children}</SheetFrame>
        </ScopedPortal>
      </DialogPrimitive.Portal>
    </Dialog>
  );
}
