import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './tooltip.jsx';

describe('Tooltip', () => {
  it('renders its content with the tooltip role when open', () => {
    render(
      <TooltipProvider delayDuration={0}>
        <Tooltip open>
          <TooltipTrigger>Export</TooltipTrigger>
          <TooltipContent>Export the deck as PPTX</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );
    const tip = screen.getByRole('tooltip');
    expect(tip.textContent).toBe('Export the deck as PPTX');
    // Styled from tokens, not from a hard-coded surface.
    expect(tip.className).toContain('bg-popover');
    expect(tip.className).toContain('text-popover-foreground');
  });

  it('keeps the trigger focusable and labelled by its own text', () => {
    render(
      <TooltipProvider delayDuration={0}>
        <Tooltip>
          <TooltipTrigger>Present</TooltipTrigger>
          <TooltipContent>Start the presentation</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );
    expect(screen.getByRole('button', { name: 'Present' })).toBeTruthy();
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
