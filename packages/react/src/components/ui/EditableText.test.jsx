import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import EditableText from './EditableText.jsx';

describe('EditableText', () => {
  it('renders read-only as the given tag with the value, not editable', () => {
    const { container } = render(<EditableText value="Hello" as="h1" />);
    const h1 = container.querySelector('h1');
    expect(h1.textContent).toBe('Hello');
    expect(h1.getAttribute('contenteditable')).toBeNull();
  });

  it('renders an editable element when editable', () => {
    const { container } = render(<EditableText editable value="Hi" as="span" onCommit={vi.fn()} />);
    const el = container.querySelector('span');
    expect(el.getAttribute('contenteditable')).toBe('true');
  });

  it('commits the new text on blur when it changed', () => {
    const onCommit = vi.fn();
    const { container } = render(<EditableText editable value="A" onCommit={onCommit} />);
    const el = container.querySelector('[contenteditable]');
    el.textContent = 'B';
    fireEvent.blur(el);
    expect(onCommit).toHaveBeenCalledWith('B');
  });

  it('does not commit when the text is unchanged', () => {
    const onCommit = vi.fn();
    const { container } = render(<EditableText editable value="A" onCommit={onCommit} />);
    const el = container.querySelector('[contenteditable]');
    el.textContent = 'A';
    fireEvent.blur(el);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('tolerates a nullish value and a missing onCommit without throwing', () => {
    const { container } = render(<EditableText editable value={undefined} />);
    const el = container.querySelector('[contenteditable]');
    expect(el.textContent).toBe('');           // value ?? '' seeded empty
    el.textContent = 'typed';
    expect(() => fireEvent.blur(el)).not.toThrow(); // no onCommit → no crash
  });

  it('reverts the field when the commit is rejected (onCommit returns false)', () => {
    const onCommit = vi.fn(() => false);
    const { container } = render(<EditableText editable value="A" onCommit={onCommit} />);
    const el = container.querySelector('[contenteditable]');
    el.textContent = 'B';
    fireEvent.blur(el);
    expect(onCommit).toHaveBeenCalledWith('B');
    expect(el.textContent).toBe('A'); // rejected → reverted to the stored value
  });

  it('cancels the edit on Escape — restores the value and does not commit', () => {
    const onCommit = vi.fn();
    const { container } = render(<EditableText editable value="A" onCommit={onCommit} />);
    const el = container.querySelector('[contenteditable]');
    el.textContent = 'B';
    fireEvent.keyDown(el, { key: 'Escape' });
    expect(el.textContent).toBe('A');           // restored
    fireEvent.blur(el);                          // blur after Escape
    expect(onCommit).not.toHaveBeenCalled();     // no-op, discarded
  });

  it.each(['Enter', 'Escape'])('leaves %s to an input method that has it', (key) => {
    const onCommit = vi.fn();
    const { container } = render(<EditableText editable value="A" onCommit={onCommit} />);
    const el = container.querySelector('[contenteditable]');
    el.tabIndex = 0; // jsdom focuses no contenteditable otherwise
    el.focus();
    el.textContent = '你';
    expect(fireEvent.keyDown(el, { key, isComposing: true })).toBe(true); // not prevented
    expect(el).toHaveFocus();
    expect(el.textContent).toBe('你');
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.keyDown(el, { key: 'Enter' }); // the next Enter is the field's
    expect(onCommit).toHaveBeenCalledExactlyOnceWith('你');
  });

  it('re-syncs the DOM when the value prop changes from outside', () => {
    const { container, rerender } = render(<EditableText editable value="A" onCommit={vi.fn()} />);
    rerender(<EditableText editable value="B" onCommit={vi.fn()} />);
    expect(container.querySelector('[contenteditable]').textContent).toBe('B');
  });

  it('commits on Enter (without Shift) and prevents the newline', () => {
    const onCommit = vi.fn();
    const { container } = render(<EditableText editable value="A" onCommit={onCommit} />);
    const el = container.querySelector('[contenteditable]');
    el.textContent = 'C';
    el.focus();
    const prevented = !fireEvent.keyDown(el, { key: 'Enter' });
    expect(prevented).toBe(true);    // default (newline) prevented
    expect(onCommit).toHaveBeenCalledWith('C'); // Enter blurred → committed
  });
});
