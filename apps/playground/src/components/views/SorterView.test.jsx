import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { render, fireEvent, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SorterView from './SorterView.jsx';
import { suggestSlideOrder, LLMError } from '../../lib/llmClient.js';

// Stub only the network-bound call; keep the real LLMError/describeLLMError so
// these tests assert the actual user-facing copy.
vi.mock('../../lib/llmClient.js', async (importOriginal) => ({
  ...(await importOriginal()),
  suggestSlideOrder: vi.fn(),
}));

const origRO = globalThis.ResizeObserver;
beforeAll(() => { globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }; });
afterAll(() => { globalThis.ResizeObserver = origRO; });
beforeEach(() => { suggestSlideOrder.mockReset(); });

const makeDeck = () => ({
  title: 'Deck',
  author: 'Tester',
  sections: [
    { id: 's1', name: 'Intro', slides: ['a', 'b'] },
    { id: 's2', name: 'End', slides: ['c'] },
  ],
  slides: [
    { id: 'a', layout: 'cover', title: 'A' },
    { id: 'b', layout: 'text', title: 'B' },
    { id: 'c', layout: 'thanks', title: 'C' },
  ],
});

// onDeckChange is given a functional updater; apply it to a deck to get the result.
const applyUpdater = (spy, deck, call = 0) => {
  const updater = spy.mock.calls[call][0];
  return updater(deck);
};

function renderSorter(extra = {}) {
  const onDeckChange = vi.fn();
  const utils = render(
    <SorterView deck={makeDeck()} onBack={vi.fn()} onOpenSlide={vi.fn()} onDeckChange={onDeckChange} {...extra} />,
  );
  return { ...utils, onDeckChange };
}
const card = (c, sid) => c.querySelector(`[data-sid="${sid}"]`);

describe('SorterView — backward compatible', () => {
  it('renders without crashing when deck is null', () => {
    expect(() => render(<SorterView deck={null} onBack={vi.fn()} onOpenSlide={vi.fn()} />)).not.toThrow();
  });

  it('renders without crashing when deck lacks a slides array', () => {
    const deck = { sections: [{ id: 's1', name: 'S', slides: ['a'] }] };
    expect(() => render(<SorterView deck={deck} onBack={vi.fn()} onOpenSlide={vi.fn()} />)).not.toThrow();
  });
});

describe('SorterView — drag to reorder', () => {
  it('drops a card before the one it lands on, via moveSlide', () => {
    const { container, onDeckChange } = renderSorter();
    fireEvent.dragStart(card(container, 'c'));
    fireEvent.dragOver(card(container, 'a'));
    fireEvent.drop(card(container, 'a')); // c → before a in Intro
    expect(onDeckChange).toHaveBeenCalledTimes(1);
    const next = applyUpdater(onDeckChange, makeDeck());
    expect(next.sections[0].slides).toEqual(['c', 'a', 'b']);
    expect(next.sections[1].slides).toEqual([]);
  });

  it('ignores a drop onto the dragged card itself', () => {
    const { container, onDeckChange } = renderSorter();
    fireEvent.dragStart(card(container, 'a'));
    fireEvent.drop(card(container, 'a'));
    expect(onDeckChange).not.toHaveBeenCalled();
  });

  it('drops a card into an empty section via the section drop zone', () => {
    const withEmpty = {
      title: 'Deck',
      sections: [
        { id: 's1', name: 'Intro', slides: ['a', 'b'] },
        { id: 's2', name: 'Empty', slides: [] },
      ],
      slides: [{ id: 'a', layout: 'cover', title: 'A' }, { id: 'b', layout: 'text', title: 'B' }],
    };
    const onDeckChange = vi.fn();
    const { container } = render(
      <SorterView deck={withEmpty} onBack={vi.fn()} onOpenSlide={vi.fn()} onDeckChange={onDeckChange} />,
    );
    // The empty section shows a visible "Drop slides here" target inside its drop zone.
    const zone = container.querySelector('[data-section-drop="s2"]');
    expect(within(zone).getByText('Drop slides here')).toBeTruthy();
    fireEvent.dragStart(card(container, 'a'));
    fireEvent.drop(zone); // a → into the empty section
    const next = onDeckChange.mock.calls[0][0](withEmpty);
    expect(next.sections[1].slides).toEqual(['a']);
    expect(next.sections[0].slides).toEqual(['b']);
  });
});

describe('SorterView — section CRUD', () => {
  it('adds a section from the toolbar', () => {
    const { getByText, onDeckChange } = renderSorter();
    fireEvent.click(getByText('New section'));
    const next = applyUpdater(onDeckChange, makeDeck());
    expect(next.sections).toHaveLength(3);
    expect(next.sections[2].name).toBe('New section');
  });

  it('renames a section through its inline editor', () => {
    const { container, onDeckChange } = renderSorter();
    fireEvent.click(within(container).getAllByTitle('Rename section')[0]);
    const input = container.querySelector('input.sorter-rename');
    fireEvent.change(input, { target: { value: 'Overview' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    const next = applyUpdater(onDeckChange, makeDeck());
    expect(next.sections[0].name).toBe('Overview');
  });

  it('deletes a section (merging its slides into a neighbour)', () => {
    const { container, onDeckChange } = renderSorter();
    fireEvent.click(within(container).getAllByTitle('Delete section')[1]); // delete End
    const next = applyUpdater(onDeckChange, makeDeck());
    expect(next.sections.map((s) => s.id)).toEqual(['s1']);
    expect(next.sections[0].slides).toEqual(['a', 'b', 'c']);
  });

  it('disables Delete when only one section remains (the no-op is not a dead click)', () => {
    const oneSection = { title: 'Deck', sections: [{ id: 's1', name: 'Only', slides: ['a'] }], slides: [{ id: 'a', layout: 'cover', title: 'A' }] };
    const onDeckChange = vi.fn();
    const { container } = render(
      <SorterView deck={oneSection} onBack={vi.fn()} onOpenSlide={vi.fn()} onDeckChange={onDeckChange} />,
    );
    const del = within(container).getByTitle('Delete section');
    expect(del.disabled).toBe(true);
    fireEvent.click(del);
    expect(onDeckChange).not.toHaveBeenCalled();
  });

  it('hides editing controls when no onDeckChange is provided (read-only)', () => {
    const { container } = render(
      <SorterView deck={makeDeck()} onBack={vi.fn()} onOpenSlide={vi.fn()} />,
    );
    expect(container.querySelector('[title="Delete section"]')).toBeNull();
    expect(card(container, 'a').getAttribute('draggable')).not.toBe('true');
  });

  it('cancels a rename on Escape without committing', () => {
    const { container, onDeckChange } = renderSorter();
    fireEvent.click(within(container).getAllByTitle('Rename section')[0]);
    const input = container.querySelector('input.sorter-rename');
    fireEvent.change(input, { target: { value: 'Discarded' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onDeckChange).not.toHaveBeenCalled();
    expect(container.querySelector('input.sorter-rename')).toBeNull(); // exited edit mode
  });

  it('commits a rename on blur', () => {
    const { container, onDeckChange } = renderSorter();
    fireEvent.click(within(container).getAllByTitle('Rename section')[0]);
    const input = container.querySelector('input.sorter-rename');
    fireEvent.change(input, { target: { value: 'Overview' } });
    fireEvent.blur(input);
    expect(applyUpdater(onDeckChange, makeDeck()).sections[0].name).toBe('Overview');
  });

  it('a stray drop after drag-end does nothing', () => {
    const { container, onDeckChange } = renderSorter();
    fireEvent.dragStart(card(container, 'c'));
    fireEvent.dragEnd(card(container, 'c'));
    fireEvent.drop(card(container, 'a'));
    expect(onDeckChange).not.toHaveBeenCalled();
  });
});

describe('SorterView — navigation', () => {
  it('selects a card on click and opens it on double-click', () => {
    const onOpenSlide = vi.fn();
    const { container } = renderSorter({ onOpenSlide });
    fireEvent.click(card(container, 'b'));
    expect(card(container, 'b').className).toContain('active');
    fireEvent.doubleClick(card(container, 'b'));
    expect(onOpenSlide).toHaveBeenCalledWith(1); // b is flat index 1
  });

  it('renders the outline mode when toggled', () => {
    const { getByText, container } = renderSorter();
    fireEvent.click(getByText('Outline'));
    // outline rows carry the slide titles; grid cards (data-sid) are gone
    expect(getByText('A')).toBeTruthy();
    expect(card(container, 'a')).toBeNull();
  });
});

describe('SorterView — Rearrange with AI', () => {
  it('asks the model for an order and applies it via the deck updater', async () => {
    suggestSlideOrder.mockResolvedValue(['c', 'a', 'b']);
    const { getByText, onDeckChange } = renderSorter();
    fireEvent.click(getByText('Rearrange with AI'));
    await waitFor(() => expect(onDeckChange).toHaveBeenCalledTimes(1));
    expect(suggestSlideOrder).toHaveBeenCalledWith(expect.objectContaining({ title: 'Deck' }));
    const next = applyUpdater(onDeckChange, makeDeck());
    // section counts preserved: Intro keeps 2, End keeps 1
    expect(next.sections[0].slides).toEqual(['c', 'a']);
    expect(next.sections[1].slides).toEqual(['b']);
  });

  it('drops a stale AI order if the deck order changed while the request was in flight', async () => {
    suggestSlideOrder.mockResolvedValue(['c', 'a', 'b']);
    const { getByText, onDeckChange } = renderSorter();
    fireEvent.click(getByText('Rearrange with AI'));
    await waitFor(() => expect(onDeckChange).toHaveBeenCalledTimes(1));
    // A manual reorder (or MCP edit) landed first: the deck now has a different order.
    const changed = { ...makeDeck(), sections: [{ id: 's1', name: 'Intro', slides: ['b', 'a'] }, { id: 's2', name: 'End', slides: ['c'] }] };
    const updater = onDeckChange.mock.calls[0][0];
    expect(updater(changed)).toBe(changed); // stale order not applied — fresh intent preserved
  });

  it('drops a stale order on a cross-section move even when the flat id order is unchanged', async () => {
    suggestSlideOrder.mockResolvedValue(['c', 'a', 'b']);
    const { getByText, onDeckChange } = renderSorter(); // Intro [a,b], End [c]
    fireEvent.click(getByText('Rearrange with AI'));
    await waitFor(() => expect(onDeckChange).toHaveBeenCalledTimes(1));
    // User moved `b` across the boundary: flat order is still a,b,c, but sections changed.
    const moved = { ...makeDeck(), sections: [{ id: 's1', name: 'Intro', slides: ['a'] }, { id: 's2', name: 'End', slides: ['b', 'c'] }] };
    const updater = onDeckChange.mock.calls[0][0];
    expect(updater(moved)).toBe(moved); // section structure changed → stale order dropped
  });

  it('shows a busy label while the request is in flight', async () => {
    let resolve;
    suggestSlideOrder.mockReturnValue(new Promise((r) => { resolve = r; }));
    const { getByText, queryByText } = renderSorter();
    fireEvent.click(getByText('Rearrange with AI'));
    expect(getByText('Rearranging…')).toBeTruthy();
    resolve(null);
    await waitFor(() => expect(queryByText('Rearranging…')).toBeNull());
  });

  it('surfaces a usable-order message (and makes no deck change) when the model returns null', async () => {
    suggestSlideOrder.mockResolvedValue(null);
    const { getByText, onDeckChange } = renderSorter();
    fireEvent.click(getByText('Rearrange with AI'));
    await waitFor(() => expect(getByText(/usable slide order/)).toBeTruthy());
    expect(onDeckChange).not.toHaveBeenCalled();
  });

  it('maps a classified LLM error to its actionable message', async () => {
    suggestSlideOrder.mockRejectedValue(new LLMError('unconfigured', 'No API key configured'));
    const { getByText, onDeckChange } = renderSorter();
    fireEvent.click(getByText('Rearrange with AI'));
    await waitFor(() => expect(getByText(/No API key configured — add one in Settings/)).toBeTruthy());
    expect(onDeckChange).not.toHaveBeenCalled();
  });

  it('shows the generic fallback for an unclassified throw', async () => {
    suggestSlideOrder.mockRejectedValue(new Error('boom'));
    const { getByText, onDeckChange } = renderSorter();
    fireEvent.click(getByText('Rearrange with AI'));
    await waitFor(() => expect(getByText(/Something went wrong/)).toBeTruthy());
    expect(onDeckChange).not.toHaveBeenCalled();
  });

  it('clears a stale error on the next click even when there is nothing to rearrange', async () => {
    suggestSlideOrder.mockRejectedValue(new Error('boom'));
    const props = { onBack: vi.fn(), onOpenSlide: vi.fn(), onDeckChange: vi.fn() };
    const { getByText, queryByText, rerender } = render(<SorterView deck={makeDeck()} {...props} />);
    fireEvent.click(getByText('Rearrange with AI'));
    await waitFor(() => expect(getByText(/Something went wrong/)).toBeTruthy());
    // Deck shrinks below 2 slides: a click is now a no-op, but should still clear the stale message.
    const oneSlide = { title: 'D', sections: [{ id: 's1', name: 'O', slides: ['a'] }], slides: [{ id: 'a', layout: 'cover', title: 'A' }] };
    rerender(<SorterView deck={oneSlide} {...props} />);
    fireEvent.click(getByText('Rearrange with AI'));
    await waitFor(() => expect(queryByText(/Something went wrong/)).toBeNull());
  });

  it('clears the error message after a successful rearrange', async () => {
    suggestSlideOrder.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(['c', 'a', 'b']);
    const { getByText, queryByText } = renderSorter();
    fireEvent.click(getByText('Rearrange with AI'));
    await waitFor(() => expect(getByText(/Something went wrong/)).toBeTruthy());
    fireEvent.click(getByText('Rearrange with AI'));
    await waitFor(() => expect(queryByText(/Something went wrong/)).toBeNull());
  });

  it('does not leave a stale error message after switching to read-only', async () => {
    suggestSlideOrder.mockRejectedValue(new Error('boom'));
    const editable = { onBack: vi.fn(), onOpenSlide: vi.fn(), onDeckChange: vi.fn() };
    const { getByText, queryByText, rerender } = render(<SorterView deck={makeDeck()} {...editable} />);
    fireEvent.click(getByText('Rearrange with AI'));
    await waitFor(() => expect(getByText(/Something went wrong/)).toBeTruthy());
    rerender(<SorterView deck={makeDeck()} onBack={vi.fn()} onOpenSlide={vi.fn()} />); // read-only
    expect(queryByText(/Something went wrong/)).toBeNull(); // error hidden with the feature
  });

  it('hides the button in read-only mode (no onDeckChange)', () => {
    const { queryByText } = render(
      <SorterView deck={makeDeck()} onBack={vi.fn()} onOpenSlide={vi.fn()} />,
    );
    expect(queryByText('Rearrange with AI')).toBeNull();
  });

  it('skips the API call when there are fewer than 2 slides to reorder', () => {
    const oneSlide = {
      title: 'D',
      sections: [{ id: 's1', name: 'Only', slides: ['a'] }],
      slides: [{ id: 'a', layout: 'cover', title: 'A' }],
    };
    const onDeckChange = vi.fn();
    const { getByText } = render(
      <SorterView deck={oneSlide} onBack={vi.fn()} onOpenSlide={vi.fn()} onDeckChange={onDeckChange} />,
    );
    fireEvent.click(getByText('Rearrange with AI'));
    expect(suggestSlideOrder).not.toHaveBeenCalled();
    expect(onDeckChange).not.toHaveBeenCalled();
  });
});

describe('SorterView — keyboard', () => {
  const cards = getAllByRole => getAllByRole('button', { name: /^Slide \d+:/ });

  it('names each grid card by its number and title, with one card in the tab order', () => {
    const { getAllByRole } = renderSorter();
    expect(cards(getAllByRole).map(c => c.getAttribute('aria-label'))).toEqual(['Slide 1: A', 'Slide 2: B', 'Slide 3: C']);
    expect(cards(getAllByRole).map(c => c.tabIndex)).toEqual([0, -1, -1]);
  });

  it('moves to a card with the arrows, selects it with Space and opens it with Enter', async () => {
    const user = userEvent.setup();
    const onOpenSlide = vi.fn();
    const { getByRole } = renderSorter({ onOpenSlide });
    const first = getByRole('button', { name: 'Slide 1: A' });
    first.focus();
    await user.keyboard('{ArrowRight}');
    const second = getByRole('button', { name: 'Slide 2: B' });
    expect(second).toHaveFocus();
    expect(second.tabIndex).toBe(0);
    expect(first.tabIndex).toBe(-1);
    await user.keyboard(' ');
    expect(second).toHaveAttribute('aria-pressed', 'true');
    expect(first).toHaveAttribute('aria-pressed', 'false');
    expect(onOpenSlide).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    expect(onOpenSlide).toHaveBeenCalledWith(1);
  });

  it('keeps the selected card as the tab stop when focus enters the grid', async () => {
    const user = userEvent.setup();
    const { getByRole, getAllByRole } = renderSorter();
    await user.click(getByRole('button', { name: 'Slide 3: C' }));
    expect(cards(getAllByRole).map(c => c.tabIndex)).toEqual([-1, -1, 0]);
  });

  it('moves between sections with the arrow keys', async () => {
    const user = userEvent.setup();
    const { getByRole } = renderSorter();
    getByRole('button', { name: 'Slide 1: A' }).focus();
    await user.keyboard('{ArrowDown}');
    expect(getByRole('button', { name: 'Slide 3: C' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(getByRole('button', { name: 'Slide 1: A' })).toHaveFocus();
  });

  it('keeps cards reachable and openable when the sorter is read-only', async () => {
    const user = userEvent.setup();
    const onOpenSlide = vi.fn();
    const { getByRole } = render(<SorterView deck={makeDeck()} onBack={vi.fn()} onOpenSlide={onOpenSlide} />);
    const card = getByRole('button', { name: 'Slide 1: A' });
    expect(card.tabIndex).toBe(0);
    card.focus();
    await user.keyboard('{Enter}');
    expect(onOpenSlide).toHaveBeenCalledWith(0);
  });

  it('leaves modified Enter and arrow keys to the app and the browser', async () => {
    const user = userEvent.setup();
    const onOpenSlide = vi.fn();
    const { getByRole } = renderSorter({ onOpenSlide });
    const first = getByRole('button', { name: 'Slide 1: A' });
    first.focus();
    await user.keyboard('{Meta>}{Enter}{/Meta}{Control>}{Enter}{/Control}');
    expect(onOpenSlide).not.toHaveBeenCalled();
    const altArrow = new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true, cancelable: true });
    first.dispatchEvent(altArrow);
    expect(altArrow.defaultPrevented).toBe(false);
    expect(first).toHaveFocus();
  });

  it('makes a clicked card the focused tab stop even where a click does not focus buttons', () => {
    const { getByRole, getAllByRole } = renderSorter();
    getByRole('button', { name: 'Slide 2: B' }).focus();
    const third = getByRole('button', { name: 'Slide 3: C' });
    fireEvent.click(third);
    expect(third).toHaveFocus();
    expect(cards(getAllByRole).map(c => c.tabIndex)).toEqual([-1, -1, 0]);
  });

  it('makes outline rows buttons that open on Enter, with arrow keys between them', async () => {
    const user = userEvent.setup();
    const onOpenSlide = vi.fn();
    const { getByText, getByRole, getAllByRole } = renderSorter({ onOpenSlide });
    fireEvent.click(getByText('Outline'));
    expect(cards(getAllByRole).map(c => c.tabIndex)).toEqual([0, -1, -1]);
    getByRole('button', { name: 'Slide 1: A' }).focus();
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(getByRole('button', { name: 'Slide 3: C' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onOpenSlide).toHaveBeenCalledWith(2);
    await user.keyboard(' ');
    expect(onOpenSlide).toHaveBeenCalledTimes(2);
  });

  it('leaves Mod+Enter on an outline row to the app instead of opening the row', async () => {
    const user = userEvent.setup();
    const onOpenSlide = vi.fn();
    const { getByText, getByRole } = renderSorter({ onOpenSlide });
    fireEvent.click(getByText('Outline'));
    getByRole('button', { name: 'Slide 1: A' }).focus();
    await user.keyboard('{Meta>}{Enter}{/Meta}{Control>}{Enter}{/Control}');
    expect(onOpenSlide).not.toHaveBeenCalled();
  });
});
