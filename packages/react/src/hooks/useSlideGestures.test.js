import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useSlideGestures } from './useSlideGestures.js';
import { GENERAL_STORAGE_KEY } from '../lib/generalSettings.js';
import { stubLocalStorage } from '../../../../tests/helpers/localStorage.js';

// The gestures as a surface without React events uses them (the canvas stage): plain browser events, the frame at
// (10, 20) and half size. How they behave on the HTML surface is CanvasSlide.test.jsx's.
const store = stubLocalStorage();
const RECT = { left: 10, top: 20, width: 960, height: 540 };
const A = { id: 'a', type: 'rect', x: 96, y: 96, w: 200, h: 104 };
const B = { id: 'b', type: 'rect', x: 800, y: 600, w: 200, h: 104 };
const NOTE = { id: 't', type: 'text', x: 1200, y: 96, w: 200, h: 104, content: 'hi' };

let calls;
beforeEach(() => {
  calls = Object.fromEntries(['onSelectElement', 'onMarqueeSelect', 'onUpdateElements', 'onDrawElement', 'onTypeIn', 'onTapSlide'].map((name) => [name, vi.fn()]));
});

const mount = (props) => renderHook((p) => useSlideGestures(p), {
  initialProps: {
    frameRef: { current: { getBoundingClientRect: () => RECT } }, scale: 0.5, slideId: 's1', baseElements: [A, B, NOTE], selectedIds: [], ...calls, ...props,
  },
});
// An event at a point of the slide.
function at(type, x, y, init) {
  const e = new MouseEvent(type, { cancelable: true, bubbles: true, clientX: 10 + x / 2, clientY: 20 + y / 2, ...init });
  return Object.assign(e, { pointerId: init?.pointerId ?? 1, pointerType: init?.pointerType ?? 'mouse' });
}
const press = (start, x, y, init) => { const e = at('pointerdown', x, y, init); act(() => start(e)); return e; };
const send = (type, x, y, init) => act(() => { window.dispatchEvent(at(type, x, y, init)); });
const committed = () => Object.fromEntries(calls.onUpdateElements.mock.calls[0][0]);

describe('useSlideGestures', () => {
  it('moves an element: selects it, shows it on its way, and commits it once', () => {
    const { result } = mount();
    const e = press((ev) => result.current.startMove(ev, A), 100, 100);
    expect(e.defaultPrevented).toBe(true);
    expect(calls.onSelectElement).toHaveBeenCalledWith('a', false);
    send('pointermove', 180, 140);
    expect(result.current.elements[0]).toMatchObject({ x: 176, y: 136 });
    expect(calls.onUpdateElements).not.toHaveBeenCalled();
    send('pointerup', 180, 140);
    expect(committed()).toEqual({ a: { ...A, x: 176, y: 136 } });
    expect(result.current.elements[0]).toBe(A);
  });

  it('commits a drag brought back near its start as it was last shown', () => {
    const { result } = mount();
    press((ev) => result.current.startMove(ev, A), 100, 100);
    send('pointermove', 180, 140);
    send('pointerup', 102, 100);
    expect(committed().a).toMatchObject({ x: 176, y: 136 });
  });

  it('shows the guides of a lone element, and none once it is dropped', () => {
    const { result } = mount({ baseElements: [A, B] });
    press((ev) => result.current.startMove(ev, A), 100, 100);
    send('pointermove', 100 + 700, 100);
    expect(result.current.guides).toContainEqual(expect.objectContaining({ axis: 'v' }));
    send('pointerup', 100 + 700, 100);
    expect(result.current.guides).toEqual([]);
  });

  it('asks to type in the selected text box when it is pressed without a drag', () => {
    const { result } = mount({ selectedIds: ['t'] });
    press((ev) => result.current.startMove(ev, NOTE), 1210, 100);
    send('pointerup', 1210, 100);
    expect(calls.onTypeIn).toHaveBeenCalledWith(NOTE, expect.objectContaining({ type: 'pointerup' }));
  });

  it('names what the handles act on: one element, or the box around several', () => {
    const { result, rerender } = mount({ selectedIds: ['a'] });
    expect(result.current.single).toBe(A);
    expect(result.current.groupBox).toBe(null);
    rerender({ ...calls, frameRef: { current: null }, scale: 0.5, slideId: 's1', baseElements: [A, B], selectedIds: ['a', 'b'] });
    expect(result.current.single).toBe(null);
    expect(result.current.groupBox).toMatchObject({ x1: 96, y1: 96, x2: 1000, y2: 704 });
  });

  it('resizes and rotates the selected element', () => {
    const { result } = mount({ selectedIds: ['a'] });
    press((ev) => result.current.startResize(ev, A, 'e'), 296, 148);
    send('pointerup', 376, 148);
    expect(committed().a).toMatchObject({ x: 96, w: 280 });
    calls.onUpdateElements.mockClear();
    press((ev) => result.current.startRotate(ev, A), 196, 40);
    send('pointermove', 400, 148);
    expect(result.current.single.rot).toBe(90);
    send('pointerup', 400, 148);
    expect(committed().a.rot).toBe(90);
  });

  it('leaves a press of another button on any handle to the menu', () => {
    const { result } = mount({ selectedIds: ['a', 'b'] });
    const starts = {
      startMove: (ev) => result.current.startMove(ev, A),
      startResize: (ev) => result.current.startResize(ev, A, 'e'),
      startRotate: (ev) => result.current.startRotate(ev, A),
      startGroupResize: (ev) => result.current.startGroupResize(ev, 'se'),
      startGroupRotate: (ev) => result.current.startGroupRotate(ev),
      startOnSlide: (ev) => result.current.startOnSlide(ev),
    };
    for (const [name, start] of Object.entries(starts)) {
      expect(press(start, 100, 100, { button: 2 }).defaultPrevented, name).toBe(false);
      send('pointermove', 300, 300);
      send('pointerup', 300, 300);
    }
    expect(calls.onUpdateElements).not.toHaveBeenCalled();
    expect(calls.onMarqueeSelect).not.toHaveBeenCalled();
  });

  it('tilts the group box while the group turns', () => {
    const { result } = mount({ selectedIds: ['a', 'b'] });
    press((ev) => result.current.startGroupRotate(ev), 548, 40);
    send('pointermove', 1200, 400);
    expect(result.current.groupBox).toMatchObject({ x1: 96, y1: 96, x2: 1000, y2: 704, rot: 90 });
    send('pointerup', 1200, 400);
    expect(result.current.groupBox.rot).toBeUndefined();
    expect(Object.keys(committed())).toEqual(['a', 'b']);
  });

  it('sweeps a marquee over the slide, or reports a tap', () => {
    const { result } = mount();
    press((ev) => result.current.startOnSlide(ev), 700, 500);
    send('pointermove', 60, 60);
    expect(result.current.marquee).toEqual({ x: 60, y: 60, w: 640, h: 440 });
    send('pointerup', 60, 60);
    expect(calls.onMarqueeSelect).toHaveBeenCalledWith(['a']);
    expect(result.current.marquee).toBe(null);
    press((ev) => result.current.startOnSlide(ev), 700, 500, { pointerType: 'touch' });
    send('pointerup', 700, 500);
    expect(calls.onSelectElement).toHaveBeenCalledWith(null);
    expect(calls.onTapSlide).toHaveBeenCalledTimes(1);
  });

  it('draws with the tool it is given', () => {
    const { result, rerender } = mount({ drawTool: 'ellipse' });
    press((ev) => result.current.startOnSlide(ev), 400, 400);
    send('pointerup', 560, 480);
    expect(calls.onDrawElement).toHaveBeenCalledWith('ellipse', { x: 400, y: 400, w: 160, h: 80 });
    rerender({ ...calls, frameRef: { current: { getBoundingClientRect: () => RECT } }, scale: 0.5, slideId: 's1', baseElements: [], selectedIds: [], drawTool: 'pen' });
    press((ev) => result.current.startOnSlide(ev), 400, 400);
    send('pointermove', 500, 450);
    expect(result.current.penStroke).toEqual([{ x: 400, y: 400 }, { x: 500, y: 450 }]);
    send('pointerup', 600, 400);
    expect(calls.onDrawElement).toHaveBeenLastCalledWith('path', expect.objectContaining({ x: 400, y: 400, w: 200, h: 50 }));
    expect(result.current.penStroke).toBe(null);
  });

  it('reads the snap setting', () => {
    store.set(GENERAL_STORAGE_KEY, JSON.stringify({ snapToGrid: false }));
    const { result } = mount();
    press((ev) => result.current.startMove(ev, A), 100, 100);
    send('pointerup', 114, 106);
    expect(committed().a).toMatchObject({ x: 110, y: 102 });
  });

  it.each([
    ['abort', ({ result }) => act(() => result.current.abort())],
    ['another slide', ({ rerender, props }) => rerender({ ...props, slideId: 's2' })],
    ['another pointer', () => send('pointerdown', 0, 0, { pointerId: 2 })],
    ['pointercancel', () => send('pointercancel', 0, 0)],
  ])('drops a gesture, uncommitted, on %s', (_, end) => {
    const props = { ...calls, frameRef: { current: { getBoundingClientRect: () => RECT } }, scale: 0.5, slideId: 's1', baseElements: [A, B], selectedIds: [] };
    const { result, rerender } = mount(props);
    press((ev) => result.current.startMove(ev, A), 100, 100);
    send('pointermove', 180, 140);
    end({ result, rerender, props });
    expect(result.current.elements[0]).toBe(A);
    send('pointerup', 180, 140);
    expect(calls.onUpdateElements).not.toHaveBeenCalled();
  });

  it('gives a screen point as a point of the slide', () => {
    expect(mount().result.current.toSlide(110, 70)).toEqual({ x: 200, y: 100 });
  });
});
