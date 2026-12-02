import { describe, it, expect, vi, beforeEach } from 'vitest';
import { StrictMode } from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { AiDeckModal } from './AiDeckModal.jsx';

const draftOutline = vi.hoisted(() => vi.fn());
const buildDeck = vi.hoisted(() => vi.fn());
vi.mock('../../lib/aiDeck.js', () => ({ draftOutline, buildDeck }));

const outline = {
  title: 'Q3 Review',
  slides: [
    { layout: 'cover', title: 'Q3 Review', brief: 'Opening' },
    { layout: 'kpi', title: 'Numbers', brief: 'KPIs' },
    { layout: 'thanks', title: 'Thanks', brief: '' },
  ],
};

beforeEach(() => { draftOutline.mockReset(); buildDeck.mockReset(); });

function typeTopic(value = 'our Q3 results') {
  fireEvent.change(screen.getByLabelText('Deck topic'), { target: { value } });
}

describe('AiDeckModal', () => {
  it('drafts an outline from the topic and shows it for review', async () => {
    draftOutline.mockResolvedValue(outline);
    render(<AiDeckModal onClose={vi.fn()} onCreate={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Draft outline/ })).toBeDisabled();
    typeTopic();
    fireEvent.click(screen.getByRole('button', { name: /Draft outline/ }));
    expect(draftOutline).toHaveBeenCalledWith('our Q3 results');
    expect(await screen.findByText('Numbers')).toBeInTheDocument();
    expect(screen.getByText('Q3 Review', { selector: 'h4' })).toBeInTheDocument();
  });

  it('lets the user drop outline slides before generating', async () => {
    draftOutline.mockResolvedValue(outline);
    buildDeck.mockResolvedValue({ slides: [] });
    render(<AiDeckModal onClose={vi.fn()} onCreate={vi.fn()} />);
    typeTopic();
    fireEvent.click(screen.getByRole('button', { name: /Draft outline/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Numbers' }));
    fireEvent.click(screen.getByRole('button', { name: /Generate 2 slides/ }));
    await waitFor(() => expect(buildDeck).toHaveBeenCalled());
    expect(buildDeck.mock.calls[0][0].slides.map((s) => s.title)).toEqual(['Q3 Review', 'Thanks']);
  });

  it('generates the slides with live progress and hands the deck to onCreate', async () => {
    draftOutline.mockResolvedValue(outline);
    let progress;
    let finish;
    buildDeck.mockImplementation((o, { onProgress }) => { progress = onProgress; return new Promise((r) => { finish = r; }); });
    const onCreate = vi.fn(async () => {});
    render(<AiDeckModal onClose={vi.fn()} onCreate={onCreate} />);
    typeTopic();
    fireEvent.click(screen.getByRole('button', { name: /Draft outline/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Generate 3 slides/ }));
    await waitFor(() => expect(buildDeck).toHaveBeenCalled());
    act(() => progress(1, 3));
    expect(await screen.findByText(/Generating slide 2 of 3/)).toBeInTheDocument();
    const deck = { title: 'Q3 Review', slides: [] };
    act(() => finish(deck));
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith(deck));
  });

  it('shows a readable error and stays open when the AI call fails', async () => {
    draftOutline.mockRejectedValue(Object.assign(new Error('x'), { reason: 'unconfigured' }));
    const onClose = vi.fn();
    render(<AiDeckModal onClose={onClose} onCreate={vi.fn()} />);
    typeTopic();
    fireEvent.click(screen.getByRole('button', { name: /Draft outline/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/No API key configured/);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Draft outline/ })).toBeEnabled(); // can retry
  });

  it('reports an unusable outline in words', async () => {
    draftOutline.mockRejectedValue(Object.assign(new Error('x'), { reason: 'outline' }));
    render(<AiDeckModal onClose={vi.fn()} onCreate={vi.fn()} />);
    typeTopic();
    fireEvent.click(screen.getByRole('button', { name: /Draft outline/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('usable outline');
  });

  it('returns to the outline with an error when generation fails', async () => {
    draftOutline.mockResolvedValue(outline);
    buildDeck.mockRejectedValue(Object.assign(new Error('x'), { reason: 'rate-limit' }));
    render(<AiDeckModal onClose={vi.fn()} onCreate={vi.fn()} />);
    typeTopic();
    fireEvent.click(screen.getByRole('button', { name: /Draft outline/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Generate 3 slides/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/rate-limiting/);
    expect(screen.getByRole('button', { name: /Generate 3 slides/ })).toBeEnabled();
  });

  it('goes back from the outline to edit the topic, and closes on Cancel', async () => {
    draftOutline.mockResolvedValue(outline);
    const onClose = vi.fn();
    render(<AiDeckModal onClose={onClose} onCreate={vi.fn()} />);
    typeTopic('launch plan');
    fireEvent.click(screen.getByRole('button', { name: /Draft outline/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }));
    expect(screen.getByLabelText('Deck topic')).toHaveValue('launch plan');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('keeps the generated deck when saving fails, and retries only the save', async () => {
    draftOutline.mockResolvedValue(outline);
    const deck = { title: 'Q3 Review', slides: [] };
    buildDeck.mockResolvedValue(deck);
    const onCreate = vi.fn().mockRejectedValueOnce(new Error('The deck library did not accept the new deck.')).mockResolvedValueOnce();
    render(<AiDeckModal onClose={vi.fn()} onCreate={onCreate} />);
    typeTopic();
    fireEvent.click(screen.getByRole('button', { name: /Draft outline/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Generate 3 slides/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('did not accept the new deck');
    fireEvent.click(screen.getByRole('button', { name: 'Retry save' }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(2));
    expect(buildDeck).toHaveBeenCalledTimes(1);
    expect(onCreate).toHaveBeenLastCalledWith(deck);
  });

  it('resumes generation from the slides that already succeeded', async () => {
    draftOutline.mockResolvedValue(outline);
    const done = [{ id: 'a' }, { id: 'b' }];
    buildDeck
      .mockRejectedValueOnce(Object.assign(new Error('x'), { reason: 'rate-limit', partial: done }))
      .mockResolvedValueOnce({ slides: [] });
    render(<AiDeckModal onClose={vi.fn()} onCreate={vi.fn(async () => {})} />);
    typeTopic();
    fireEvent.click(screen.getByRole('button', { name: /Draft outline/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Generate 3 slides/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/rate-limiting/);
    // the outline is frozen once slides exist, so the resume stays aligned
    expect(screen.queryByRole('button', { name: /^Remove / })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Resume (2 of 3 done)' }));
    await waitFor(() => expect(buildDeck).toHaveBeenCalledTimes(2));
    expect(buildDeck.mock.calls[1][1].done).toBe(done);
  });

  it('dismisses only from the topic step, and never discards a drafted outline', async () => {
    draftOutline.mockResolvedValue(outline);
    const onClose = vi.fn();
    render(<AiDeckModal onClose={onClose} onCreate={vi.fn()} />);
    // The topic step dismisses through the dialog's own channels (Escape here; Radix routes a backdrop
    // pointerdown to the same onOpenChange, which jsdom cannot dispatch).
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    onClose.mockClear();
    typeTopic();
    fireEvent.click(screen.getByRole('button', { name: /Draft outline/ }));
    await screen.findByText('Numbers');
    // Once an outline exists the dialog refuses both dismissal channels (the guard is on
    // onEscapeKeyDown and onInteractOutside alike; Escape is the one jsdom can dispatch).
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('swallows Escape while a request is in flight or an outline exists, so the app cannot close it', async () => {
    draftOutline.mockResolvedValue(outline);
    let finish;
    buildDeck.mockImplementation(() => new Promise((r) => { finish = r; }));
    const appEscape = vi.fn();
    window.addEventListener('keydown', appEscape); // stands in for App's window listener
    try {
      render(<AiDeckModal onClose={vi.fn()} onCreate={vi.fn(async () => {})} />);
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(appEscape).toHaveBeenCalledTimes(1); // topic step: Escape may close
      typeTopic();
      fireEvent.click(screen.getByRole('button', { name: /Draft outline/ }));
      await screen.findByText('Numbers');
      fireEvent.keyDown(window, { key: 'Escape' });
      fireEvent.click(screen.getByRole('button', { name: /Generate 3 slides/ }));
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(appEscape).toHaveBeenCalledTimes(1);
      act(() => finish({ slides: [] }));
    } finally {
      window.removeEventListener('keydown', appEscape);
    }
  });

  it('never creates a deck if it is unmounted while generating', async () => {
    draftOutline.mockResolvedValue(outline);
    let finish;
    buildDeck.mockImplementation(() => new Promise((r) => { finish = r; }));
    const onCreate = vi.fn(async () => {});
    const { unmount } = render(<AiDeckModal onClose={vi.fn()} onCreate={onCreate} />);
    typeTopic();
    fireEvent.click(screen.getByRole('button', { name: /Draft outline/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Generate 3 slides/ }));
    await waitFor(() => expect(buildDeck).toHaveBeenCalled());
    unmount();
    await act(async () => { finish({ slides: [] }); });
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('works under React.StrictMode (the dev double mount must not leave it "unmounted")', async () => {
    draftOutline.mockResolvedValue(outline);
    render(<StrictMode><AiDeckModal onClose={vi.fn()} onCreate={vi.fn()} /></StrictMode>);
    typeTopic();
    fireEvent.click(screen.getByRole('button', { name: /Draft outline/ }));
    expect(await screen.findByText('Numbers')).toBeInTheDocument();
  });
});
