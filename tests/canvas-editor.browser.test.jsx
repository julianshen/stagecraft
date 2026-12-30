// The canvas editor (docs/CANVAS-EDITOR.md, K5): the slide being edited, drawn and selected on a Konva stage, as it
// is by default. The gestures themselves are useSlideGestures.test.js's.
import React, { useImperativeHandle } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Konva from 'konva/lib/Core.js';
import { commands } from 'vitest/browser';
import '@stagecraft/react/styles.css';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';
import { HIT_MIN, SLIDE_W } from '@stagecraft/core/lib/elements.js';
import { sharedPaintEnv } from '@stagecraft/renderer/canvas/assets.js';
import { StagecraftEditor } from '@stagecraft/react';
import { useDeckHistory } from '@stagecraft/react/hooks/useDeckHistory.js';
import { generalSettings } from '@stagecraft/react/lib/generalSettings.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import { cssRgba, near, solidPng } from './helpers/pixels.js';
import { settledRect } from './helpers/settled.js';
import { pressAt } from './helpers/slideSurfaces.js';

useDesktopPage();
afterEach(() => { cleanup(); localStorage.clear(); });

const RED = [255, 0, 0], BLUE = [0, 0, 255], WHITE = [255, 255, 255];
const SELECTED = cssRgba('oklch(0.62 0.2 265)'), GUIDE = cssRgba('oklch(0.62 0.2 25)');
const A = { id: 'a', type: 'rect', x: 200, y: 200, w: 400, h: 200, fill: '#ff0000' };
const B = { id: 'b', type: 'rect', x: 1000, y: 600, w: 400, h: 200, fill: '#0000ff' };
const deckOf = (elements, slide, deck) => ({
  theme: 'indigo', title: 'Deck', sections: [{ id: 'sec', name: 'Main', slides: ['one'] }],
  slides: [{ id: 'one', layout: 'blank', elements, ...slide }], ...deck,
});

const Live = React.forwardRef(function Live({ deck, width, height }, ref) {
  const history = useDeckHistory(deck);
  useImperativeHandle(ref, () => history, [history]);
  return (
    <div style={{ position: 'fixed', left: 0, top: 0, width, height }}>
      <StagecraftEditor deck={history.deck} onDeckChange={history.commit} onUndo={history.undo} onRedo={history.redo}
        canUndo={history.canUndo} canRedo={history.canRedo} keyboardScope="window" style={{ height: '100%' }} />
    </div>
  );
});

async function open(elements, { width = 1440, height = 900, slide, deck } = {}) {
  const live = React.createRef();
  const { container } = render(<Live ref={live} deck={deckOf(elements, slide, deck)} width={width} height={height} />);
  const find = (selector) => container.querySelector(selector);
  const rect = (selector) => find(selector).getBoundingClientRect();
  await waitFor(() => expect(find('.slide-stage canvas')).not.toBeNull(), { timeout: 10_000 });
  await settledRect(() => [rect('.slide-frame'), rect('.slide-stage')]);
  const view = {
    container, find, rect,
    canvases: () => [...container.querySelectorAll('.slide-stage canvas')],
    // The screen point of a slide point.
    at: (x, y) => { const r = rect('.slide-frame'), k = r.width / SLIDE_W; return { clientX: r.left + x * k, clientY: r.top + y * k }; },
    // The colour each layer has at a slide point, off by some screen px: background, elements, overlay.
    layers(x, y, dx = 0, dy = 0) {
      const { clientX, clientY } = view.at(x, y);
      return view.canvases().map((canvas) => {
        const r = canvas.getBoundingClientRect();
        if (!r.width) return [0, 0, 0, 0]; // a hidden layer
        const k = canvas.width / r.width;
        return [...canvas.getContext('2d').getImageData(Math.floor((clientX + dx - r.left) * k), Math.floor((clientY + dy - r.top) * k), 1, 1).data];
      });
    },
    // The colour the slide shows at a point: the top layer with something there.
    colour: (x, y) => view.layers(x, y).slice(0, 2).findLast((c) => c[3] > 250) ?? null,
    // Whether the overlay has `colour` within 2 screen px of a point.
    overlay(x, y, colour) {
      for (let dx = -2; dx <= 2; dx += 1) for (let dy = -2; dy <= 2; dy += 1) {
        const c = view.layers(x, y, dx, dy)[2];
        if (c[3] > 120 && near(c, colour, 40)) return true;
      }
      return false;
    },
    // Whether a white handle with a coloured edge is centred on a slide point, off by some screen px.
    handle(x, y, dx = 0, dy = 0) {
      const at = (ox, oy) => view.layers(x, y, dx + ox, dy + oy)[2];
      return at(0, 0)[3] > 250 && near(at(0, 0), WHITE) && [-6, -5, -4, -3].some((o) => at(o, 0)[3] > 100 && near(at(o, 0), SELECTED, 60));
    },
    // The slide px of some screen px.
    px: (n) => (n * SLIDE_W) / view.rect('.slide-frame').width,
    cursorAt(x, y) {
      const point = view.at(x, y);
      const target = document.elementFromPoint(point.clientX, point.clientY);
      act(() => { target.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, ...point })); });
      return getComputedStyle(target).cursor;
    },
    // Whether an element's selection outline is drawn, on its left edge, clear of the handles.
    outlined: (el) => view.overlay(el.x, el.y + el.h * 0.3, SELECTED),
    // What each press hit, and what the stage has now: for the message of a selection that never shows.
    presses: [],
    state() {
      const layers = Konva.stages.at(-1).getLayers(), frame = layers[2].findOne('Group');
      return JSON.stringify({ presses: view.presses, frame: frame ? [frame.x(), frame.y(), frame.rotation()] : null, redrawPending: layers.map((layer) => layer._waitingForDraw) });
    },
    fire(type, x, y, init) {
      const point = view.at(x, y);
      const target = type === 'pointerdown' || type === 'contextmenu' ? document.elementFromPoint(point.clientX, point.clientY) : window;
      const Event = type === 'contextmenu' ? MouseEvent : PointerEvent;
      if (type === 'pointerdown') {
        const stage = Konva.stages.at(-1), box = stage.container().getBoundingClientRect();
        const hit = stage.getIntersection({ x: point.clientX - box.left, y: point.clientY - box.top });
        view.presses.push([x, y, target?.tagName, hit ? hit.getAttr('element')?.id ?? 'handle' : 'nothing']);
      }
      act(() => { target.dispatchEvent(new Event(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, ...point, ...init })); });
    },
    press(x, y, init) { view.fire('pointerdown', x, y, init); view.fire('pointerup', x, y, init); },
    drag([x1, y1], [x2, y2], init) { view.fire('pointerdown', x1, y1, init); view.fire('pointermove', x2, y2, init); view.fire('pointerup', x2, y2, init); },
    el: (id) => live.current.deck.slides[0].elements.find((e) => e.id === id),
    history: () => live.current,
  };
  return view;
}
const shows = (view, x, y, colour) => waitFor(() => expect(near(view.colour(x, y) ?? [NaN, NaN, NaN], colour), `${view.colour(x, y)} at ${x}, ${y}`).toBe(true));

describe('the canvas editor setting', () => {
  it('edits the slide as HTML while it is off', () => {
    generalSettings.write({ ...generalSettings.defaults, editOnCanvas: false });
    const { container } = render(<Live deck={deckOf([A])} width={1440} height={900} />);
    expect(container.querySelector('.slide-frame [data-scaled-slide]')).not.toBeNull();
    expect(container.querySelector('.slide-stage')).toBeNull();
  });

  it('keeps HTML for a layout the canvas does not draw', async () => {
    const { container } = render(<Live deck={deckOf([A], { layout: 'mystery' })} width={1440} height={900} />);
    await new Promise((resolve) => { setTimeout(resolve, 300); });
    expect(container.querySelector('.slide-frame [data-scaled-slide]')).not.toBeNull();
    expect(container.querySelector('.slide-stage')).toBeNull();
  });
});

describe('the slide on the stage', () => {
  it('draws the background and the elements where they are, on three canvases', async () => {
    const view = await open([A, B], { slide: { bgColor: '#ffff00' } });
    expect(view.canvases()).toHaveLength(3);
    expect(view.find('.slide-frame [data-scaled-slide]')).toBeNull();
    await shows(view, 400, 300, RED);
    await shows(view, 1200, 700, BLUE);
    await shows(view, 800, 100, [255, 255, 0]);
  });

  it('draws a template layout and names its text', async () => {
    const text = SAMPLE_DECK.slides.find((s) => s.layout === 'text');
    const view = await open([A], { slide: { ...text, id: 'one', elements: [A] } });
    await shows(view, 400, 300, RED);
    expect(screen.getAllByRole('img', { name: new RegExp(text.title.slice(0, 12)) }).some((node) => node.closest('.slide-frame'))).toBe(true);
    // Some of the slide's own text, on the background's canvas.
    const [canvas] = view.canvases();
    const frame = view.rect('.slide-frame'), r = canvas.getBoundingClientRect();
    const data = canvas.getContext('2d').getImageData(frame.left - r.left, frame.top - r.top, frame.width, frame.height).data;
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] < 90 && data[i + 3] > 200) dark += 1;
    expect(dark).toBeGreaterThan(200);
  });

  it('draws a picture once it has decoded', async () => {
    const view = await open([{ ...A, type: 'image', src: solidPng('#00ff00'), fill: undefined }]);
    await shows(view, 400, 300, [0, 255, 0]);
  });

  it('gives a slide of another shape its own height', async () => {
    const view = await open([{ ...A, y: 1200 }], { deck: { size: { h: 1440 } } });
    const { width, height } = view.rect('.slide-frame');
    expect(width / height).toBeCloseTo(1920 / 1440, 1);
    await shows(view, 400, 1300, RED);
  });

  it('cuts an element at the slide\'s edge, as the slide show does', async () => {
    const view = await open([{ ...A, x: -100 }]);
    await shows(view, 100, 300, RED);
    expect(view.layers(-50, 300)[1][3]).toBe(0);
  });
});

describe('the edges of the slide', () => {
  it('shows a slide whole in a short area, as large as its height allows', async () => {
    const view = await open([{ ...A, y: 600, h: 60 }], { height: 340 });
    const frame = view.rect('.slide-frame');
    const k = frame.height / 1080;
    expect(k).toBeLessThan(frame.width / SLIDE_W - 0.02); // the frame is wider than the slide needs
    const canvas = view.canvases()[1], r = canvas.getBoundingClientRect();
    const point = { clientX: frame.left + 400 * k, clientY: frame.top + 630 * k };
    expect(near([...canvas.getContext('2d').getImageData(point.clientX - r.left, point.clientY - r.top, 1, 1).data], RED)).toBe(true);
    const target = document.elementFromPoint(point.clientX, point.clientY);
    act(() => { target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1, ...point })); });
    act(() => { window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, ...point })); });
    expect(await screen.findByRole('button', { name: /^Bring to front/ })).toBeEnabled();
  });

  it('cuts a template layout that is too long at the slide\'s edge', async () => {
    const view = await open([], { slide: { layout: 'list', title: 'Long', items: Array.from({ length: 40 }, (_, i) => ({ t: `Item ${i}`, d: 'More' })) } });
    const [canvas] = view.canvases();
    const frame = view.rect('.slide-frame'), r = canvas.getBoundingClientRect();
    expect(r.bottom - frame.bottom).toBeGreaterThan(20);
    const below = canvas.getContext('2d').getImageData(0, Math.ceil(frame.bottom - r.top) + 1, canvas.width, Math.floor(r.bottom - frame.bottom) - 2).data;
    expect(below.some((v) => v > 0)).toBe(false);
  });

  it('leaves out what is not an element', async () => {
    const view = await open(['junk', 7, A]);
    await shows(view, 400, 300, RED);
  });
});

describe('selecting on the stage', () => {
  it('selects what is pressed, adds with Shift, and deselects on the empty slide', async () => {
    const view = await open([A, B]);
    expect(view.outlined(A)).toBe(false);
    view.press(400, 300);
    await waitFor(() => expect(view.outlined(A)).toBe(true));
    expect(view.outlined(B)).toBe(false);
    view.press(1200, 700, { shiftKey: true });
    await waitFor(() => expect(view.outlined(B)).toBe(true));
    expect(view.outlined(A)).toBe(true);
    view.press(1700, 100);
    await waitFor(() => expect(view.outlined(A)).toBe(false));
    expect(view.outlined(B)).toBe(false);
  });

  it('presses the element on top, by its turned box', async () => {
    const turned = { ...B, x: 200, y: 250, w: 400, h: 100, rot: 90 }; // on the screen: x 350–450, y 100–500
    const view = await open([A, turned]);
    view.press(400, 300);
    await waitFor(() => expect(view.overlay(380, 100, SELECTED)).toBe(true));
    view.press(1700, 100);
    view.press(230, 300); // in the turned box as it was before the turn: only A is there
    await waitFor(() => expect(view.outlined(A), view.state()).toBe(true));
  });

  it('makes a thin line easy to press', async () => {
    const view = await open([{ ...A, h: 2 }]);
    view.press(400, 201 + HIT_MIN / 2 - 2);
    await waitFor(() => expect(view.overlay(400, 201 - HIT_MIN / 2, SELECTED)).toBe(true));
  });

  it('selects by a marquee, which it draws', async () => {
    const view = await open([A, B]);
    view.fire('pointerdown', 100, 100);
    view.fire('pointermove', 700, 500);
    await waitFor(() => expect(view.overlay(700, 450, SELECTED)).toBe(true));
    view.fire('pointerup', 700, 500);
    await waitFor(() => expect(view.outlined(A)).toBe(true));
    expect(view.outlined(B)).toBe(false);
    expect(view.overlay(700, 450, SELECTED)).toBe(false);
  });

  it('shows a move cursor over an element only', async () => {
    const view = await open([A]);
    expect(view.cursorAt(400, 300)).toBe('move');
    expect(view.cursorAt(1500, 900)).not.toBe('move');
  });

  it('presses the part of an element that is off the slide, and nothing else there', async () => {
    const off = { ...A, x: -300 };
    const view = await open([off, B]);
    view.press(-150, 300);
    await waitFor(() => expect(view.overlay(-300, 250, SELECTED)).toBe(true));
    view.press(-150, 700); // beside the slide: the selection stays
    expect(view.overlay(-300, 250, SELECTED)).toBe(true);
  });
});

describe('moving on the stage', () => {
  it('shows an element on its way and commits it as one step', async () => {
    const view = await open([A, B]);
    view.fire('pointerdown', 400, 300);
    view.fire('pointermove', 400, 800);
    await shows(view, 400, 800, RED);
    await shows(view, 400, 300, WHITE);
    expect(view.el('a').y).toBe(200);
    view.fire('pointerup', 400, 800);
    expect(view.el('a')).toMatchObject({ x: 200, w: 400, h: 200 });
    expect(Math.abs(view.el('a').y - 700)).toBeLessThanOrEqual(8);
    act(() => view.history().undo());
    expect(view.el('a')).toMatchObject({ x: 200, y: 200 });
    expect(view.history().canUndo).toBe(false);
  });

  it('lays no text out again while it moves', async () => {
    const texts = [0, 1, 2].map((i) => ({ id: `t${i}`, type: 'text', x: 100 + i * 500, y: 200, w: 400, h: 200, content: `Some words ${i} that wrap over a few lines`, size: 40, color: '#ff0000' }));
    const view = await open(texts);
    view.drag([50, 50], [1800, 600]);
    await waitFor(() => expect(view.outlined(texts[2])).toBe(true));
    const { hits, misses } = sharedPaintEnv.measures.stats();
    view.fire('pointerdown', 300, 300);
    view.fire('pointermove', 340, 600);
    await waitFor(() => expect(view.outlined({ ...texts[2], x: texts[2].x + 40, y: 500 })).toBe(true));
    expect(sharedPaintEnv.measures.stats()).toMatchObject({ hits, misses });
    view.fire('pointerup', 340, 600);
  });

  it('draws the guide it snaps to, and none once it is dropped', async () => {
    const view = await open([A, B]);
    view.fire('pointerdown', 400, 300);
    view.fire('pointermove', 1200, 300);
    await waitFor(() => expect(view.overlay(1000, 950, GUIDE) || view.overlay(1200, 950, GUIDE) || view.overlay(1400, 950, GUIDE)).toBe(true));
    view.fire('pointerup', 1200, 300);
    await waitFor(() => expect(view.overlay(1000, 950, GUIDE) || view.overlay(1200, 950, GUIDE) || view.overlay(1400, 950, GUIDE)).toBe(false));
    expect(view.el('a').x).toBe(1000);
  });
});

const KNOB = 22; // screen px from the frame's top to the middle of the rotate knob
describe('the handles on the stage', () => {
  const select = async (view, ...els) => {
    els.forEach((el, i) => view.press(el.x + el.w / 2, el.y + el.h / 2, { shiftKey: i > 0 }));
    await waitFor(() => els.forEach((el) => expect(view.outlined(el)).toBe(true)));
  };

  it('stand round the selection, with the knob above it', async () => {
    const view = await open([A, B]);
    expect(view.handle(200, 200)).toBe(false);
    await select(view, A);
    for (const x of [200, 400, 600]) for (const y of [200, 300, 400]) expect(view.handle(x, y), `${x}, ${y}`).toBe(x !== 400 || y !== 300);
    expect(view.handle(400, 200, 0, -KNOB)).toBe(true);
    expect(view.cursorAt(600, 400)).toBe('nwse-resize');
    expect(view.cursorAt(200, 400)).toBe('nesw-resize');
    expect(view.cursorAt(400, 200)).toBe('ns-resize');
    expect(view.cursorAt(600, 300)).toBe('ew-resize');
    expect(view.cursorAt(400, 200 - view.px(KNOB))).toBe('grab');
  });

  it('resize an element from the opposite corner, as one step', async () => {
    const view = await open([A]);
    await select(view, A);
    view.fire('pointerdown', 600, 400);
    view.fire('pointermove', 800, 600);
    await shows(view, 750, 550, RED);
    expect(view.el('a')).toMatchObject({ w: 400, h: 200 });
    view.fire('pointerup', 800, 600);
    expect(view.el('a')).toMatchObject({ x: 200, y: 200, w: 600, h: 400 });
    await waitFor(() => expect(view.handle(800, 600)).toBe(true));
    act(() => view.history().undo());
    expect(view.el('a')).toMatchObject({ w: 400, h: 200 });
  });

  it('turn an element about its middle, and go round with it', async () => {
    const view = await open([A]);
    await select(view, A);
    view.drag([400, 200 - view.px(KNOB)], [900, 300]);
    expect(view.el('a')).toMatchObject({ x: 200, y: 200, w: 400, h: 200, rot: 90 });
    await waitFor(() => expect(view.handle(500, 300, KNOB, 0)).toBe(true));
    expect(view.handle(300, 100)).toBe(true); // a corner of the turned box
    await shows(view, 400, 450, RED);
    view.drag([400, 500], [400, 700]); // what was its right edge is at the bottom now
    expect(view.el('a').w).toBeGreaterThan(500);
  });

  it('lay no text out again while it turns', async () => {
    const text = { id: 't', type: 'text', x: 200, y: 400, w: 600, h: 200, content: 'Some words that wrap over a few lines', size: 40, color: '#ff0000' };
    const view = await open([text]);
    await select(view, text);
    const { hits, misses } = sharedPaintEnv.measures.stats();
    view.fire('pointerdown', 500, 400 - view.px(KNOB));
    view.fire('pointermove', 1100, 500);
    await waitFor(() => expect(view.handle(600, 500, KNOB, 0)).toBe(true));
    expect(sharedPaintEnv.measures.stats()).toMatchObject({ hits, misses });
    view.fire('pointerup', 1100, 500);
  });

  it('leave a table without a knob', async () => {
    const table = { id: 't', type: 'table', x: 300, y: 300, w: 600, h: 200, columns: ['a', 'b'], rows: [['1', '2']] };
    const view = await open([table]);
    await select(view, table);
    expect(view.handle(900, 500)).toBe(true);
    expect(view.handle(600, 300, 0, -KNOB)).toBe(false);
  });

  it('scale and turn several elements as one', async () => {
    const view = await open([A, B]);
    await select(view, A, B);
    expect(view.handle(600, 400)).toBe(false);
    view.drag([1400, 800], [800, 500]);
    expect(view.el('a')).toMatchObject({ x: 200, y: 200, w: 200, h: 100 });
    expect(view.el('b')).toMatchObject({ x: 600, y: 400, w: 200, h: 100 });
    await waitFor(() => expect(view.handle(800, 500)).toBe(true));
    view.drag([500, 200 - view.px(KNOB)], [1200, 350]);
    expect(view.el('a').rot).toBe(90);
    expect(view.el('b').rot).toBe(90);
  });

  it('are pressed before what lies under them', async () => {
    const over = { ...B, x: 580, y: 380, w: 300, h: 200 };
    const view = await open([A, over]);
    view.press(300, 300);
    await waitFor(() => expect(view.handle(600, 400)).toBe(true));
    view.drag([600, 400], [500, 350]);
    expect(view.el('b')).toMatchObject({ x: 580, y: 380 });
    expect(view.el('a').w).toBeLessThan(400);
  });

  it('take an element to the foot of a slide of another shape', async () => {
    const view = await open([A], { deck: { size: { h: 1440 } } });
    view.drag([400, 300], [400, 1340]);
    expect(view.el('a').y).toBeGreaterThan(1200);
    await waitFor(() => expect(view.outlined(view.el('a'))).toBe(true));
    const { y } = view.el('a');
    view.drag([400, y], [400, y - 100]);
    view.drag([600, y + 200], [700, 1438]);
    expect(view.el('a').y + view.el('a').h).toBeGreaterThan(1400);
  });
});

const pick = async (name) => {
  fireEvent.click(screen.getByTitle('Shapes'));
  fireEvent.click(await screen.findByRole('menuitemradio', { name }));
};
const drawn = (view) => view.history().deck.slides[0].elements.filter(({ id }) => id !== 'a');

describe('drawing on the stage', () => {
  it('draws a shape by a sweep, over an element too, which stays where it is', async () => {
    const view = await open([A]);
    view.press(400, 300);
    await waitFor(() => expect(view.handle(600, 400)).toBe(true));
    await pick('Ellipse');
    await waitFor(() => expect(view.handle(600, 400)).toBe(false)); // the handles make way for the drawing
    expect(view.cursorAt(400, 300)).toBe('crosshair');
    view.fire('pointerdown', 400, 304);
    view.fire('pointermove', 1000, 704);
    await waitFor(() => expect(view.overlay(1000, 500, SELECTED)).toBe(true));
    view.fire('pointerup', 1000, 704);
    expect(view.el('a')).toEqual(A);
    expect(drawn(view)).toEqual([expect.objectContaining({ type: 'circle', x: 400, y: 304, w: 600, h: 400 })]);
  });

  it('drops a shape of the usual size on a click', async () => {
    const view = await open([A]);
    await pick('Rectangle');
    view.press(1000, 600);
    expect(drawn(view)).toHaveLength(1);
    expect(Math.abs(drawn(view)[0].x - 1000)).toBeLessThanOrEqual(8);
  });

  it('draws nothing beside the slide', async () => {
    const view = await open([{ ...A, x: -300 }]);
    await pick('Rectangle');
    view.drag([-150, 300], [500, 700]);
    expect(drawn(view)).toHaveLength(0);
    expect(view.el('a').x).toBe(-300);
  });

  it('shows a pen stroke on its way and keeps it as a path', async () => {
    const view = await open([A]);
    fireEvent.click(screen.getByTitle(/^Pen/));
    view.fire('pointerdown', 800, 500);
    view.fire('pointermove', 1000, 600);
    view.fire('pointermove', 1200, 500);
    await waitFor(() => expect(view.overlay(900, 550, SELECTED)).toBe(true));
    view.fire('pointerup', 1200, 500);
    expect(drawn(view)).toEqual([expect.objectContaining({ type: 'path' })]);
    expect(Math.abs(drawn(view)[0].w - 400)).toBeLessThanOrEqual(8);
  });

  it('gives the slide\'s menu while a tool is armed, even over an element', async () => {
    const view = await open([A]);
    await pick('Rectangle');
    view.fire('contextmenu', 400, 300, { button: 2 });
    expect(await screen.findByRole('menuitem', { name: /Change layout/ })).toBeVisible();
  });
});

describe('a slide taller than 16:9', () => {
  const tall = { deck: { size: { h: 1440 } } };
  const low = { ...A, y: 1200 };
  const select = async (view, el) => {
    view.press(el.x + el.w / 2, el.y + el.h / 2);
    await waitFor(() => expect(view.outlined(el)).toBe(true));
  };

  it('keeps what is drawn near its foot there', async () => {
    const view = await open([A], tall);
    await pick('Rectangle');
    view.drag([800, 1160], [1200, 1400]);
    expect(drawn(view)).toEqual([expect.objectContaining({ x: 800, y: 1160, w: 400, h: 240 })]);
  });

  it('keeps a table dragged to its foot there', async () => {
    const view = await open([{ id: 'a', type: 'table', x: 200, y: 200, w: 600, h: 200, columns: ['a', 'b'], rows: [['1', '2']] }], tall);
    view.drag([400, 300], [400, 1300]);
    const { y } = view.el('a');
    expect(y).toBeGreaterThan(1150);
    fireEvent.click(screen.getByRole('tab', { name: 'Properties' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
    expect(view.el('a').rows).toHaveLength(2);
    expect(view.el('a').y).toBe(y);
  });

  it('nudges and edits an element near its foot without moving it up', async () => {
    const view = await open([low], tall);
    await select(view, low);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(view.el('a')).toMatchObject({ x: 208, y: 1200 });
    fireEvent.click(screen.getByRole('tab', { name: 'Properties' }));
    fireEvent.change(screen.getByDisplayValue('400'), { target: { value: '500' } });
    expect(view.el('a')).toMatchObject({ y: 1200, w: 500 });
  });
});

describe('typing on the stage', () => {
  const textBox = { id: 't', type: 'text', x: 200, y: 200, w: 800, h: 200, content: '████', color: '#ff0000', fontSize: 100 };
  // Text from right to left is typed in the HTML slide; other text as it is drawn (template-typing.browser.test.jsx).
  const RTL = 'סקירה רבעונית';
  const cover = { layout: 'cover', title: RTL, eyebrow: 'Q3' };
  const field = () => document.querySelector('.slide-frame textarea');
  const press = (view, [x, y], times) => { const { clientX, clientY } = view.at(x, y); return pressAt({ x: clientX, y: clientY }, times); };
  const doublePress = (view, x, y) => press(view, [x, y], 2);
  const title = [200, 860]; // on the cover
  const typeTitle = async (view) => {
    await doublePress(view, ...title);
    await waitFor(() => expect(field()).toHaveFocus());
  };

  it('takes a text box off the canvas while it is typed in, and draws it again after', async () => {
    const view = await open([textBox]);
    await shows(view, 260, 260, RED);
    view.press(260, 260);
    view.press(260, 260);
    expect(await screen.findByRole('textbox', { name: 'Text box' })).toHaveFocus();
    await waitFor(() => expect(view.layers(260, 260)[1][3]).toBe(0));
    await userEvent.setup().keyboard('{Escape}');
    await shows(view, 260, 260, RED);
  });

  it('types in a template\'s own text under the elements, as one step, and draws it on the canvas again', async () => {
    const view = await open([A], { slide: cover });
    expect(field()).toBeNull();
    const words = () => { const { width, height } = view.canvases()[0], data = view.canvases()[0].getContext('2d').getImageData(0, Math.round(height * 0.6), Math.round(width / 2), Math.round(height * 0.3)).data; return data.join(); };
    const drawn = words();
    await typeTitle(view);
    await waitFor(() => expect(words()).not.toBe(drawn)); // the title is shown once
    expect(near(view.layers(400, 300)[1], RED)).toBe(true);
    await userEvent.setup().keyboard('{Control>}a{/Control}Year in review{Enter}');
    expect(field()).toBeNull();
    expect(view.history().deck.slides[0].title).toBe('Year in review');
    expect(view.find('.slide-stage')).toHaveAccessibleName(/Year in review/);
    act(() => view.history().undo());
    expect(view.history().deck.slides[0].title).toBe(RTL);
  });

  it('gives a template\'s text up on Escape', async () => {
    const view = await open([], { slide: cover });
    await typeTitle(view);
    await userEvent.setup().keyboard('Never{Escape}');
    expect(field()).toBeNull();
    expect(view.history().deck.slides[0].title).toBe(RTL);
    expect(view.history().canUndo).toBe(false);
  });

  it('keeps the typing when it is left by a press, on another field too', async () => {
    const view = await open([], { slide: cover });
    await typeTitle(view);
    await userEvent.setup().keyboard('{Control>}a{/Control}One');
    await doublePress(view, 90, 747);
    expect(field()).toHaveAccessibleName('Eyebrow');
    expect(view.history().deck.slides[0].title).toBe('One');
    await userEvent.setup().keyboard('{Control>}a{/Control}Two');
    await press(view, [1500, 1000]);
    expect(view.history().deck.slides[0].eyebrow).toBe('Two');
    expect(field()).toBeNull();
  });

  it('stays on the canvas on a double press where there is no text', async () => {
    const view = await open([], { slide: cover });
    await doublePress(view, 1000, 300);
    expect(field()).toBeNull();
  });

  it('formats a template\'s text from the format toolbar, which stays with it', async () => {
    const view = await open([], { slide: cover });
    await typeTitle(view);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Italic' }));
    expect(field()).toHaveFocus();
    expect(getComputedStyle(field()).fontStyle).toBe('italic');
    await userEvent.setup().keyboard('{Enter}');
    expect(view.history().deck.slides[0].fmt.title.italic).toBe(true);
    act(() => view.history().undo());
    expect(view.history().canUndo).toBe(false);
  });

  it('keeps the format toolbar where it was while a colour is picked', async () => {
    const view = await open([], { slide: cover });
    await typeTitle(view);
    const toolbar = view.find('.format-toolbar'), before = toolbar.getBoundingClientRect();
    act(() => screen.getByLabelText('Text color').focus());
    for (let n = 0; n < 3; n += 1) await new Promise(requestAnimationFrame); // the bar is placed once a frame
    const after = view.find('.format-toolbar').getBoundingClientRect();
    expect([after.left, after.top]).toEqual([before.left, before.top]);
    fireEvent.change(screen.getByLabelText('Text color'), { target: { value: '#ff0000' } });
    act(() => field().focus());
    await userEvent.setup().keyboard('{Enter}');
    expect(view.history().deck.slides[0].fmt.title.color).toBe('#ff0000');
  });

  it('leaves the text of a slide that is replaced', async () => {
    const view = await open([], { slide: cover });
    await typeTitle(view);
    await userEvent.setup().keyboard('{Control>}a{/Control}Draft');
    act(() => view.history().commit((deck) => ({ ...deck, sections: [{ ...deck.sections[0], slides: ['two'] }], slides: [{ ...deck.slides[0], id: 'two', title: 'Other' }] })));
    await waitFor(() => expect(field()).toBeNull());
    expect(view.history().deck.slides[0].title).toBe('Other');
  });

  it('does not take up a text again when its slide comes back', async () => {
    const view = await open([A], { slide: cover });
    await typeTitle(view);
    act(() => view.history().commit((deck) => ({ ...deck, sections: [{ ...deck.sections[0], slides: ['two'] }], slides: [{ ...deck.slides[0], id: 'two' }] })));
    await waitFor(() => expect(field()).toBeNull());
    act(() => view.history().undo());
    await waitFor(() => expect(view.history().deck.slides[0].id).toBe('one'));
    expect(field()).toBeNull();
    view.press(400, 300);
    await waitFor(() => expect(view.outlined(A)).toBe(true));
  });

  it('gives the slide back when the text typed in is taken away', async () => {
    const view = await open([A], { slide: cover });
    await typeTitle(view);
    act(() => view.history().commit((deck) => ({ ...deck, slides: [{ ...deck.slides[0], layout: 'blank' }] })));
    await waitFor(() => expect(field()).toBeNull());
    view.press(400, 300);
    await waitFor(() => expect(view.outlined(A)).toBe(true));
  });

  it('types in nothing under a handle that is double-pressed', async () => {
    const over = { ...A, x: 300, y: 860, h: 100 };
    const view = await open([over], { slide: cover });
    view.press(500, 900);
    await waitFor(() => expect(view.handle(300, 860)).toBe(true));
    await doublePress(view, 300, 860);
    expect(field()).toBeNull();
  });

  it('keeps the caret in the text while another window has the focus', async () => {
    const view = await open([], { slide: cover });
    await typeTitle(view);
    await userEvent.setup().keyboard('{Control>}a{/Control}Half');
    // A window that loses the focus blurs its field, which stays the document's active element.
    fireEvent.focusOut(field());
    expect(field()).toHaveFocus();
    await userEvent.setup().keyboard(' done{Enter}');
    expect(field()).toBeNull();
    expect(view.history().deck.slides[0].title).toBe('Half done');
  });

  it('keeps what is typed when the page is hidden, which may never come back', async () => {
    const view = await open([], { slide: cover });
    await typeTitle(view);
    await userEvent.setup().keyboard('{Control>}a{/Control}Half');
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    try {
      act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    } finally { hidden.mockRestore(); }
    expect(field()).toBeNull();
    expect(view.history().deck.slides[0].title).toBe('Half');
  });
});
