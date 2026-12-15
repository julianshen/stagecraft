import { afterEach, describe, expect, it, vi } from 'vitest';
import { observeResize } from './observeResize.js';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('observeResize', () => {
  it('observes the node and stops when asked', () => {
    const observed = [];
    const disconnect = vi.fn();
    let notify;
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback) { notify = callback; }
      observe(node) { observed.push(node); }
      disconnect() { disconnect(); }
    });
    const node = document.createElement('div');
    const onResize = vi.fn();
    const stop = observeResize(node, onResize);
    expect(observed).toEqual([node]);
    notify([]);
    expect(onResize).toHaveBeenCalledOnce();
    stop();
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it('listens for window resizes where there is no ResizeObserver, and stops when asked', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const onResize = vi.fn();
    const stop = observeResize(document.createElement('div'), onResize);
    window.dispatchEvent(new Event('resize'));
    expect(onResize).toHaveBeenCalledOnce();
    stop();
    window.dispatchEvent(new Event('resize'));
    expect(onResize).toHaveBeenCalledOnce();
  });

  it('does nothing without a node', () => {
    const added = vi.spyOn(window, 'addEventListener');
    vi.stubGlobal('ResizeObserver', undefined);
    expect(observeResize(null, () => {})).toBeTypeOf('function');
    expect(added).not.toHaveBeenCalled();
  });
});
