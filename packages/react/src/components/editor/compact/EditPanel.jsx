import React, { useEffect, useRef } from 'react';
import Icon from '../../ui/Icon.jsx';
import { cn } from '../../../ui/utils.js';
import { PHONE_FIELDS, SHEET_CLOSE, SHEET_HEADER, SHEET_TITLE } from '../../../ui/sheet.jsx';

/**
 * The phone's Edit panel. It is docked beside the slide (under it in portrait, at its side in landscape) rather than
 * laid over it, so a change and its effect on the slide are both in view, and the slide can still be pressed to
 * select what to edit next. It is not modal: no backdrop and no focus trap. A key pressed in it does not reach the
 * editor's shortcuts, as in a sheet; Escape closes it unless a control inside already used the key or an
 * input method is composing with it.
 */
export default function EditPanel({ id, side, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  return (
    <section
      ref={ref}
      id={id}
      aria-label="Edit"
      tabIndex={-1}
      data-side={side}
      // The panel exists only in the phone layout: a change of size class ends typing in it first (layoutSize.jsx).
      data-sc-layout-bound=""
      className={cn('edit-dock flex min-h-0 min-w-0 flex-col border-border bg-popover text-popover-foreground outline-none',
        side === 'bottom' ? 'border-t' : 'border-l', PHONE_FIELDS)}
      onKeyDown={(event) => {
        event.stopPropagation();
        // An input method that is composing uses Escape itself (to drop the composition): leave it alone.
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div className={SHEET_HEADER}>
        <h2 className={cn('m-0', SHEET_TITLE)}>Edit</h2>
        <button type="button" aria-label="Close Edit" className={SHEET_CLOSE} onClick={onClose}>
          <Icon name="x" size={18} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{children}</div>
    </section>
  );
}
