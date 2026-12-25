import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { Button, BUTTON_VARIANTS, IconButton, Seg, Select } from './Primitives.jsx';
import { ControlNames } from '../../ui/control-label.jsx';

// Smoke tests proving the jsdom + Testing Library harness works end-to-end.
describe('Button', () => {
  it('renders its label and fires onClick', async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Present</Button>);
    const btn = screen.getByRole('button', { name: 'Present' });
    await userEvent.click(btn);
    expect(onClick).toHaveBeenCalledOnce();
  });

  // A variant this Button does not know draws as a borderless ghost, so the control reads as plain text
  // (Unlock layout once asked for ui/button's `default`). Every use in the source must name one it knows.
  it('is only ever given a variant it draws', () => {
    const src = path.resolve(__dirname, '../..');
    const files = readdirSync(src, { recursive: true }).filter((f) => /\.jsx$/.test(f) && !/\.test\.jsx$/.test(f));
    const unknown = [];
    for (const file of files) {
      const text = readFileSync(path.join(src, file), 'utf8');
      if (!/import \{[^}]*\bButton\b[^}]*\} from '[^']*\/Primitives\.jsx'/.test(text)) continue;
      for (const [, variant] of text.matchAll(/<Button\b[^>]*?\bvariant="([^"]+)"/g)) {
        if (!(variant in BUTTON_VARIANTS)) unknown.push(`${file}: ${variant}`);
      }
    }
    expect(files.length).toBeGreaterThan(20);
    expect(unknown).toEqual([]);
  });
});

describe('Seg', () => {
  it('picks an option inside a form without submitting the form', async () => {
    const onSubmit = vi.fn(event => event.preventDefault());
    const onChange = vi.fn();
    render(<form onSubmit={onSubmit}><Seg value="light" onChange={onChange} options={[{ v: 'light', l: 'Light' }, { v: 'dark', l: 'Dark' }]} /></form>);
    await userEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(onChange).toHaveBeenCalledWith('dark');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('announces which option is selected', () => {
    render(<Seg value="dark" onChange={() => {}} options={[{ v: 'light', l: 'Light' }, { v: 'dark', l: 'Dark' }]} />);
    expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Light' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('marks the active option and reports changes', async () => {
    const onChange = vi.fn();
    render(<Seg value="light" onChange={onChange} options={[{ v: 'light', l: 'Light' }, { v: 'dark', l: 'Dark' }]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(onChange).toHaveBeenCalledWith('dark');
  });
});

describe('Select', () => {
  it('reports the chosen value and labels each option', async () => {
    const onChange = vi.fn();
    render(<Select ariaLabel="Dash" value="solid" onChange={onChange}
      options={[{ value: 'solid', label: 'Solid' }, { value: 'dashed', label: 'Dashed' }]} />);
    const select = screen.getByRole('combobox', { name: 'Dash' });
    expect(select).toHaveValue('solid');
    expect(screen.getByRole('option', { name: 'Dashed' })).toBeInTheDocument();
    await userEvent.selectOptions(select, 'dashed');
    expect(onChange).toHaveBeenCalledWith('dashed');
  });

  it('accepts bare strings as options, and disabled options', () => {
    render(<Select ariaLabel="Family" value="Inter" onChange={() => {}}
      options={['Inter', { value: 'key', label: 'Keynote', disabled: true }]} />);
    expect(screen.getByRole('option', { name: 'Inter' })).toHaveValue('Inter');
    expect(screen.getByRole('option', { name: 'Keynote' })).toBeDisabled();
  });

  it('draws exactly one chevron — its own — over a select with the native arrow hidden', () => {
    const { container } = render(<Select ariaLabel="X" value="a" onChange={() => {}} options={['a']} />);
    const field = container.firstChild;
    expect(field).toHaveClass('select-field');
    expect(field.querySelectorAll('svg')).toHaveLength(1);
    expect(screen.getByRole('combobox')).toHaveClass('select-field-control'); // appearance: none in CSS
  });

  it('disables the control', () => {
    render(<Select ariaLabel="X" value="a" onChange={() => {}} options={['a']} disabled />);
    expect(screen.getByRole('combobox')).toBeDisabled();
  });
});

// Codex review (PR-2): `aria-pressed={active || undefined}` collapsed the false state into "absent", so
// every unpressed toolbar tool and the Settings toggle read as a plain button to assistive tech.
describe('IconButton where names are shown', () => {
  it('shows its name without the shortcut, and keeps its accessible name', () => {
    render(<ControlNames.Provider value><IconButton name="chevron-up" title="Bring to front · ⌘⇧↑" /></ControlNames.Provider>);
    const button = screen.getByRole('button', { name: 'Bring to front · ⌘⇧↑' });
    expect(button.textContent).toBe('Bring to front');
  });

  it('says a coming control is coming', () => {
    render(<ControlNames.Provider value><IconButton name="history" title="Version history" soon /></ControlNames.Provider>);
    const button = screen.getByRole('button', { name: 'Version history — coming soon' });
    expect(button.querySelector('.soon-tag')).not.toBeNull();
  });

  it('is an icon alone elsewhere', () => {
    render(<IconButton name="history" title="Version history" soon />);
    expect(screen.getByRole('button').textContent).toBe('');
  });
});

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

  it('merges a caller className with its own classes', () => {
    render(<IconButton name="plus" title="Add" className="custom-hook" />);
    const btn = screen.getByRole('button', { name: 'Add' });
    expect(btn.classList.contains('iconbtn')).toBe(true);
    expect(btn.classList.contains('custom-hook')).toBe(true);
  });
});
