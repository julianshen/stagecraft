import React from 'react';

import { cn } from './utils.js';

export const Input = React.forwardRef(function Input({ className, type = 'text', ...props }, ref) {
  return (
    <input
      ref={ref}
      type={type}
      className={cn(
        'flex h-[var(--sc-control-h)] w-full min-w-0 rounded-md border border-input bg-background px-2 text-[12.5px] text-foreground outline-hidden transition-colors placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-45',
        className,
      )}
      {...props}
    />
  );
});
