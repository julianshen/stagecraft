// The touch test command, checked against the browser's own input pipeline: what a page sees for two fingers,
// a partial lift, a timed hold and a cancel. MOBILE M2's gesture tests are built on these.
import { afterEach, describe, expect, it } from 'vitest';
import { commands } from 'vitest/browser';

let pad;
let seen;
function mount() {
  pad = document.createElement('div');
  pad.style.cssText = 'position: fixed; left: 0; top: 0; width: 300px; height: 300px; touch-action: none;';
  document.body.append(pad);
  seen = [];
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
    pad.addEventListener(type, (event) => seen.push({
      type, id: event.pointerId, kind: event.pointerType, x: Math.round(event.clientX), y: Math.round(event.clientY), at: event.timeStamp,
    }));
  }
}
afterEach(() => pad?.remove());

const of = (type) => seen.filter((event) => event.type === type);

describe('touchGesture', () => {
  it('presses two fingers as two touch pointers, each keeping its own id while it moves', async () => {
    mount();
    await commands.touchGesture([
      { down: 'a', x: 50, y: 150 }, { down: 'b', x: 250, y: 150 },
      { move: 'a', x: 20, y: 150 }, { move: 'b', x: 280, y: 150 },
    ]);
    const [first, second] = of('pointerdown');
    expect(of('pointerdown')).toHaveLength(2);
    expect([first.kind, second.kind]).toEqual(['touch', 'touch']);
    expect(first.id).not.toBe(second.id);
    expect(of('pointermove').find((event) => event.x === 20).id).toBe(first.id);
    expect(of('pointermove').find((event) => event.x === 280).id).toBe(second.id);
    expect(of('pointerup').map((event) => event.id).sort()).toEqual([first.id, second.id].sort());
    expect(of('pointercancel')).toHaveLength(0);
  });

  it('lifts one finger while the other stays down and goes on moving', async () => {
    mount();
    await commands.touchGesture([
      { down: 'a', x: 50, y: 150 }, { down: 'b', x: 250, y: 150 },
      { up: 'a' }, { move: 'b', x: 200, y: 100 },
    ]);
    const [first, second] = of('pointerdown');
    const index = (match) => seen.findIndex((event) => Object.entries(match).every(([key, value]) => event[key] === value));
    const lifted = index({ type: 'pointerup', id: first.id });
    expect(lifted).toBeGreaterThan(0);
    expect(index({ type: 'pointermove', id: second.id, x: 200, y: 100 })).toBeGreaterThan(lifted);
    expect(index({ type: 'pointerup', id: second.id })).toBe(seen.length - 1);
    expect(of('pointercancel')).toHaveLength(0);
    expect(of('pointermove').at(-1)).toMatchObject({ id: second.id, x: 200, y: 100 });
  });

  it('keeps a finger down for at least the asked time', async () => {
    mount();
    await commands.touchGesture([{ down: 'a', x: 150, y: 150 }, { hold: 300 }, { up: 'a' }]);
    expect(of('pointermove')).toHaveLength(0);
    expect(of('pointerup')[0].at - of('pointerdown')[0].at).toBeGreaterThanOrEqual(300);
  });

  it('cancels every finger at once', async () => {
    mount();
    await commands.touchGesture([{ down: 'a', x: 50, y: 150 }, { down: 'b', x: 250, y: 150 }, { cancel: true }]);
    expect(of('pointerdown')).toHaveLength(2);
    expect(of('pointercancel').map((event) => event.id).sort()).toEqual(of('pointerdown').map((event) => event.id).sort());
    expect(of('pointerup')).toHaveLength(0);
  });

  // The browser then tells only the removed element that its fingers have left, and with touch events alone.
  it.each([
    ['lifted', []],
    ['cancelled', [{ cancel: true }]],
  ])('returns when the pressed element is removed and its fingers are then %s', async (_, end) => {
    mount();
    const inner = document.createElement('div');
    inner.style.cssText = 'width: 100px; height: 300px;';
    pad.append(inner);
    inner.addEventListener('pointerdown', () => inner.remove());
    await commands.touchGesture([{ down: 'a', x: 50, y: 150 }, { down: 'b', x: 250, y: 150 }, { move: 'a', x: 60, y: 150 }, ...end]);
    expect(inner.isConnected).toBe(false);
    expect(of(end.length ? 'pointercancel' : 'pointerup').map((event) => event.id)).toContain(of('pointerdown').at(-1).id);
  });

  it('still takes a plain list of points as one finger dragged and lifted', async () => {
    mount();
    await commands.touchGesture([{ x: 50, y: 50 }, { x: 100, y: 100 }]);
    expect(of('pointerdown')).toHaveLength(1);
    expect(of('pointermove').at(-1)).toMatchObject({ x: 100, y: 100 });
    expect(of('pointerup')).toHaveLength(1);
  });
});
