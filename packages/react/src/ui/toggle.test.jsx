import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { Toggle } from './toggle.jsx';
import { ToggleGroup, ToggleGroupItem } from './toggle-group.jsx';

describe('Toggle', () => {
  it('reports its pressed state and toggles on click', async () => {
    const onPressedChange = vi.fn();
    render(<Toggle aria-label="Bold" onPressedChange={onPressedChange} />);
    const toggle = screen.getByRole('button', { name: 'Bold' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    await userEvent.click(toggle);
    expect(onPressedChange).toHaveBeenCalledWith(true);
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(toggle.getAttribute('data-state')).toBe('on');
  });

  it('groups items with a single selection when the group is exclusive', async () => {
    render(
      <ToggleGroup type="single" aria-label="Alignment">
        <ToggleGroupItem value="left" aria-label="Left">L</ToggleGroupItem>
        <ToggleGroupItem value="right" aria-label="Right">R</ToggleGroupItem>
      </ToggleGroup>,
    );
    // A single-selection group is a radiogroup; its items are radio buttons.
    expect(screen.getByRole('radiogroup', { name: 'Alignment' })).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: 'Left' }));
    expect(screen.getByRole('radio', { name: 'Left' }).getAttribute('aria-checked')).toBe('true');
    await userEvent.click(screen.getByRole('radio', { name: 'Right' }));
    expect(screen.getByRole('radio', { name: 'Left' }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('radio', { name: 'Right' }).getAttribute('aria-checked')).toBe('true');
  });
});

describe('ToggleGroup', () => {
  it('passes its size to the items, and an item prop still wins', () => {
    const { container } = render(
      <ToggleGroup type="single" size="sm">
        <ToggleGroupItem value="a">A</ToggleGroupItem>
        <ToggleGroupItem value="b" size="icon">B</ToggleGroupItem>
      </ToggleGroup>,
    );
    const [first, second] = container.querySelectorAll('button');
    // sm sizes on the control height and pads horizontally; icon is a square.
    expect(first.className).toContain('h-[var(--sc-control-h)]');
    expect(first.className).toContain('px-2');
    expect(second.className).toContain('size-[var(--sc-control-h)]');
  });
});
