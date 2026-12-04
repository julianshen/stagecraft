import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { Button } from './button.jsx';

describe('Button', () => {
  it('is a real button that reports its label and fires once per click', async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Present</Button>);
    const button = screen.getByRole('button', { name: 'Present' });
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('type')).toBe('button');
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('keeps the control height on the density token and applies the variant', () => {
    render(<Button variant="default" size="sm">Primary</Button>);
    const button = screen.getByRole('button', { name: 'Primary' });
    expect(button.className).toContain('h-[var(--sc-control-h)]');
    expect(button.className).toContain('bg-primary');
    expect(button.className).toContain('bg-primary-strong');
    expect(button.className).toContain('text-white');
  });

  it('does not fire when disabled', async () => {
    const onClick = vi.fn();
    render(<Button disabled onClick={onClick}>Locked</Button>);
    await userEvent.click(screen.getByRole('button', { name: 'Locked' }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('renders as its child when asChild is set, so a link keeps being a link', () => {
    render(<Button asChild><a href="#deck">Open deck</a></Button>);
    const link = screen.getByRole('link', { name: 'Open deck' });
    expect(link.getAttribute('type')).toBeNull();
    expect(link.className).toContain('inline-flex');
  });
});
