import React, { useContext, useRef } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

import { Button } from './button.jsx';

import { cn } from './utils.js';
import { ScopedPortal } from './portal.jsx';

/**
 * The one dialog primitive: Radix Dialog, which brings the focus trap, the portal, `aria-modal`,
 * Escape and focus return that the hand-rolled `.modal` overlays never had. Radix earns its bundle
 * weight here — a modal without a trap is a keyboard trap of the wrong kind.
 */
const DialogOpenerContext = React.createContext(null);
export function Dialog({ open, onOpenChange, ...props }) {
  const openerRef = useRef(typeof document === 'undefined' ? null : document.activeElement);
  const wasOpen = useRef(Boolean(open));
  if (open && !wasOpen.current && typeof document !== 'undefined') {
    openerRef.current = document.activeElement;
  }
  wasOpen.current = Boolean(open);
  const handleOpenChange = (nextOpen) => {
    if (nextOpen && typeof document !== 'undefined') openerRef.current = document.activeElement;
    onOpenChange?.(nextOpen);
  };
  return (
    <DialogOpenerContext.Provider value={openerRef}>
      <DialogPrimitive.Root {...props} open={open} onOpenChange={handleOpenChange} />
    </DialogOpenerContext.Provider>
  );
}
/** What had focus when the surrounding `Dialog` opened: where focus goes back to when it closes. */
export const useDialogOpener = () => useContext(DialogOpenerContext);
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export const DialogContent = React.forwardRef(function DialogContent({
  className, children, size = 'md', placement = 'center', showClose = true, closeDisabled = false,
  onCloseAutoFocus: onCallerCloseAutoFocus, ...props
}, ref) {
  const openerRef = useContext(DialogOpenerContext);
  const onCloseAutoFocus = (event) => {
    onCallerCloseAutoFocus?.(event);
    if (event.defaultPrevented) return;
    event.preventDefault();
    openerRef?.current?.focus?.({ preventScroll: true });
  };
  return (
    <DialogPrimitive.Portal>
      <ScopedPortal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-scrim" />
      <DialogPrimitive.Content
        ref={ref}
        className={cn(
          'fixed left-1/2 z-50 flex max-h-[85vh] -translate-x-1/2 flex-col',
          // `placement="top"` is the palette's: centred horizontally, near the top; the default centres both
          // ways. Tailwind v4 centres with `translate`, which composes with `transform`, so one pair only.
          placement === 'top' ? 'top-[12vh] translate-y-0' : 'top-1/2 -translate-y-1/2',
          'rounded-lg border border-border bg-popover p-0 text-popover-foreground shadow-lg outline-none',
          size === 'sm' && 'w-[420px]', size === 'md' && 'w-[560px]', size === 'lg' && 'w-[720px]',
          className,
        )}
        onCloseAutoFocus={onCloseAutoFocus}
        {...props}
      >
        {children}
        {showClose && (
          <DialogPrimitive.Close asChild disabled={closeDisabled}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Close dialog"
              className="absolute right-3 top-3 text-muted-foreground hover:text-foreground"
            >
              <X size={14} aria-hidden="true" />
            </Button>
          </DialogPrimitive.Close>
        )}
        </DialogPrimitive.Content>
      </ScopedPortal>
    </DialogPrimitive.Portal>
  );
});

export function DialogHeader({ className, children }) {
  return <div className={cn(/* The legacy frame's padding, now owned by the primitive: 20px sides, 14px top/bottom. */
    'modal-head flex flex-col gap-1 border-b border-border px-5 py-3.5 pr-10', className)}>{children}</div>;
}

export function DialogTitle({ className, ...props }) {
  return <DialogPrimitive.Title className={cn('text-[14px] font-semibold text-foreground', className)} {...props} />;
}

export function DialogDescription({ className, ...props }) {
  return <DialogPrimitive.Description className={cn('text-[11.5px] text-muted-foreground', className)} {...props} />;
}

export function DialogBody({ className, children }) {
  return <div className={cn('modal-body flex-1 overflow-y-auto p-5', className)}>{children}</div>;
}

export function DialogFooter({ className, children }) {
  return <div className={cn('modal-foot flex items-center justify-end gap-2 border-t border-border px-4 py-3', className)}>{children}</div>;
}
