import React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva } from 'class-variance-authority';

import { cn } from './utils.js';

/**
 * shadcn/ui Button, adapted to Stagecraft: heights come from `--sc-control-h` so the dense
 * `[data-density]` scale keeps working, and every colour is a token alias (see tokens.css).
 */
const buttonVariants = cva(
  'inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium outline-hidden transition-colors focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:opacity-90',
        inverse: 'bg-foreground text-background hover:opacity-90',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-muted',
        ghost: 'text-foreground hover:bg-accent hover:text-accent-foreground',
        outline: 'border border-border bg-transparent text-foreground hover:bg-accent hover:text-accent-foreground',
        destructive: 'bg-destructive text-destructive-foreground hover:opacity-90',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        sm: 'h-[var(--sc-control-h)] px-2 text-[12.5px]',
        md: 'h-[calc(var(--sc-control-h)+6px)] px-3 text-[13px]',
        icon: 'size-[var(--sc-control-h)]',
        'icon-sm': 'size-[calc(var(--sc-control-h)-4px)]',
      },
    },
    defaultVariants: { variant: 'ghost', size: 'sm' },
  },
);

export const Button = React.forwardRef(function Button(
  { className, variant, size, asChild = false, type = 'button', ...props }, ref,
) {
  const Component = asChild ? Slot : 'button';
  return <Component ref={ref} type={asChild ? undefined : type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
});

export { buttonVariants };
