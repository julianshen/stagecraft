import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import { Badge } from './badge.jsx';
import { Input } from './input.jsx';
import { ScrollArea, scrollbarClasses } from './scroll-area.jsx';
import { Separator } from './separator.jsx';

describe('form and layout primitives', () => {
  it('Input carries its value and label association', () => {
    // A native label: the association is what the primitive was for.
    render(<><label htmlFor="deck-name">Deck name</label><Input id="deck-name" defaultValue="Meet Stagecraft" /></>);
    const input = screen.getByLabelText('Deck name');
    expect(input.value).toBe('Meet Stagecraft');
    expect(input.className).toContain('h-[var(--sc-control-h)]');
    expect(input.className).toContain('border-input');
  });

  it('Input can be disabled and keeps its placeholder', () => {
    render(<Input aria-label="Search" placeholder="Search decks" disabled />);
    const input = screen.getByRole('textbox', { name: 'Search' });
    expect(input.disabled).toBe(true);
    expect(input.getAttribute('placeholder')).toBe('Search decks');
  });

  it('scrollbar geometry follows the orientation', () => {
    expect(scrollbarClasses('vertical').join(' ')).toContain('w-1.5');
    expect(scrollbarClasses('vertical').join(' ')).toContain('h-full');
    expect(scrollbarClasses('horizontal').join(' ')).toContain('h-1.5');
    expect(scrollbarClasses('horizontal').join(' ')).toContain('flex-col');
  });

  it('Badge exposes its variant classes', () => {
    render(<Badge variant="success">Saved</Badge>);
    const badge = screen.getByText('Saved');
    expect(badge.className).toContain('bg-success');
  });

  it('Separator is decorative by default and orients', () => {
    const { container } = render(<Separator data-testid="rule" />);
    const rule = container.querySelector('[data-testid="rule"]');
    expect(rule.getAttribute('role')).toBe('none');
    expect(rule.getAttribute('data-orientation')).toBe('horizontal');
    render(<Separator orientation="vertical" decorative={false} aria-label="divider" />);
    expect(screen.getByRole('separator', { name: 'divider' }).getAttribute('data-orientation')).toBe('vertical');
  });

  it('ScrollArea renders its viewport content and takes a custom class', () => {
    // Scrollbars only exist once Radix can measure layout, which jsdom cannot; the browser test
    // (tests/ui-isolation.browser.test.jsx) covers them.
    const { container } = render(<ScrollArea className="rail" data-testid="area"><p>Slide 1</p></ScrollArea>);
    expect(screen.getByText('Slide 1')).toBeTruthy();
    expect(container.querySelector('[data-testid="area"]').className).toContain('rail');
    expect(container.querySelector('[data-radix-scroll-area-viewport]')).toBeTruthy();
  });
});
