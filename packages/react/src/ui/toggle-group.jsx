import React from 'react';
import * as ToggleGroupPrimitive from '@radix-ui/react-toggle-group';

import { cn } from './utils.js';
import { toggleVariants } from './toggle.jsx';

export const ToggleGroup = React.forwardRef(function ToggleGroup({ className, size = 'icon', ...props }, ref) {
  return <ToggleGroupPrimitive.Root ref={ref} className={cn('flex items-center gap-0.5', className)} data-size={size} {...props} />;
});

export const ToggleGroupItem = React.forwardRef(function ToggleGroupItem({ className, size, ...props }, ref) {
  return <ToggleGroupPrimitive.Item ref={ref} className={cn(toggleVariants({ size }), className)} {...props} />;
});
