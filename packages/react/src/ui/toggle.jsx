import React from 'react';
import * as TogglePrimitive from '@radix-ui/react-toggle';
import { cva } from 'class-variance-authority';

import { cn } from './utils.js';

const toggleVariants = cva(
<<<<<<< HEAD
  'inline-flex items-center justify-center gap-1 rounded-md text-muted-foreground outline-hidden transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-45 data-[state=on]:bg-primary-strong data-[state=on]:text-white',
  {
    variants: {
      size: {
        sm: 'h-[var(--sc-control-h)] px-2 text-[12.5px]',
        icon: 'size-[var(--sc-control-h)]',
        'icon-sm': 'size-[calc(var(--sc-control-h)-4px)]',
      },
    },
    defaultVariants: { size: 'icon' },
  },
);

export const Toggle = React.forwardRef(function Toggle({ className, size, ...props }, ref) {
  return <TogglePrimitive.Root ref={ref} className={cn(toggleVariants({ size }), className)} {...props} />;
});

export { toggleVariants };
