import React from 'react';
import * as LabelPrimitive from '@radix-ui/react-label';

import { cn } from './utils.js';

export const Label = React.forwardRef(function Label({ className, ...props }, ref) {
  return <LabelPrimitive.Root ref={ref} className={cn('text-[11px] font-medium text-muted-foreground select-none', className)} {...props} />;
});
