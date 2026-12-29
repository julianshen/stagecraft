// MOBILE Z: zooming the slide past fit. On a phone two fingers pinch the slide (fit … 400 %) and pan it, a
// "Fit" button puts it back, and a second finger landing ends a one-finger gesture without committing it. On a
// desktop the zoom buttons go past the area's width and a trackpad pinch (a wheel event with ctrlKey) zooms;
// the slide area scrolls instead of cutting the slide off.
import React, { useImperativeHandle } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { commands } from 'vitest/browser';

import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { useDeckHistory } from '../packages/react/src/hooks/useDeckHistory.js';
import { injectChromeSheets } from './helpers/chromeCss.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import { settledRect } from './helpers/settled.js';
import { SURFACES, useSurface } from './helpers/slideSurfaces.js';

beforeAll(() => injectChromeSheets(slidesCss));
useDesktopPage();
afterEach(cleanup);

const box = { id: 'b1', type: 'rect', x: 760, y: 440, w: 400, h: 200, fill: '#4f46e5' };
const deck = { theme: 'indigo', title: 'Deck', sections: [{ id: 'sec', name: 'Main', slides: ['one'] }], slides: [{ id: 'one', layout: 'blank', elements: [box] }] };

const Live = React.forwardRef(function Live({ width, height, tokens }, ref) {
  const history = useDeckHistory(deck);
  useImperativeHandle(ref, () => history, [history]);
  return (
    <div style={{ position: 'fixed', left: 0, top: 0, width, height }}>
      <StagecraftEditor deck={history.deck} onDeckChange={history.commit} onUndo={history.undo} onRedo={history.redo}
        canUndo={history.canUndo} canRedo={history.canRedo} keyboardScope="window" style={{ height: '100%', ...tokens }} />
    </div>
  );
});
async function open(surface, width, height, tokens) {
  const live = React.createRef();
  const view = render(<Live ref={live} width={width} height={height} tokens={tokens} />);
  const inner = () => view.container.querySelector('.canvas-inner');
  const frame = () => view.container.querySelector('.slide-frame');
  await surface.ready();
  await settledRect(() => frame().getBoundingClientRect());
  return { ...view, inner, frame, el: () => live.current.deck.slides[0].elements[0], history: () => live.current };
}
const rectOf = (node) => node.getBoundingClientRect();
// The middle of the box, which is the slide's too, once a press there would find it.
async function shapePoint(surface, view) {
  const middle = () => { const r = rectOf(view.frame()); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  await waitFor(() => expect(surface.elementAt(middle())).toBe('b1'));
  return middle();
}
// Two fingers either side of (x, y), `gap` apart, spread to `to` apart, then lifted.
const pinch = (x, y, gap, to) => [
  { down: 'a', x: x - gap / 2, y }, { down: 'b', x: x + gap / 2, y },
  { move: 'a', x: x - (gap + to) / 4, y }, { move: 'b', x: x + (gap + to) / 4, y },
  { move: 'a', x: x - to / 2, y }, { move: 'b', x: x + to / 2, y },
  { up: 'a' }, { up: 'b' },
];

describe.each(SURFACES)('zooming on a phone (390 × 844), %s', (_, surface) => {
  useSurface(surface);

  it('zooms the slide by the spread of two fingers, about the point between them, and the area scrolls', async () => {
    const view = await open(surface, 390, 844);
    const before = rectOf(view.frame());
    const x = before.left + before.width * 0.3;
    const y = before.top + before.height * 0.5;
    await commands.touchGesture(pinch(x, y, 60, 180));
    await waitFor(() => expect(rectOf(view.frame()).width).toBeCloseTo(before.width * 3, -1));
    const after = rectOf(view.frame());
    expect((x - after.left) / after.width).toBeCloseTo(0.3, 1);
    expect((y - after.top) / after.height).toBeCloseTo(0.5, 1);
    expect(view.inner().scrollWidth).toBeGreaterThan(view.inner().clientWidth);
  });

  it('keeps the zoom between fit and 400 %', async () => {
    const view = await open(surface, 390, 844);
    const fit = rectOf(view.frame()).width;
    const mid = rectOf(view.frame());
    const x = mid.left + mid.width / 2, y = mid.top + mid.height / 2;
    await commands.touchGesture(pinch(x, y, 160, 40));
    expect(rectOf(view.frame()).width).toBeCloseTo(fit, 0);
    await commands.touchGesture(pinch(x, y, 20, 300));
    await waitFor(() => expect(rectOf(view.frame()).width).toBeCloseTo(fit * 4, -1));
  });

  it('pans the zoomed slide with two fingers moved together', async () => {
    const view = await open(surface, 390, 844);
    const r = rectOf(view.frame());
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    await commands.touchGesture(pinch(x, y, 60, 180));
    await waitFor(() => expect(view.inner().scrollLeft).toBeGreaterThan(0));
    const left = view.inner().scrollLeft;
    await commands.touchGesture([
      { down: 'a', x: x - 40, y }, { down: 'b', x: x + 40, y },
      { move: 'a', x: x + 20, y }, { move: 'b', x: x + 100, y },
      { move: 'a', x: x + 60, y }, { move: 'b', x: x + 140, y },
    ]);
    await waitFor(() => expect(view.inner().scrollLeft).toBeCloseTo(left - 100, -1));
  });

  it('keeps the zoom while two fingers moved together in each sample pan the slide', async () => {
    const view = await open(surface, 390, 844);
    const r = rectOf(view.frame());
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    await commands.touchGesture(pinch(x, y, 80, 160));
    await waitFor(() => expect(rectOf(view.frame()).width).toBeCloseTo(r.width * 2, -1));
    const zoomed = rectOf(view.frame()).width;
    const left = view.inner().scrollLeft;
    const steps = [{ down: 'a', x: x - 40, y }, { down: 'b', x: x + 40, y }];
    for (let i = 1; i <= 7; i += 1) {
      steps.push({ move: { a: { x: x - 40 + 10 * i, y }, b: { x: x + 40 + 10 * i, y } } }, { hold: 70 });
    }
    await commands.touchGesture(steps);
    await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });
    expect(rectOf(view.frame()).width).toBeCloseTo(zoomed, 0);
    expect(view.inner().scrollLeft).toBeCloseTo(left - 70, -1);
  });

  it('offers Fit while zoomed, which returns the slide to fit', async () => {
    const view = await open(surface, 390, 844);
    const fit = rectOf(view.frame()).width;
    expect(screen.queryByRole('button', { name: /Fit slide/ })).toBeNull();
    const r = rectOf(view.frame());
    await commands.touchGesture(pinch(r.left + r.width / 2, r.top + r.height / 2, 60, 180));
    const button = await screen.findByRole('button', { name: /Fit slide/ });
    expect(button).toHaveTextContent('300%');
    await userEvent.setup().click(button);
    await waitFor(() => expect(rectOf(view.frame()).width).toBeCloseTo(fit, 0));
    expect(screen.queryByRole('button', { name: /Fit slide/ })).toBeNull();
  });

  // The button is as tall as a control of the density in use, and never under 36 px.
  it.each([
    ['the default sizes', undefined, 36],
    ['touch sizes', { '--ctrl-h': '44px' }, 44],
  ])('draws Fit tall enough to press at %s, on the slide area and pressable', async (_name, tokens, height) => {
    const view = await open(surface, 390, 844, tokens);
    const r = rectOf(view.frame());
    await commands.touchGesture(pinch(r.left + r.width / 2, r.top + r.height / 2, 60, 180));
    const button = await screen.findByRole('button', { name: /Fit slide/ });
    const b = rectOf(button);
    const area = rectOf(view.container.querySelector('.canvas-area'));
    expect(b.height).toBe(height);
    expect(b.width).toBeGreaterThanOrEqual(height);
    expect(b.top).toBeGreaterThanOrEqual(area.top);
    expect(b.right).toBeLessThanOrEqual(area.right);
    expect(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2).closest('button')).toBe(button);
  });

  it('ends a one-finger drag when a second finger lands, and commits nothing', async () => {
    const view = await open(surface, 390, 844);
    const on = await shapePoint(surface, view);
    await commands.touchGesture([
      { down: 'a', x: on.x, y: on.y }, { move: 'a', x: on.x + 20, y: on.y }, { move: 'a', x: on.x + 40, y: on.y },
      { down: 'b', x: on.x + 40, y: on.y + 80 },
      { move: 'a', x: on.x + 60, y: on.y }, { move: 'b', x: on.x + 60, y: on.y + 100 },
      { up: 'a' }, { up: 'b' },
    ]);
    expect(view.el()).toMatchObject({ x: box.x, y: box.y });
  });

  it('still moves an element with one finger', async () => {
    const view = await open(surface, 390, 844);
    const on = await shapePoint(surface, view);
    await commands.touchGesture([on, { x: on.x + 20, y: on.y }, { x: on.x + 40, y: on.y }]);
    await waitFor(() => expect(view.el().x).toBeGreaterThan(box.x + 100));
  });
});

describe.each(SURFACES)('fingers that join or leave a gesture on a phone (390 × 844), %s', (_, surface) => {
  useSurface(surface);

  it.each([['the second finger', ['b', 'a']], ['the first finger', ['a', 'b']]])(
    'ends a drag when a second finger lands outside the slide area, lifting %s first, and commits nothing',
    async (_name, order) => {
      const view = await open(surface, 390, 844);
      const on = await shapePoint(surface, view);
      const undo = rectOf(screen.getByTitle('Undo'));
      await commands.touchGesture([
        { down: 'a', x: on.x, y: on.y }, { move: 'a', x: on.x + 20, y: on.y }, { move: 'a', x: on.x + 40, y: on.y },
        { down: 'b', x: undo.left + undo.width / 2, y: undo.top + undo.height / 2 },
        { move: 'a', x: on.x + 60, y: on.y + 30 },
        { up: order[0] }, { move: order[1], x: on.x + 80, y: on.y + 40 }, { up: order[1] },
      ]);
      expect(view.el()).toMatchObject({ x: box.x, y: box.y });
      expect(view.history().canUndo).toBe(false);
      await commands.touchGesture([on, { x: on.x + 20, y: on.y }, { x: on.x + 40, y: on.y }]);
      await waitFor(() => expect(view.el().x).toBeGreaterThan(box.x + 100));
    },
  );

  it('keeps the zoom when a third finger joins and one of the first two leaves', async () => {
    const view = await open(surface, 390, 844);
    const r = rectOf(view.frame());
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    await commands.touchGesture([
      { down: 'a', x: x - 40, y }, { down: 'b', x: x + 40, y },
      { move: 'a', x: x - 60, y }, { move: 'b', x: x + 60, y },
      { move: 'a', x: x - 80, y }, { move: 'b', x: x + 80, y },
      { down: 'c', x: x + 100, y: y + 60 },
      { up: 'a' },
      { move: 'b', x: x + 82, y }, { move: 'c', x: x + 102, y: y + 60 },
    ]);
    await waitFor(() => expect(rectOf(view.frame()).width).toBeCloseTo(r.width * 2, -1));
  });

  it('keeps the zoom when the two fingers left after a third joined move together in one sample', async () => {
    const view = await open(surface, 390, 844);
    const r = rectOf(view.frame());
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    await commands.touchGesture(pinch(x, y, 80, 160));
    await waitFor(() => expect(rectOf(view.frame()).width).toBeCloseTo(r.width * 2, -1));
    const zoomed = rectOf(view.frame()).width;
    await commands.touchGesture([
      { down: 'a', x: x - 80, y }, { down: 'b', x: x, y },
      { down: 'c', x: x + 70, y },
      { up: 'a' },
      { move: { b: { x: x + 2, y }, c: { x: x + 72, y } } }, { hold: 70 },
      { move: { b: { x: x + 4, y }, c: { x: x + 74, y } } }, { hold: 70 },
      { move: { b: { x: x + 6, y }, c: { x: x + 76, y } } }, { hold: 70 },
    ]);
    await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });
    expect(rectOf(view.frame()).width).toBeCloseTo(zoomed, 0);
  });

  it('fits the slide again on a double tap on the area around it', async () => {
    const view = await open(surface, 390, 844);
    const fit = rectOf(view.frame()).width;
    const r = rectOf(view.frame());
    await commands.touchGesture(pinch(r.left + r.width / 2, r.top + r.height / 2, 80, 160));
    await waitFor(() => expect(rectOf(view.frame()).width).toBeCloseTo(fit * 2, -1));
    const area = rectOf(view.inner());
    const zoomed = rectOf(view.frame());
    const grey = { x: area.left + area.width / 2, y: (area.top + Math.max(area.top, zoomed.top)) / 2 + 2 };
    expect(zoomed.top).toBeGreaterThan(area.top + 8);
    // Both taps in one input sequence, as a hand makes them: two separate gestures each set up their own input
    // session, which can take longer than the double tap's window.
    await commands.touchGesture([{ down: 'a', ...grey }, { up: 'a' }, { down: 'b', ...grey }, { up: 'b' }]);
    await waitFor(() => expect(rectOf(view.frame()).width).toBeCloseTo(fit, 0));
  });

  it('leaves the selection as it was when a pinch starts on an element', async () => {
    const view = await open(surface, 390, 844);
    const on = await shapePoint(surface, view);
    await commands.touchGesture([
      { down: 'a', x: on.x, y: on.y }, { down: 'b', x: on.x + 60, y: on.y + 60 },
      { move: 'a', x: on.x - 20, y: on.y - 20 }, { move: 'b', x: on.x + 80, y: on.y + 80 },
    ]);
    expect(surface.handles()).toBe(0);
  });
});

describe.each(SURFACES)('zooming on a desktop (1280 × 800), %s', (_, surface) => {
  useSurface(surface);

  const zoomLabel = () => within(document.querySelector('.statusbar')).getByText(/^\d+%$/).textContent;

  it('lets Zoom in pass the width of the area, and the area scrolls to the rest of the slide', async () => {
    const view = await open(surface, 1280, 800);
    const user = userEvent.setup();
    for (let i = 0; i < 8; i += 1) await user.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(zoomLabel()).toBe('126%');
    await waitFor(() => expect(rectOf(view.frame()).width).toBeGreaterThan(view.inner().clientWidth));
    expect(view.inner().scrollWidth).toBeGreaterThan(view.inner().clientWidth);
  });

  // The rulers frame the slide area: a zoomed slide scrolled to its far side goes under them, not over.
  it('keeps the rulers above a zoomed slide scrolled past them', async () => {
    const view = await open(surface, 1280, 800);
    const user = userEvent.setup();
    for (let i = 0; i < 8; i += 1) await user.click(screen.getByRole('button', { name: 'Zoom in' }));
    await waitFor(() => expect(view.inner().scrollWidth).toBeGreaterThan(view.inner().clientWidth));
    view.inner().scrollLeft = view.inner().scrollWidth;
    const rulers = [...view.container.querySelectorAll('.canvas-ruler')];
    expect(rulers).toHaveLength(2);
    const slide = rectOf(view.frame());
    for (const ruler of rulers) {
      const r = rectOf(ruler);
      // The slide reaches across this ruler's strip, so the ruler is what would be covered.
      expect(slide.left).toBeLessThan(r.left);
      for (const f of [0.25, 0.5, 0.75]) {
        const top = document.elementFromPoint(r.left + (r.width > r.height ? r.width * f : r.width / 2), r.top + (r.height > r.width ? r.height * f : r.height / 2));
        expect(ruler.contains(top), `${ruler.className} at ${f}`).toBe(true);
      }
    }
  });

  it('zooms with a trackpad pinch over the slide', async () => {
    const view = await open(surface, 1280, 800);
    const r = rectOf(view.frame());
    const at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true };
    const event = new WheelEvent('wheel', { ...at, deltaY: -50, ctrlKey: true });
    view.inner().dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => expect(Number.parseInt(zoomLabel(), 10)).toBeGreaterThan(62));
  });
});
