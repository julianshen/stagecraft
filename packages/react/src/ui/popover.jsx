import React, { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import { cn } from './utils.js';

/**
 * A popover with the API shape of `@radix-ui/react-popover` — `open`/`onOpenChange`, a trigger, and a
 * positioned content panel — implemented locally (the Radix popover and its dependencies measured 22.8 kB
 * gzip, which the main chunk cannot afford).
 *
 * Anchoring: the trigger publishes its DOM node, and the panel is positioned **fixed** from that node's
 * rectangle on open and on resize/scroll. That is what keeps a toolbar picker under its own button — the
 * earlier version rendered `absolute` with no positioned ancestor, so after PR-6 the panel anchored to the
 * editor root and rendered below it, clipped.
 *
 * Dismissal: outside *pointer* presses close it, Escape closes it, and a press on the trigger itself does
 * not (the trigger is "inside"). Without that, clicking the trigger of an open popover closed it on
 * mousedown and immediately reopened it on click.
 *
 * Height: the panel is no taller than the room beside its trigger (`--popover-room`), and scrolls. A panel with
 * a limit of its own keeps both: `max-h-[min(70vh,var(--popover-room))]`.
 */
const PopoverContext = createContext(null);

const VIEWPORT_MARGIN = 8;

export function Popover({ open, onOpenChange, children, mode, label }) {
  const setOpen = useCallback(next => onOpenChange?.(next), [onOpenChange]);
  const triggerRef = useRef(null);
  const contentRef = useRef(null);
  const contentId = useId();
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    if (mode && !open && wasOpen.current) {
      const active = document.activeElement;
      // An outside press should keep focus on its target. Restore only when the focused popup item was
      // removed (Escape or an activation), which leaves focus on body in Chromium.
      if (!active || active === document.body || !active.isConnected) {
        triggerRef.current?.focus({ preventScroll: true });
      }
    }
    wasOpen.current = Boolean(open);
  }, [mode, open]);
  return (
    <PopoverContext.Provider value={{ open, setOpen, triggerRef, contentRef, contentId, mode, label }}>
      {children}
    </PopoverContext.Provider>
  );
}

/** Clones the trigger, wiring the open state, the anchor ref and the click that toggles it. */
export const PopoverTrigger = React.forwardRef(function PopoverTrigger({ children, className, asChild = true, ...props }, ref) {
  const context = useContext(PopoverContext);
  const child = React.Children.only(children);
  return React.cloneElement(child, {
    ...props,
    // Callers' ARIA wins: several triggers are `aria-haspopup="menu"`, and "true" is a lie for them.
    'aria-haspopup': child.props['aria-haspopup'] ?? props['aria-haspopup'] ?? (context?.mode === 'menu' ? 'menu' : context?.mode === 'grid' ? 'grid' : 'true'),
    'aria-controls': context?.mode ? context.contentId : (child.props['aria-controls'] ?? props['aria-controls']),
    ref: node => {
      context.triggerRef.current = node;
      if (typeof ref === 'function') ref(node); else if (ref) ref.current = node;
      const childRef = child.ref;
      if (typeof childRef === 'function') childRef(node); else if (childRef) childRef.current = node;
    },
    'aria-expanded': context?.open ?? undefined,
    onClick: event => {
      child.props.onClick?.(event);
      // Anchor from the event, not from a forwarded ref: the trigger child is often a component
      // (`Button`), so a ref may be a component instance or nothing at all — and then the panel had no
      // rectangle to sit under and the outside-press check could not recognise its own trigger.
      if (context && event.currentTarget?.getBoundingClientRect) context.triggerRef.current = event.currentTarget;
      if (!event.defaultPrevented) context?.setOpen(!context.open);
    },
  });
});

export const PopoverAnchor = ({ children }) => children;

export const PopoverContent = React.forwardRef(function PopoverContent({ className, align = 'start', sideOffset = 4, style, children, ...props }, ref) {
  const context = useContext(PopoverContext);
  const localRef = useRef(null);
  const hasFocusedOnOpenRef = useRef(false);
  const [position, setPosition] = useState(null);

  const setRefs = node => {
    localRef.current = node;
    if (context?.contentRef) context.contentRef.current = node;
    if (typeof ref === 'function') ref(node); else if (ref) ref.current = node;
  };

  useLayoutEffect(() => {
    if (!context?.open) {
      hasFocusedOnOpenRef.current = false;
      return;
    }
    if (!context.mode || !position || hasFocusedOnOpenRef.current) return;
    const content = localRef.current;
    const selected = context.mode === 'menu'
      ? content?.querySelector('[role="menuitemradio"][aria-checked="true"]')
      : null;
    const first = context.mode === 'menu'
      ? content?.querySelector('[role="menuitem"], [role="menuitemradio"]')
      : content?.querySelector('[role="gridcell"]');
    const target = selected ?? first;
    if (target) {
      target.focus();
      hasFocusedOnOpenRef.current = true;
    }
  }, [context?.mode, context?.open, position]);

  const onKeyDown = event => {
    props.onKeyDown?.(event);
    if (event.defaultPrevented || !context?.mode) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      context.setOpen(false);
      return;
    }

    if (context.mode === 'menu') {
      const items = [...(localRef.current?.querySelectorAll('[role="menuitem"], [role="menuitemradio"]') ?? [])]
        .filter(item => !item.disabled && item.getAttribute('aria-disabled') !== 'true');
      if (!items.length) return;
      const current = items.indexOf(document.activeElement);
      let next = current;
      if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length;
      else if (event.key === 'ArrowUp') next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = items.length - 1;
      else if (event.key === 'Enter' || event.key === ' ') {
        const active = items[current];
        if (active) { event.preventDefault(); active.click(); }
        return;
      } else return;
      event.preventDefault();
      items[next]?.focus();
    }
  };

  // Anchor to the trigger's rectangle. Fixed positioning, so a scrolling rail or a transformed ancestor
  // cannot drag the panel away from its button.
  useLayoutEffect(() => {
    if (!context?.open) { setPosition(null); return undefined; }
    const place = () => {
      const trigger = context.triggerRef.current;
      const panel = localRef.current;
      if (!trigger) return;
      const anchor = trigger.getBoundingClientRect();
      const width = panel?.offsetWidth ?? 0;
      let left = align === 'end' ? anchor.right - width : anchor.left;
      left = Math.max(VIEWPORT_MARGIN, Math.min(left, window.innerWidth - VIEWPORT_MARGIN - width));
      // Below the trigger, or above it where there is more room; never over it: what does not fit scrolls.
      const below = window.innerHeight - VIEWPORT_MARGIN - anchor.bottom - sideOffset;
      const above = anchor.top - sideOffset - VIEWPORT_MARGIN;
      const wanted = panel ? panel.scrollHeight + panel.offsetHeight - panel.clientHeight : 0;
      const flip = wanted > below && above > below;
      const room = `${Math.max(0, flip ? above : below)}px`;
      panel?.style.setProperty('--popover-room', room); // before its height is read, which depends on it
      const top = flip ? anchor.top - sideOffset - (panel?.offsetHeight ?? 0) : anchor.bottom + sideOffset;
      setPosition({ left, top, '--popover-room': room });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [context?.open, align, sideOffset]);

  useEffect(() => {
    if (!context?.open) return undefined;
    const onKey = event => { if (event.key === 'Escape') { event.stopPropagation(); context.setOpen(false); } };
    const onPointerDown = event => {
      const target = event.target;
      if (localRef.current?.contains(target)) return;
      // The trigger's own press toggles; treating it as "outside" made a second click reopen the panel.
      if (context.triggerRef.current?.contains(target)) return;
      context.setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointerDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onPointerDown); };
  }, [context]);

  if (!context?.open) return null;
  return (
    <div
      ref={setRefs}
      id={context?.mode ? context.contentId : props.id}
      role={context?.mode === 'menu' ? 'menu' : context?.mode === 'grid' ? 'grid' : props.role}
      aria-label={context?.mode ? (props['aria-label'] ?? context.label) : props['aria-label']}
      tabIndex={context?.mode ? -1 : props.tabIndex}
      className={cn(
        'fixed z-50 popover-scroll max-h-(--popover-room) rounded-lg border border-border bg-popover p-1.5 text-popover-foreground shadow-lg outline-none',
        className,
      )}
      style={{ ...(position ?? { visibility: 'hidden', left: 0, top: 0 }), ...style }}
      {...props}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
});
