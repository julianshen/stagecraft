import React, { createContext, useContext } from 'react';

/**
 * Whether the controls below show their names. The toolbar's row is icons, named by a tooltip; the More tools tray
 * holds the same controls where a finger never sees a tooltip, so there each one shows its name beside its icon.
 */
export const ControlNames = createContext(false);

/** The name of an icon-only control, drawn only where names are shown. It takes the room left in the control. */
export function ControlName({ children }) {
  return useContext(ControlNames) ? <span className="control-name min-w-0 flex-1 truncate text-left">{children}</span> : null;
}
