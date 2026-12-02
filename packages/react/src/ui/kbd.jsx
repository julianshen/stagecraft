import React from 'react';

import { cn } from './utils.js';

/**
 * A keyboard chip. It used to be a bare `.kbd` class in main.css, which PR-2 deleted — the six call sites
 * kept the class name and rendered unstyled text (the command palette's chips were the giveaway).
 */
export function Kbd({ className, children, ...props }) {
  if (children == null || children === '') return null;
  return (
    <kbd
      className={cn(
        'kbd inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-sm border border-border bg-muted px-1',
        'font-mono text-[10px] leading-none text-muted-foreground',
        className,
      )}
      {...props}
    >
      {children}
    </kbd>
  );
}
