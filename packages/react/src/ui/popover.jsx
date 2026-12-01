import React, { createContext, useCallback, useContext, useEffect, useRef } from 'react';

import { cn } from './utils.js';

/**
 * A popover with the API shape we would get from `@radix-ui/react-popover` — `open`/`onOpenChange`,
 * a trigger, and a positioned content panel — implemented locally.
 *
 * Why local: measured, the Radix popover and its dependencies cost **22.8 kB gzip** in the main chunk,
 * which would leave PR-4 and PR-6 (tabs/select/switch/slider/dialog) no budget at all. The behaviour we
 * need here is small and testable: position under the trigger, close on Escape and outside-click, and
 * expose `aria-expanded` on the trigger (the menus set it). Everything else — focus trap, portals — is
 * not required by a toolbar picker whose content is buttons, and arrives with the Dialog primitive in
 * PR-6, where it is required.
 *
 * The call sites use the Radix-shaped names, so swapping in the real primitive later is a one-file
 * change (this module) plus the dependency.
 */
const PopoverContext = createContext(null);

export function Popover({ open, onOpenChange, children }) {
  const setOpen = useCallback(next => onOpenChange?.(next), [onOpenChange]);
  return <PopoverContext.Provider value={{ open, setOpen }}>{children}</PopoverContext.Provider>;
}

/** Clones the trigger, wiring the open state and the click that toggles it. */
export const PopoverTrigger = React.forwardRef(function PopoverTrigger({ children, asChild = true, ...props }, ref) {
  const context = useContext(PopoverContext);
  const child = React.Children.only(children);
  return React.cloneElement(child, {
    ...props,
    ref,
    'aria-expanded': context?.open ?? undefined,
    onClick: event => { child.props.onClick?.(event); if (!event.defaultPrevented) context?.setOpen(!context.open); },
  });
});

export const PopoverAnchor = ({ children }) => children;

export const PopoverContent = React.forwardRef(function PopoverContent({ className, align = 'start', sideOffset = 4, style, children, ...props }, ref) {
  const context = useContext(PopoverContext);
  const localRef = useRef(null);
  const setRefs = node => { localRef.current = node; if (typeof ref === 'function') ref(node); else if (ref) ref.current = node; };

  useEffect(() => {
    if (!context?.open) return undefined;
    const onKey = event => { if (event.key === 'Escape') { event.stopPropagation(); context.setOpen(false); } };
    const onDoc = event => { if (localRef.current && !localRef.current.contains(event.target)) context.setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDoc);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDoc); };
  }, [context]);

  if (!context?.open) return null;
  return (
    <div
      ref={setRefs}
      className={cn(
        'absolute z-50 rounded-lg border border-border bg-popover p-1.5 text-popover-foreground shadow-lg outline-none',
        align === 'end' ? 'right-0' : 'left-0',
        className,
      )}
      style={{ top: `calc(100% + ${sideOffset}px)`, ...style }}
      {...props}
    >
      {children}
    </div>
  );
});
