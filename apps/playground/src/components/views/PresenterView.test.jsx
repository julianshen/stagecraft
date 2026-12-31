import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { render, fireEvent, act } from '@testing-library/react';
import { stubLocalStorage } from '../../../../../tests/helpers/localStorage.js';
import { GENERAL_STORAGE_KEY } from '@stagecraft/react/lib/generalSettings.js';
import PresenterView from './PresenterView.jsx';
import { LayoutSizeProvider, layoutSizeFor } from '@stagecraft/react/ui/layoutSize.jsx';

const origRO = globalThis.ResizeObserver;
beforeAll(() => { globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }; });
afterAll(() => { globalThis.ResizeObserver = origRO; });

const deck = {
  title: 'D',
  sections: [{ id: 's1', name: 'Main', slides: ['a', 'b', 'c', 'd', 'e'] }],
  slides: [
    { id: 'a', layout: 'cover', title: 'Cover', transition: { type: 'fade', duration: 480 } },
    { id: 'b', layout: 'text', title: 'B' },
    { id: 'c', layout: 'text', title: 'C' },
    { id: 'd', layout: 'text', title: 'D4' },
    { id: 'e', layout: 'thanks', title: 'Thanks' },
  ],
};

const store = stubLocalStorage();

describe('PresenterView', () => {
  it('starts the clock at 00:00 and counts up', () => {
    vi.useFakeTimers();
    try {
      const { getByText } = render(<PresenterView deck={deck} onExit={vi.fn()} />);
      expect(getByText('00:00')).toBeTruthy();
      act(() => { vi.advanceTimersByTime(3000); });
      expect(getByText('00:03')).toBeTruthy();
    } finally { vi.useRealTimers(); }
  });

  it('derives elapsed time from the clock, so throttled timers cannot make it lag', () => {
    vi.useFakeTimers();
    try {
      const { getByText } = render(<PresenterView deck={deck} onExit={vi.fn()} />);
      // a backgrounded tab: wall time jumps 90 s but only one tick fires
      act(() => { vi.setSystemTime(Date.now() + 90_000); vi.advanceTimersByTime(1000); });
      expect(getByText('01:31')).toBeTruthy();
    } finally { vi.useRealTimers(); }
  });

  it('resets the clock to 00:00', () => {
    vi.useFakeTimers();
    try {
      const { getByText, getByRole } = render(<PresenterView deck={deck} onExit={vi.fn()} />);
      act(() => { vi.advanceTimersByTime(5000); });
      fireEvent.click(getByRole('button', { name: /reset/i }));
      expect(getByText('00:00')).toBeTruthy();
    } finally { vi.useRealTimers(); }
  });

  it('shows the talk target from Settings, and none by default', () => {
    const { queryByText, unmount } = render(<PresenterView deck={deck} onExit={vi.fn()} />);
    expect(queryByText(/target/)).toBeNull();
    unmount();
    store.set(GENERAL_STORAGE_KEY, JSON.stringify({ presentTarget: 20 }));
    const { getByText } = render(<PresenterView deck={deck} onExit={vi.fn()} />);
    expect(getByText(/target 20:00/)).toBeTruthy();
  });

  it('starts on the first slide (the cover), not the demo deep-link', () => {
    const { getByText } = render(<PresenterView deck={deck} onExit={vi.fn()} />);
    expect(getByText(/slide 1 of 5/)).toBeTruthy();
  });

  it('renders nothing for an empty deck', () => {
    const { container } = render(<PresenterView deck={null} onExit={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it('toggles a blackout overlay with the B key', () => {
    const { container } = render(<PresenterView deck={deck} onExit={vi.fn()} />);
    expect(container.querySelector('.presenter-blackout')).toBeNull();
    fireEvent.keyDown(window, { key: 'b' });
    expect(container.querySelector('.presenter-blackout')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'b' });
    expect(container.querySelector('.presenter-blackout')).toBeNull();
  });

  it('does not blackout on a modifier+B chord (e.g. Ctrl+Shift+B toggles the browser bookmarks bar)', () => {
    const { container } = render(<PresenterView deck={deck} onExit={vi.fn()} />);
    fireEvent.keyDown(window, { key: 'b', metaKey: true });        // a single chord — must be ignored
    expect(container.querySelector('.presenter-blackout')).toBeNull();
    fireEvent.keyDown(window, { key: 'B', ctrlKey: true, shiftKey: true }); // Ctrl+Shift+B too
    expect(container.querySelector('.presenter-blackout')).toBeNull();
    fireEvent.keyDown(window, { key: 'b' });                       // bare b still works
    expect(container.querySelector('.presenter-blackout')).toBeTruthy();
  });

  it('does not flicker blackout while the B key auto-repeats (held down)', () => {
    const { container } = render(<PresenterView deck={deck} onExit={vi.fn()} />);
    fireEvent.keyDown(window, { key: 'b' });               // intentional press → on
    fireEvent.keyDown(window, { key: 'b', repeat: true });  // OS auto-repeat → ignored (else it toggles off)
    expect(container.querySelector('.presenter-blackout')).toBeTruthy(); // still on, no flicker
  });

  it('clears the laser dot when toggled off, so re-enabling does not flash the old position', () => {
    const rect = { left: 0, top: 0, width: 800, height: 400, right: 800, bottom: 400 };
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect);
    try {
      const { container, getByText } = render(<PresenterView deck={deck} onExit={vi.fn()} />);
      const laserBtn = getByText(/Laser/).closest('button');
      fireEvent.click(laserBtn); // laser on
      const layer = container.querySelector('.laser-layer');
      fireEvent.pointerEnter(layer, { clientX: 400, clientY: 200 });
      fireEvent.pointerMove(layer, { clientX: 400, clientY: 200 });
      expect(container.querySelector('.laser-dot')).toBeTruthy(); // dot shows where the pointer is
      fireEvent.click(laserBtn); // laser off
      fireEvent.click(laserBtn); // laser on again — must start clean, no stale dot
      expect(container.querySelector('.laser-dot')).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it('toggles blackout from the control button too', () => {
    const { container, getByText } = render(<PresenterView deck={deck} onExit={vi.fn()} />);
    fireEvent.click(getByText(/Blackout/).closest('button'));
    expect(container.querySelector('.presenter-blackout')).toBeTruthy();
  });

  it('does not exit when blackout is dismissed — Esc still exits', () => {
    const onExit = vi.fn();
    render(<PresenterView deck={deck} onExit={onExit} />);
    fireEvent.keyDown(window, { key: 'b' }); // blackout on
    expect(onExit).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('stops laser tracking while blacked out (no capture layer behind the black)', () => {
    const { container, getByText } = render(<PresenterView deck={deck} onExit={vi.fn()} />);
    fireEvent.click(getByText(/Laser/).closest('button'));
    expect(container.querySelector('.laser-layer')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'b' }); // blackout on
    expect(container.querySelector('.laser-layer')).toBeNull(); // nothing to track under black
  });

  it('toggles the laser from the control button', () => {
    const { getByText } = render(<PresenterView deck={deck} onExit={vi.fn()} />);
    const laserBtn = getByText(/Laser/).closest('button');
    expect(laserBtn.className).not.toContain('active');
    fireEvent.click(laserBtn);
    expect(laserBtn.className).toContain('active');
  });

  it('plays the entering slide\'s transition on advance, and nothing when the slide has none', () => {
    const { container } = render(<PresenterView deck={deck} onExit={vi.fn()} />);
    const stageStyle = () => container.querySelector('.presenter-current > canvas').getAttribute('style') || '';
    expect(stageStyle()).toContain('present-fade 480ms ease both'); // slide a (cover) has a fade transition
    fireEvent.keyDown(window, { key: 'ArrowRight' });                // advance → slide b has no transition
    expect(stageStyle()).not.toContain('animation');                 // instant cut, no animation
  });
});

describe('PresenterView below the wide size', () => {
  const at = (width, height) => (
    <LayoutSizeProvider layout={layoutSizeFor(width, height)}>
      <PresenterView deck={deck} onExit={vi.fn()} />
    </LayoutSizeProvider>
  );
  const blackout = (container) => container.querySelector('.presenter-blackout');

  it('drops a blackout and the laser turned on while wide, so the slide is seen and touch can go on', () => {
    const view = render(at(1280, 800));
    fireEvent.keyDown(window, { key: 'b' });
    fireEvent.click(view.getByRole('button', { name: /Laser/ }));
    expect(blackout(view.container)).not.toBeNull();
    view.rerender(at(768, 1024));
    expect(blackout(view.container)).toBeNull();
    expect(view.container.querySelector('.laser-layer')).toBeNull();
    fireEvent.click(view.getByRole('button', { name: /^Next/ }));
    expect(blackout(view.container)).toBeNull();
    view.rerender(at(1280, 800));
    expect(blackout(view.container)).toBeNull();
    expect(view.container.querySelector('.laser-layer')).toBeNull();
  });

  it('does not black the screen out from the keyboard, where no control could bring it back', () => {
    const { container } = render(at(390, 844));
    fireEvent.keyDown(window, { key: 'b' });
    expect(blackout(container)).toBeNull();
  });
});

describe('PresenterView where the browser cannot go full screen (an iPhone in Safari)', () => {
  const phone = (props = {}) => (
    <LayoutSizeProvider layout={layoutSizeFor(390, 844)}>
      <PresenterView deck={deck} onExit={vi.fn()} {...props} />
    </LayoutSizeProvider>
  );

  it('says how to get the whole screen, once, until dismissed', () => {
    const view = render(phone({ fullscreen: false }));
    expect(view.getByText(/Add to Home Screen/)).toBeInTheDocument();
    fireEvent.click(view.getByRole('button', { name: 'Dismiss' }));
    expect(view.queryByText(/Add to Home Screen/)).toBeNull();
    view.unmount();
    const again = render(phone({ fullscreen: false }));
    expect(again.queryByText(/Add to Home Screen/)).toBeNull();
  });

  it('says nothing where the show is already full screen or runs as a Home Screen app', () => {
    const view = render(phone({ fullscreen: true }));
    expect(view.queryByText(/Add to Home Screen/)).toBeNull();
  });
});
