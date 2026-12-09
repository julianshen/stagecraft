import React, { createContext, useContext } from 'react';
import * as ToggleGroupPrimitive from '@radix-ui/react-toggle-group';

import { cn } from './utils.js';
import { toggleVariants } from './toggle.jsx';

// The group's `size` used to stop at the root: every item fell back to the variant's default, so a
// `size="sm"` group rendered icon-sized buttons. Radix has no slot for it, so the group publishes it and
// the item prefers its own prop when it has one.
const ToggleGroupSizeContext = createContext(undefined);

export const ToggleGroup = React.forwardRef(function ToggleGroup({ className, size = 'icon', ...props }, ref) {
  return (
    <ToggleGroupSizeContext.Provider value={size}>
      <ToggleGroupPrimitive.Root ref={ref} className={cn('flex items-center gap-0.5', className)} data-size={size} {...props} />
    </ToggleGroupSizeContext.Provider>
  );
});

export const ToggleGroupItem = React.forwardRef(function ToggleGroupItem({ className, size, ...props }, ref) {
  const groupSize = useContext(ToggleGroupSizeContext);
  return <ToggleGroupPrimitive.Item ref={ref} className={cn(!props.asChild && 'editor-button-reset', toggleVariants({ size: size ?? groupSize }), className)} {...props} />;
});
