import { fireEvent, render, screen } from '@testing-library/react';

import { MenuIconTile, MenuKbd, MenuSectionLabel, MenuSeparator, menuRowClass, menuRowHighlightedClass, useRowPointer } from './menu-parts.jsx';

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

  it('reports a row once per arrival of a moving pointer, and again after the pointer leaves and returns', () => {
    const reached = [];
    function List() {
      const rowPointer = useRowPointer(key => reached.push(key));
      return ['a', 'b'].map(key => <div key={key} data-testid={key} {...rowPointer(key)} />);
    }
    render(<List />);
    const [a, b] = [screen.getByTestId('a'), screen.getByTestId('b')];
    fireEvent.pointerMove(a);
    fireEvent.pointerMove(a);
    expect(reached).toEqual(['a']);
    fireEvent.pointerMove(b);
    fireEvent.pointerLeave(b);
    fireEvent.pointerMove(b);
    fireEvent.pointerLeave(a);
    fireEvent.pointerMove(b);
    expect(reached).toEqual(['a', 'b', 'b']);
  });

  it('counts the same row as new once the scope of the list changes', () => {
    const reached = [];
    function List({ scope }) {
      const rowPointer = useRowPointer(key => reached.push(`${scope}:${key}`), scope);
      return <div data-testid="a" {...rowPointer('a')} />;
    }
    const { rerender } = render(<List scope={1} />);
    fireEvent.pointerMove(screen.getByTestId('a'));
    fireEvent.pointerMove(screen.getByTestId('a'));
    rerender(<List scope={2} />);
    fireEvent.pointerMove(screen.getByTestId('a'));
    expect(reached).toEqual(['1:a', '2:a']);
  });
});

