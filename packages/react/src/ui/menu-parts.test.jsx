import { render, screen } from '@testing-library/react';

import { MenuIconTile, MenuKbd, MenuSectionLabel, MenuSeparator, menuRowClass, menuRowHighlightedClass } from './menu-parts.jsx';

describe('menu parts', () => {
  it('renders a keyboard chip through the shared primitive', () => {
    render(<MenuKbd>⌘K</MenuKbd>);
    const kbd = screen.getByText('⌘K');
    expect(kbd.tagName).toBe('KBD');
    expect(kbd.className).toContain('border-border');
  });

  it('labels a section and separates groups semantically', () => {
    const { container } = render(<><MenuSectionLabel>Edit</MenuSectionLabel><MenuSeparator /></>);
    expect(container.textContent).toBe('Edit');
    expect(container.querySelector('[role="separator"]')).toBeTruthy();
  });

  it('keeps the two row states distinct: hover neutral, selected accent', () => {
    const base = menuRowClass();
    const highlighted = menuRowHighlightedClass;
    expect(base).toContain('hover:bg-accent');
    expect(highlighted).toContain('bg-accent');
    expect(highlighted).not.toContain('accent-wash');
    expect(highlighted).not.toContain('text-primary');
  });

  it('renders an icon tile with its own surface', () => {
    const { container } = render(<MenuIconTile><span>x</span></MenuIconTile>);
    expect(container.firstChild.className).toContain('rounded');
  });
});
