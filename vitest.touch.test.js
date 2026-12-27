// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { touchEvents, touchGesture } from './vitest.touch.js';

const at = (x, y) => ({ x, y });

describe('touchEvents', () => {
  it('turns a list of points into one finger pressed, dragged and lifted', () => {
    expect(touchEvents([at(1, 2), at(3, 4)])).toEqual([
      { type: 'touchStart', touchPoints: [{ id: 0, x: 1, y: 2 }] },
      { type: 'touchMove', touchPoints: [{ id: 0, x: 3, y: 4 }] },
      { type: 'touchEnd', touchPoints: [] },
    ]);
  });

  it('ends a list of points with a cancel when asked', () => {
    expect(touchEvents([at(1, 2)], { end: 'cancel' }).at(-1)).toEqual({ type: 'touchCancel', touchPoints: [] });
  });

  it('keeps each contact on its own id while the other moves', () => {
    const events = touchEvents([
      { down: 'a', x: 10, y: 10 },
      { down: 'b', x: 50, y: 10 },
      { move: 'b', x: 80, y: 10 },
      { move: 'a', x: 5, y: 10 },
    ]);
    expect(events.slice(0, 4)).toEqual([
      { type: 'touchStart', touchPoints: [{ id: 0, x: 10, y: 10 }] },
      { type: 'touchStart', touchPoints: [{ id: 0, x: 10, y: 10 }, { id: 1, x: 50, y: 10 }] },
      { type: 'touchMove', touchPoints: [{ id: 0, x: 10, y: 10 }, { id: 1, x: 80, y: 10 }] },
      { type: 'touchMove', touchPoints: [{ id: 0, x: 5, y: 10 }, { id: 1, x: 80, y: 10 }] },
    ]);
  });

  it('moves several contacts in one sample', () => {
    const events = touchEvents([
      { down: 'a', x: 10, y: 10 },
      { down: 'b', x: 50, y: 10 },
      { move: { a: { x: 20, y: 10 }, b: { x: 60, y: 10 } } },
    ]);
    expect(events[2]).toEqual({ type: 'touchMove', touchPoints: [{ id: 0, x: 20, y: 10 }, { id: 1, x: 60, y: 10 }] });
  });

  it('lifts one contact and leaves the other down, then lifts the rest at the end', () => {
    const events = touchEvents([{ down: 'a', x: 1, y: 1 }, { down: 'b', x: 9, y: 9 }, { up: 'a' }, { move: 'b', x: 8, y: 8 }]);
    expect(events.slice(2)).toEqual([
      { type: 'touchEnd', touchPoints: [{ id: 0, x: 1, y: 1 }] },
      { type: 'touchMove', touchPoints: [{ id: 1, x: 8, y: 8 }] },
      { type: 'touchEnd', touchPoints: [] },
    ]);
  });

  it('gives a contact pressed after a lift an id no live contact has', () => {
    const events = touchEvents([{ down: 'a', x: 1, y: 1 }, { down: 'b', x: 2, y: 2 }, { up: 'a' }, { down: 'c', x: 3, y: 3 }]);
    expect(events[3]).toEqual({ type: 'touchStart', touchPoints: [{ id: 1, x: 2, y: 2 }, { id: 2, x: 3, y: 3 }] });
  });

  it('holds for the asked time between events', () => {
    expect(touchEvents([{ down: 'a', x: 1, y: 1 }, { hold: 600 }, { up: 'a' }])).toEqual([
      { type: 'touchStart', touchPoints: [{ id: 0, x: 1, y: 1 }] },
      { hold: 600 },
      { type: 'touchEnd', touchPoints: [] },
    ]);
  });

  it('cancels every contact at once, and adds no lift after it', () => {
    const events = touchEvents([{ down: 'a', x: 1, y: 1 }, { down: 'b', x: 2, y: 2 }, { cancel: true }]);
    expect(events.at(-1)).toEqual({ type: 'touchCancel', touchPoints: [] });
    expect(events).toHaveLength(3);
  });

  it.each([
    ['no steps', []],
    ['a move of a contact that is not down', [{ move: 'a', x: 1, y: 1 }]],
    ['a lift of a contact that is not down', [{ up: 'a' }]],
    ['a second press of a live contact', [{ down: 'a', x: 1, y: 1 }, { down: 'a', x: 2, y: 2 }]],
    ['a press without a position', [{ down: 'a', x: 1 }]],
    ['a hold that is not a time', [{ down: 'a', x: 1, y: 1 }, { hold: -1 }]],
    ['a cancel with nothing down', [{ cancel: true }]],
    ['a step it does not know', [{ tap: 'a' }]],
    ['points mixed with steps', [at(1, 1), { up: 'a' }]],
    ['a step that is two things', [{ down: 'a', move: 'b', x: 1, y: 1 }]],
    ['a cancel that is not true', [{ down: 'a', x: 1, y: 1 }, { cancel: false }]],
    ['nothing where a step should be', [null]],
    ['a move of several with no contact', [{ down: 'a', x: 1, y: 1 }, { move: {} }]],
    ['a move of several with one not down', [{ down: 'a', x: 1, y: 1 }, { move: { a: { x: 2, y: 2 }, b: { x: 3, y: 3 } } }]],
    ['a move of several without a position', [{ down: 'a', x: 1, y: 1 }, { move: { a: { x: 2 } } }]],
  ])('refuses %s', (_, steps) => {
    expect(() => touchEvents(steps)).toThrow(TypeError);
  });
});

it('refuses an ending for a list of steps, which ends itself', () => {
  expect(() => touchEvents([{ down: 'a', x: 1, y: 1 }], { end: 'cancel' })).toThrow(TypeError);
});

describe('touchGesture', () => {
  // `page` stands for the tester frame's window; what the gesture runs there sees it as `window`.
  function harness({ failOn } = {}) {
    const sent = [];
    const page = new EventTarget();
    const inPage = (run, ...args) => {
      vi.stubGlobal('window', page);
      try { return run(...args); } finally { vi.unstubAllGlobals(); }
    };
    const cdp = {
      send: vi.fn(async (method, params) => {
        sent.push(params);
        if (sent.length === failOn) throw new Error('input refused');
      }),
      detach: vi.fn(async () => {}),
    };
    const tester = {
      frameElement: async () => ({ boundingBox: async () => ({ x: 100, y: 50, width: 828, height: 1792 }) }),
      evaluate: async () => 414,
      evaluateHandle: async (run) => {
        const value = inPage(run);
        return { evaluate: async (use) => inPage(use, value) };
      },
    };
    const sees = (type, pointerId, pointerType = 'touch') => page.dispatchEvent(Object.assign(new Event(type), { pointerId, pointerType }));
    const ctx = { page: {}, context: { newCDPSession: async () => cdp }, frame: async () => tester };
    return { ctx, cdp, sent, sees };
  }

  // The browser can answer a cancel before the page has been given it.
  it.each([
    ['cancelled', 'pointercancel', { cancel: true }],
    ['lifted', 'pointerup', { up: 'b' }],
  ])('returns once the page has seen every finger %s, not when the browser answers', async (_, type, last) => {
    const { ctx, cdp, sent, sees } = harness();
    cdp.send.mockImplementation(async (method, params) => {
      sent.push(params);
      if (params.type === 'touchStart') sees('pointerdown', 70 + sent.length);
    });
    const returned = vi.fn();
    const done = touchGesture(ctx, [{ down: 'a', x: 1, y: 1 }, { down: 'b', x: 2, y: 2 }, last]).then(returned);
    const answered = () => new Promise((resolve) => { setImmediate(resolve); });
    await vi.waitFor(() => expect(sent.at(-1).touchPoints).toEqual([]));
    await answered();
    expect(returned).not.toHaveBeenCalled();
    sees(type, 71);
    sees(type, 5, 'mouse');
    await answered();
    expect(returned).not.toHaveBeenCalled();
    sees(type, 72);
    await done;
    expect(returned).toHaveBeenCalledOnce();
  });

  it('sends tester-frame points as page points, scaled and offset by the frame', async () => {
    const { ctx, sent, cdp } = harness();
    await touchGesture(ctx, [at(10, 20)]);
    expect(sent[0]).toEqual({ type: 'touchStart', touchPoints: [{ id: 0, x: 120, y: 90 }] });
    expect(cdp.send).toHaveBeenCalledWith('Input.dispatchTouchEvent', sent[0]);
    expect(cdp.detach).toHaveBeenCalledOnce();
  });

  it('waits out a hold before the next event', async () => {
    vi.useFakeTimers();
    try {
      const { ctx, sent } = harness();
      const done = touchGesture(ctx, [{ down: 'a', x: 1, y: 1 }, { hold: 500 }, { up: 'a' }]);
      await vi.advanceTimersByTimeAsync(499);
      expect(sent).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      await done;
      expect(sent.map((event) => event.type)).toEqual(['touchStart', 'touchEnd']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancels every contact still down when the gesture fails part-way, and reports the failure', async () => {
    const { ctx, sent, cdp } = harness({ failOn: 2 });
    await expect(touchGesture(ctx, [{ down: 'a', x: 1, y: 1 }, { down: 'b', x: 2, y: 2 }, { up: 'a' }])).rejects.toThrow('input refused');
    expect(sent.at(-1)).toEqual({ type: 'touchCancel', touchPoints: [] });
    expect(cdp.detach).toHaveBeenCalledOnce();
  });

  it('cancels the finger left down when the gesture fails after a partial lift', async () => {
    const { ctx, sent } = harness({ failOn: 4 });
    await expect(touchGesture(ctx, [{ down: 'a', x: 1, y: 1 }, { down: 'b', x: 2, y: 2 }, { up: 'a' }, { move: 'b', x: 3, y: 3 }])).rejects.toThrow('input refused');
    expect(sent.at(-1)).toEqual({ type: 'touchCancel', touchPoints: [] });
  });

  it('sends no cancel when the first press itself fails: nothing went down', async () => {
    const { ctx, sent, cdp } = harness({ failOn: 1 });
    await expect(touchGesture(ctx, [at(1, 1)])).rejects.toThrow('input refused');
    expect(sent.map((event) => event.type)).toEqual(['touchStart']);
    expect(cdp.detach).toHaveBeenCalledOnce();
  });

  it('cancels when the last lift itself fails', async () => {
    const { ctx, sent } = harness({ failOn: 2 });
    await expect(touchGesture(ctx, [at(1, 1)])).rejects.toThrow('input refused');
    expect(sent.filter((event) => event.type === 'touchCancel')).toHaveLength(1);
  });

  it('sends no cancel after a gesture that ended on its own', async () => {
    const { ctx, sent } = harness();
    await touchGesture(ctx, [at(1, 1)]);
    expect(sent.map((event) => event.type)).toEqual(['touchStart', 'touchEnd']);
  });

  it('touches nothing when the steps are wrong', async () => {
    const { ctx, cdp } = harness();
    await expect(touchGesture(ctx, [{ up: 'a' }])).rejects.toThrow(TypeError);
    expect(cdp.send).not.toHaveBeenCalled();
  });
});
