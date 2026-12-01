import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import { IconButton } from './Primitives.jsx';

// Codex review (PR-2): `aria-pressed={active || undefined}` collapsed the false state into "absent", so
// every unpressed toolbar tool and the Settings toggle read as a plain button to assistive tech.
describe('IconButton pressed state', () => {
  it('reports pressed=true for an active tool and pressed=false for an inactive one', () => {
    render(
      <>
        <IconButton name="cursor" title="Select" active />
        <IconButton name="text" title="Text" active={false} />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Select' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Text' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('omits the attribute for a button that is not a toggle at all', () => {
    render(<IconButton name="undo" title="Undo" />);
    expect(screen.getByRole('button', { name: 'Undo' }).hasAttribute('aria-pressed')).toBe(false);
  });
});
