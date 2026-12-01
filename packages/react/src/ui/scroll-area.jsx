import React from 'react';
import * as ScrollAreaPrimitive from '@radix-ui/react-scroll-area';

import { cn } from './utils.js';

export const ScrollArea = React.forwardRef(function ScrollArea({ className, children, viewportClassName, ...props }, ref) {
  return (
    <ScrollAreaPrimitive.Root ref={ref} className={cn('relative overflow-hidden', className)} {...props}>
      <ScrollAreaPrimitive.Viewport className={cn('size-full rounded-[inherit]', viewportClassName)}>
        {children}
      </ScrollAreaPrimitive.Viewport>
      <ScrollBar />
      <ScrollAreaPrimitive.Corner />
    </ScrollAreaPrimitive.Root>
  );
});

/** The scrollbar's own geometry per orientation — exported so it is testable without layout. */
export const scrollbarClasses = orientation => [
  'flex touch-none select-none transition-colors',
  orientation === 'vertical' ? 'h-full w-1.5 border-l border-l-transparent p-px' : 'h-1.5 flex-col border-t border-t-transparent p-px',
];

export const ScrollBar = React.forwardRef(function ScrollBar({ className, orientation = 'vertical', ...props }, ref) {
  return (
    <ScrollAreaPrimitive.Scrollbar
      ref={ref}
      orientation={orientation}
      className={cn(scrollbarClasses(orientation), className)}
      {...props}
    >
      <ScrollAreaPrimitive.Thumb className="relative flex-1 rounded-full bg-border" />
    </ScrollAreaPrimitive.Scrollbar>
  );
});
