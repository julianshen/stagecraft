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
  bottom: 'inset-x-0 bottom-0 max-h-[85%] !max-w-none rounded-t-xl border-t pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]',
  right: 'inset-y-0 right-0 w-[320px] !max-w-full border-l',
};
// A phone zooms the page when a focused field's text is under 16 px, and a tab strip is pressed with a thumb.
export const PHONE_FIELDS = '[&_input]:text-[16px] [&_select]:text-[16px] [&_textarea]:text-[16px] [&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tab]]:px-2';

// A sheet's header row, shared with the phone's docked Edit panel: the title, and a 44 px Close button.
export const SHEET_HEADER = 'flex shrink-0 items-center justify-between border-b border-border pl-4 pr-1';
export const SHEET_TITLE = 'text-[14px] font-semibold text-foreground';
export const SHEET_CLOSE = 'control-reset focus-ring-inset flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground hover:text-foreground';

// Where focus goes when the sheet closes: back to what opened it, unless that has left the page (a control in
// another sheet that closed) or never held focus (the page body), and then to the caller's fallback.
function returnTarget(opener, fallbackFocus) {
  const from = opener?.current;
  if (from?.isConnected && from !== from.ownerDocument.body) return from;
  return fallbackFocus?.() ?? null;
}

function SheetFrame({ title, side, className, fallbackFocus, children }) {
  const opener = useDialogOpener();
  return (
    <DialogPrimitive.Content
      data-side={side}
      aria-describedby={undefined}
      // Focus starts on the sheet, not its first control: the Close button would otherwise show its focus ring
      // on every open, after a tap too. Tab then reaches Close first.
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
      }}
      className={cn('sheet absolute z-50 flex flex-col border-border bg-popover text-popover-foreground shadow-lg outline-none', FRAME[side], className)}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        returnTarget(opener, fallbackFocus)?.focus({ preventScroll: true });
      }}
      // A sheet is modal: a key pressed in it is not a shortcut for the editor or the page behind (the deck's
      // new-slide key, the host's undo and Present). React also listens on the portal host the sheet renders
      // into, so stopping the key here stops it before the editor root and everything above. Typing, a
      // field's own undo and Escape are untouched: none of them is a listener above this element.
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className={SHEET_HEADER}>
        <DialogPrimitive.Title className={SHEET_TITLE}>{title}</DialogPrimitive.Title>
        <DialogPrimitive.Close aria-label={`Close ${title}`} className={SHEET_CLOSE}>
          <Icon name="x" size={18} />
        </DialogPrimitive.Close>
      </div>
      <div className={cn('flex min-h-0 flex-1 flex-col overflow-y-auto', side === 'bottom' && PHONE_FIELDS)}>{children}</div>
    </DialogPrimitive.Content>
  );
}

export function Sheet({ open, onOpenChange, title, side = 'bottom', className, fallbackFocus, children }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <ScopedPortal>
          <DialogPrimitive.Overlay data-sheet-backdrop="" className="absolute inset-0 z-40 bg-scrim" />
          <SheetFrame title={title} side={side} className={className} fallbackFocus={fallbackFocus}>{children}</SheetFrame>
        </ScopedPortal>
      </DialogPrimitive.Portal>
    </Dialog>
  );
}
