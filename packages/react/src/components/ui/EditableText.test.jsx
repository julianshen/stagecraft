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

  describe('formatted in part', () => {
    const RUNS = [{ text: 'Big ' }, { text: 'news', style: { color: 'rgb(255, 0, 0)', fontSize: 40 } }];
    const field = (container) => container.querySelector('[contenteditable]');
    const spans = (el) => [...el.children].map((span) => [span.textContent, span.style.color, span.style.fontSize]);
    const DRAWN = [['Big ', '', ''], ['news', 'rgb(255, 0, 0)', '40px']];

    it('shows its runs, to read and to type in', () => {
      const { container, rerender } = render(<EditableText value="Big news" runs={RUNS} />);
      expect(spans(container.firstChild)).toEqual(DRAWN);
      rerender(<EditableText editable value="Big news" runs={RUNS} />);
      expect(spans(field(container))).toEqual(DRAWN);
      rerender(<EditableText editable value="Big news" />);
      expect([field(container).children.length, field(container).textContent]).toEqual([0, 'Big news']);
    });

    it('has them back after an edit is given up or refused', () => {
      const { container } = render(<EditableText editable value="Big news" runs={RUNS} onCommit={() => false} />);
      for (const leave of [(el) => fireEvent.keyDown(el, { key: 'Escape' }), (el) => fireEvent.blur(el)]) {
        field(container).textContent = 'Other';
        leave(field(container));
        expect(spans(field(container))).toEqual(DRAWN);
      }
    });

    it('has a line of the runs\' height for words typed once the runs are gone', () => {
      const { container } = render(<EditableText editable value="Big" runs={[{ text: 'Big', style: { lineHeight: 0.9, fontWeight: 700 } }]} style={{ lineHeight: 0 }} />);
      const el = field(container);
      fireEvent.input(el);
      expect(el.style.lineHeight).toBe('0');
      el.textContent = 'x';
      fireEvent.input(el);
      expect(el.style.lineHeight).toBe('0.9');
      fireEvent.keyDown(el, { key: 'Escape' });
      expect([el.style.lineHeight, el.firstChild.style.fontWeight]).toEqual(['0', '700']);
    });

    it('keeps the caret, and words not yet written, when the formatting changes', () => {
      const { container, rerender } = render(<EditableText editable value="Big news" runs={RUNS} />);
      const el = field(container);
      el.focus();
      document.getSelection().setBaseAndExtent(el.children[1].firstChild, 1, el.children[1].firstChild, 3);
      rerender(<EditableText editable value="Big news" runs={[{ text: 'Big news', style: { color: 'rgb(0, 0, 255)' } }]} />);
      const { anchorNode, anchorOffset, focusOffset } = document.getSelection();
      expect([anchorNode.data, anchorOffset, focusOffset]).toEqual(['Big news', 5, 7]);
      el.firstChild.firstChild.data = 'Big good news';
      rerender(<EditableText editable value="Big news" runs={RUNS} />);
      expect(el.textContent).toBe('Big good news');
    });
  });

  it('shows new formatting on words not yet written, and what is written when nothing is', () => {
    const red = (text) => ({ text, style: { color: 'rgb(255, 0, 0)' } });
    const { container, rerender } = render(<EditableText editable value="Big news" runs={[{ text: 'Big ', style: {} }, red('news')]} />);
    const el = container.querySelector('[contenteditable]');
    const type = (words) => { el.lastChild.textContent = words; fireEvent.input(el); };
    type('newsy');
    rerender(<EditableText editable value="Big news" runs={[red('Big '), { text: 'news', style: {} }]} />);
    expect([...el.children].map((s) => [s.textContent, s.style.color])).toEqual([['Big ', 'rgb(255, 0, 0)'], ['newsy', '']]);
    rerender(<EditableText editable value="Big news" />);
    expect([el.textContent, el.children.length]).toEqual(['Big newsy', 0]);
    rerender(<EditableText editable value="Big news" runs={[{ text: 'Big ', style: {} }, red('news')]} />);
    el.textContent = 'Big news';
    fireEvent.input(el);
    fireEvent.blur(el);
    expect(el.children).toHaveLength(2);
  });

  it('shows nothing for true or false, as the page does, and is not changed by a visit', () => {
    const onCommit = vi.fn();
    const { container } = render(<><EditableText editable value={false} runs={[{ text: '', bold: true }]} onCommit={onCommit} /><EditableText editable value onCommit={onCommit} /></>);
    for (const el of container.querySelectorAll('[contenteditable]')) {
      expect(el.textContent).toBe('');
      fireEvent.blur(el);
    }
    expect(onCommit).not.toHaveBeenCalled();
  });
});
