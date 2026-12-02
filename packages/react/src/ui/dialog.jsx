import React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

import { cn } from './utils.js';

/**
 * The one dialog primitive: Radix Dialog, which brings the focus trap, the portal, `aria-modal`,
 * Escape and focus return that the hand-rolled `.modal` overlays never had. Radix earns its bundle
 * weight here — a modal without a trap is a keyboard trap of the wrong kind.
 */
const scopeNode = () => (typeof document === 'undefined' ? null : document.querySelector('.stagecraft-editor'));
const scopeTheme = () => scopeNode()?.getAttribute('data-theme') ?? undefined;
const scopeDensity = () => scopeNode()?.getAttribute('data-density') ?? undefined;

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export const DialogContent = React.forwardRef(function DialogContent({ className, children, size = 'md', ...props }, ref) {
  return (
    <DialogPrimitive.Portal>
      {/* The UI layer's utilities are scoped to the editor roots, and a portal renders outside them.
          The wrapper re-establishes the scope (and the theme attributes) so the dialog is styled — and
          the tokens resolve — exactly as it would be inside the editor. */}
      <div className="stagecraft-editor" data-theme={scopeTheme()} data-density={scopeDensity()}>
        <DialogPrimitive.Overlay className="modal-backdrop fixed inset-0 z-40 bg-foreground/40 backdrop-blur-[2px]" />
      <DialogPrimitive.Content
        ref={ref}
        className={cn(
          'fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] -translate-x-1/2 -translate-y-1/2 flex-col',
          'rounded-lg border border-border bg-popover p-0 text-popover-foreground shadow-lg outline-none',
          size === 'sm' && 'w-[420px]', size === 'md' && 'w-[560px]', size === 'lg' && 'w-[720px]',
          className,
        )}
        {...props}
      >
        {children}
        <DialogPrimitive.Close
          aria-label="Close dialog"
          className="absolute right-3 top-3 grid size-6 place-items-center rounded-sm text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          <X size={14} />
        </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </div>
    </DialogPrimitive.Portal>
  );
});

export function DialogHeader({ className, children }) {
  return <div className={cn('modal-head flex flex-col gap-1 border-b border-border px-4 py-3 pr-10', className)}>{children}</div>;
}

export function DialogTitle({ className, ...props }) {
  return <DialogPrimitive.Title className={cn('text-[14px] font-semibold text-foreground', className)} {...props} />;
}

export function DialogDescription({ className, ...props }) {
  return <DialogPrimitive.Description className={cn('text-[11.5px] text-muted-foreground', className)} {...props} />;
}

export function DialogBody({ className, children }) {
  return <div className={cn('modal-body flex-1 overflow-y-auto px-4 py-3', className)}>{children}</div>;
}

export function DialogFooter({ className, children }) {
  return <div className={cn('modal-foot flex items-center justify-end gap-2 border-t border-border px-4 py-3', className)}>{children}</div>;
}
