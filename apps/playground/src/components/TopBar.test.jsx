import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import TopBar from './TopBar.jsx';

const base = { view: 'editor', setView: vi.fn(), deckTitle: 'My Deck', syncStatus: 'saved' };

describe('view branches', () => {
  it('renders a search input in home view', () => {
    render(<TopBar {...base} view="home" searchQuery="q" onSearchChange={vi.fn()} />);
    expect(screen.getByPlaceholderText('Search decks and slides…')).toBeInTheDocument();
  });

  it('calls onSearchChange when the search input changes', () => {
    const onSearchChange = vi.fn();
    render(<TopBar {...base} view="home" searchQuery="" onSearchChange={onSearchChange} />);
    fireEvent.change(screen.getByPlaceholderText('Search decks and slides…'), { target: { value: 'foo' } });
    expect(onSearchChange).toHaveBeenCalledWith('foo');
  });

  it('renders the Settings label in settings view', () => {
    render(<TopBar {...base} view="settings" />);
    // topbar-title shows "Settings" (distinct from the nav button label)
    const title = document.querySelector('.topbar-title');
    expect(title.textContent).toMatch(/Settings/);
  });

  // On a phone the tabs show their icons only; Editor's was a four-square grid like Sorter's.
  it('draws the Editor and Sorter tabs with icons that are not alike', () => {
    render(<TopBar {...base} />);
    const shape = (name) => [...screen.getByRole('button', { name }).querySelectorAll('svg path')].map((p) => p.getAttribute('d')).join(' ');
    const squares = (d) => (d.match(/[Mm][^Mm]*z/g) || []).length;
    expect(squares(shape('Sorter'))).toBe(4);
    expect(squares(shape('Editor'))).toBeLessThan(4);
  });

  it('shows the deck title in editor view', () => {
    render(<TopBar {...base} view="editor" savedAt={null} />);
    expect(screen.getByText('My Deck')).toBeInTheDocument();
  });
});

describe('saved badge', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });
  afterEach(() => vi.useRealTimers());

  it('shows "Saved · just now" for a save under 5s ago', () => {
    render(<TopBar {...base} savedAt={998_000} />);
    expect(screen.getByText('Saved · just now')).toBeInTheDocument();
  });

  it('shows seconds for a save 5s–59s ago', () => {
    render(<TopBar {...base} savedAt={990_000} />); // 10s ago
    expect(screen.getByText('Saved · 10s ago')).toBeInTheDocument();
  });

  it('shows minutes for a save 60s–59m ago', () => {
    render(<TopBar {...base} savedAt={880_000} />); // 2m ago
    expect(screen.getByText('Saved · 2m ago')).toBeInTheDocument();
  });

  it('shows hours for a save >= 60m ago', () => {
    render(<TopBar {...base} savedAt={1_000_000 - 7200_000} />); // 2h ago
    expect(screen.getByText('Saved · 2h ago')).toBeInTheDocument();
  });

  it('ticks every second in editor view', () => {
    render(<TopBar {...base} savedAt={994_000} />); // 6s ago
    expect(screen.getByText('Saved · 6s ago')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByText('Saved · 8s ago')).toBeInTheDocument();
  });

  it('ticks every second in sorter view', () => {
    render(<TopBar {...base} view="sorter" savedAt={994_000} />); // 6s ago
    expect(screen.getByText('Saved · 6s ago')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByText('Saved · 8s ago')).toBeInTheDocument();
  });

  it('shows plain "Saved" when savedAt is null (no timestamp available)', () => {
    vi.useRealTimers();
    render(<TopBar {...base} savedAt={null} />);
    expect(screen.getByText('Saved')).toBeInTheDocument();
  });
});

// The badge reflects the sync hook's honest status, not edit-time optimism.
describe('sync status states', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });
  afterEach(() => vi.useRealTimers());

  // AC-2.1: while a push is pending/in flight the badge says "Saving…", not "Saved".
  it('AC-2.1: shows "Saving…" (and not "Saved") while syncStatus is saving', () => {
    render(<TopBar {...base} syncStatus="saving" savedAt={990_000} />);
    const badge = screen.getByText('Saving…');
    expect(badge).toBeInTheDocument();
    expect(badge.className).toContain('sync-saving');
    expect(screen.queryByText(/^Saved/)).not.toBeInTheDocument();
  });

  // AC-2.2: an acked save shows "Saved · {relative}" from the hook's ack-time savedAt.
  it('AC-2.2: shows "Saved · {relative}" when syncStatus is saved with a savedAt', () => {
    render(<TopBar {...base} syncStatus="saved" savedAt={990_000} />); // 10s ago
    expect(screen.getByText('Saved · 10s ago')).toBeInTheDocument();
  });

  // AC-2.3: a failed push shows a visually distinct offline indicator. The copy
  // must be honest: nothing auto-retries until the next edit, so it reports the
  // unsaved state rather than promising a retry.
  it('AC-2.3: shows the offline indicator with a distinct class when syncStatus is error', () => {
    render(<TopBar {...base} syncStatus="error" savedAt={990_000} />);
    const badge = screen.getByText('Offline · unsaved changes');
    expect(badge).toBeInTheDocument();
    expect(badge.className).toContain('sync-error');
    expect(screen.queryByText(/^Saved/)).not.toBeInTheDocument();
  });

  // AC-2.4: no /api middleware (static build) → no save indicator at all, never an error.
  it('AC-2.4: renders no save indicator when syncStatus is unsupported', () => {
    render(<TopBar {...base} syncStatus="unsupported" savedAt={null} />);
    expect(document.querySelector('.saved')).toBeNull();
    expect(screen.queryByText(/Saved|Saving|Offline/)).not.toBeInTheDocument();
    // the rest of the editor topbar (deck title) still renders
    expect(screen.getByText('My Deck')).toBeInTheDocument();
  });

  // The ago-refresh interval only runs for a settled save with a timestamp.
  it('does not tick the ago label while saving', () => {
    render(<TopBar {...base} syncStatus="saving" savedAt={990_000} />);
    expect(screen.getByText('Saving…')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByText('Saving…')).toBeInTheDocument();
  });
});

describe('home search shortcut', () => {
  it('shows the platform shortcut and Ctrl+K focuses the search box', () => {
    render(<TopBar {...base} view="home" searchQuery="" onSearchChange={vi.fn()} />);
    const input = screen.getByPlaceholderText('Search decks and slides…');
    expect(input.parentElement.querySelector('.kbd').textContent).toBe('Ctrl+K');
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(document.activeElement).toBe(input);
  });

  it('does not grab Ctrl+K outside the home view', () => {
    render(<TopBar {...base} view="editor" />);
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(document.activeElement).toBe(document.body);
  });
});

describe('Settings toggle pressed state', () => {
  it('reports pressed=false in the editor and pressed=true in settings', () => {
    const { unmount } = render(<TopBar {...base} view="editor" />);
    expect(screen.getByRole('button', { name: 'Settings' }).getAttribute('aria-pressed')).toBe('false');
    unmount();
    render(<TopBar {...base} view="settings" />);
    expect(screen.getByRole('button', { name: 'Settings' }).getAttribute('aria-pressed')).toBe('true');
  });
});
