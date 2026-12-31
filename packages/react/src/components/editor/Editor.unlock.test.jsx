// Editor's half of Unlock layout: the unlocked slide (core lib/unlockLayout.js, its look held in a real
// browser by tests/unlock-layout.browser.test.jsx) replaces the layout slide as one undo step, and only when every element
// passes the gate. jsdom has no canvas to measure text on, so the unlocking is stood in for here.
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const unlocked = { current: null };
const calls = [];
vi.mock('@stagecraft/renderer/canvas/paint.js', async (original) => ({ ...(await original()), envMetrics: (env) => { envs.push(env); return metrics.current; } }));
const metrics = { current: null }, envs = [];
vi.mock('@stagecraft/core/lib/unlockLayout.js', async (original) => ({
  ...(await original()),
  unlockSlide: (...args) => { calls.push(args); return unlocked.current; },
}));
// (What draws the slide would use the same stand-in for metrics.)
vi.mock('../ui/SlidePicture.jsx', () => ({ default: () => null }));
vi.mock('./SlideSurface.jsx', () => ({ default: () => null }));
const { default: Editor } = await import('./Editor.jsx');
const { default: SlideEditor } = await import('./SlideEditor.jsx');
const { sharedPaintEnv } = await import('@stagecraft/renderer/canvas/assets.js');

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
  unlocked.current = result;
  const onDeckChange = vi.fn();
  render(
    <div className="stagecraft-editor">
      <Editor deck={deck()} onDeckChange={onDeckChange} accent="indigo" layoutVariant="standard" density="comfortable" onPresent={vi.fn()} onOpenExport={vi.fn()} />
    </div>,
  );
  return { onDeckChange, press: () => userEvent.click(screen.getByRole('button', { name: 'Unlock layout' })) };
}

describe('Editor: Unlock layout', () => {
  beforeEach(() => { unlocked.current = null; calls.length = 0; envs.length = 0; metrics.current = {}; });

  it('replaces the slide with the unlocked Blank slide as its own undo step', async () => {
    const { onDeckChange, press } = unlockWith(good);
    await press();
    expect(onDeckChange).toHaveBeenCalledTimes(1);
    const [update, options] = onDeckChange.mock.calls[0];
    expect(options).toEqual({ isolated: true });
    expect(update(deck()).slides).toEqual([good]);
    // The slide in its place in the deck, at the deck's height.
    expect(calls).toEqual([[expect.objectContaining({ id: 'c', layout: 'cover' }), { deck: expect.objectContaining({ title: 'Deck' }), sectionName: 'Sec', num: 1, total: 1, height: 1080 }, metrics.current]]);
  });

  it('measures text afresh each time, in the fonts there are by then', async () => {
    const { press } = unlockWith(null);
    await press();
    await press();
    expect(new Set([...envs, sharedPaintEnv]).size).toBe(3);
  });

  it('changes nothing where there is no canvas to measure text on', async () => {
    metrics.current = null;
    const { onDeckChange, press } = unlockWith(good);
    await press();
    expect(calls).toEqual([]);
    expect(onDeckChange).not.toHaveBeenCalled();
  });

  it.each([
    ['an element the gate refuses', { ...good, elements: [{ ...good.elements[0], color: 'white' }] }],
    ['a background that is not hex', { ...good, bgColor: 'oklch(0.2 0 0)' }],
    ['a layout other than Blank', { ...good, layout: 'cover' }],
    ['two elements with one id', { ...good, elements: [good.elements[0], { ...good.elements[0], x: 10 }] }],
    ['nothing unlocked', null],
  ])('changes nothing for %s', async (_, result) => {
    const { onDeckChange, press } = unlockWith(result);
    await press();
    expect(calls).toHaveLength(1); // the slide was unlocked; what came back was refused
    expect(onDeckChange).not.toHaveBeenCalled();
  });
});

describe('Editor: where Unlock layout is offered', () => {
  it.each([[vi.fn(), 1], [undefined, 0]])('is offered by SlideEditor where the host takes the unlocked slide', (onUnlockLayout, offered) => {
    render(<div className="stagecraft-editor"><SlideEditor deck={deck()} callbacks={{ onUnlockLayout }} /></div>);
    expect(screen.queryAllByRole('button', { name: 'Unlock layout' })).toHaveLength(offered);
  });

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
