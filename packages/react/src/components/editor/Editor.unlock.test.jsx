// Editor's half of Unlock layout: the measured slide (lib/unlockLayout.js, measured in a real browser in
// tests/unlock-layout.browser.test.jsx) replaces the layout slide as one undo step, and only when every element
// passes the gate. jsdom cannot lay a slide out, so the measurement is stood in for here.
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const measured = { current: null };
const calls = { measure: 0 };
vi.mock('../../lib/unlockLayout.js', async (original) => ({
  ...(await original()),
  measureUnlocked: () => { calls.measure += 1; return measured.current; },
}));
const { default: Editor } = await import('./Editor.jsx');

const origRO = globalThis.ResizeObserver;
beforeAll(() => { globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }; });
afterAll(() => { globalThis.ResizeObserver = origRO; });

const deck = () => ({
  theme: 'indigo', title: 'Deck',
  sections: [{ id: 'sec1', name: 'Sec', slides: ['c'] }],
  slides: [{ id: 'c', layout: 'cover', title: 'Hello' }],
});
const good = { id: 'c', title: 'Hello', layout: 'blank', bgColor: '#15171c', elements: [{ id: 'c-u1', type: 'text', x: 80, y: 600, w: 900, h: 120, content: 'Hello', color: '#ffffff' }] };

function unlockWith(result) {
  measured.current = result;
  const onDeckChange = vi.fn();
  render(
    <div className="stagecraft-editor">
      <Editor deck={deck()} onDeckChange={onDeckChange} accent="indigo" layoutVariant="standard" density="comfortable" onPresent={vi.fn()} onOpenExport={vi.fn()} />
    </div>,
  );
  return { onDeckChange, press: () => userEvent.click(screen.getByRole('button', { name: 'Unlock layout' })) };
}

describe('Editor: Unlock layout', () => {
  beforeEach(() => { measured.current = null; calls.measure = 0; });

  it('replaces the slide with the measured Blank slide as its own undo step', async () => {
    const { onDeckChange, press } = unlockWith(good);
    await press();
    expect(onDeckChange).toHaveBeenCalledTimes(1);
    const [update, options] = onDeckChange.mock.calls[0];
    expect(options).toEqual({ isolated: true });
    expect(update(deck()).slides).toEqual([good]);
  });

  it.each([
    ['an element the gate refuses', { ...good, elements: [{ ...good.elements[0], color: 'white' }] }],
    ['a background that is not hex', { ...good, bgColor: 'oklch(0.2 0 0)' }],
    ['a layout other than Blank', { ...good, layout: 'cover' }],
    ['two elements with one id', { ...good, elements: [good.elements[0], { ...good.elements[0], x: 10 }] }],
    ['nothing measured', null],
  ])('changes nothing for %s', async (_, result) => {
    const { onDeckChange, press } = unlockWith(result);
    await press();
    expect(calls.measure).toBe(1); // the slide was measured; what came back was refused
    expect(onDeckChange).not.toHaveBeenCalled();
  });
});

describe('Editor: where Unlock layout is offered', () => {
  it.each(['chart', 'roadmap', 'blank'])('is not offered on a %s slide', (layout) => {
    const onDeckChange = vi.fn();
    const one = { ...deck(), slides: [{ id: 'c', layout, title: 'Hello' }] };
    render(
      <div className="stagecraft-editor">
        <Editor deck={one} onDeckChange={onDeckChange} accent="indigo" layoutVariant="standard" density="comfortable" onPresent={vi.fn()} onOpenExport={vi.fn()} />
      </div>,
    );
    expect(screen.queryByRole('button', { name: 'Unlock layout' })).toBeNull();
    expect(screen.getByRole('tabpanel')).toBeInTheDocument();
  });
});
