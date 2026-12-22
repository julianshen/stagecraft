import { describe, expect, it, vi } from 'vitest';
import { canFullscreen, enterFullscreen, exitFullscreen, fullscreenElement, isStandalone, onFullscreenChange } from './fullscreen.js';

function fakeDocument({ enabled = true, prefixed = false } = {}) {
  const listeners = {};
  const doc = {
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
    removeEventListener: (type, fn) => { listeners[type] = (listeners[type] || []).filter((f) => f !== fn); },
    fire: (type) => (listeners[type] || []).forEach((fn) => fn()),
    listeners,
  };
  const el = { ownerDocument: doc };
  const key = prefixed ? 'webkit' : '';
  doc[prefixed ? 'webkitFullscreenEnabled' : 'fullscreenEnabled'] = enabled;
  el[prefixed ? 'webkitRequestFullscreen' : 'requestFullscreen'] = vi.fn(function request() { doc[prefixed ? 'webkitFullscreenElement' : 'fullscreenElement'] = this; return prefixed ? undefined : Promise.resolve(); });
  doc[prefixed ? 'webkitExitFullscreen' : 'exitFullscreen'] = vi.fn(() => { doc[prefixed ? 'webkitFullscreenElement' : 'fullscreenElement'] = null; return Promise.resolve(); });
  return { doc, el, key };
}

describe('full screen for the slide show', () => {
  it.each([[false], [true]])('enters and leaves full screen (prefixed: %s)', async (prefixed) => {
    const { doc, el } = fakeDocument({ prefixed });
    expect(canFullscreen(doc)).toBe(true);
    await expect(enterFullscreen(el)).resolves.toBe(true);
    expect(fullscreenElement(doc)).toBe(el);
    await exitFullscreen(doc);
    expect(fullscreenElement(doc)).toBeNull();
  });

  it('reports no full screen where the browser does not allow it, as on an iPhone', async () => {
    const { doc, el } = fakeDocument({ enabled: false });
    expect(canFullscreen(doc)).toBe(false);
    await expect(enterFullscreen(el)).resolves.toBe(false);
    expect(el.requestFullscreen).not.toHaveBeenCalled();
  });

  it('reports a refused request as no full screen, so the show goes on in the window', async () => {
    const { doc, el } = fakeDocument();
    el.requestFullscreen = vi.fn(() => Promise.reject(new TypeError('not allowed')));
    await expect(enterFullscreen(el)).resolves.toBe(false);
    expect(fullscreenElement(doc)).toBeNull();
  });

  it('asks during the gesture itself, not in a later task', () => {
    const { el } = fakeDocument();
    enterFullscreen(el);
    expect(el.requestFullscreen).toHaveBeenCalledOnce();
  });

  it('reports a request that throws, as older WebKit does, as no full screen', async () => {
    const { el } = fakeDocument();
    el.requestFullscreen = vi.fn(() => { throw new TypeError('not allowed'); });
    await expect(enterFullscreen(el)).resolves.toBe(false);
  });

  it('does not throw where the browser names a full-screen element but has no way to leave it (iPhone Safari)', async () => {
    const doc = { webkitFullscreenElement: {}, addEventListener() {}, removeEventListener() {} };
    expect(() => exitFullscreen(doc)).not.toThrow();
    await expect(exitFullscreen(doc)).resolves.toBeUndefined();
  });

  it('does not throw when leaving full screen is refused', async () => {
    const doc = { fullscreenElement: {}, exitFullscreen: () => { throw new TypeError('not allowed'); } };
    expect(() => exitFullscreen(doc)).not.toThrow();
    await expect(exitFullscreen(doc)).resolves.toBeUndefined();
    const rejecting = { fullscreenElement: {}, exitFullscreen: () => Promise.reject(new TypeError('not allowed')) };
    await expect(exitFullscreen(rejecting)).resolves.toBeUndefined();
  });

  it('leaves nothing to exit when not in full screen', async () => {
    const { doc } = fakeDocument();
    await exitFullscreen(doc);
    expect(doc.exitFullscreen).not.toHaveBeenCalled();
  });

  it('hears both the standard and the prefixed change event, and stops hearing them', () => {
    const { doc } = fakeDocument();
    const heard = vi.fn();
    const stop = onFullscreenChange(heard, doc);
    doc.fire('fullscreenchange');
    doc.fire('webkitfullscreenchange');
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    doc.fire('fullscreenchange');
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a Home Screen app on an iPhone', { navigator: { standalone: true }, matchMedia: () => ({ matches: false }) }, true],
    ['an installed app', { navigator: {}, matchMedia: (q) => ({ matches: q.includes('standalone') }) }, true],
    ['a browser tab', { navigator: {}, matchMedia: () => ({ matches: false }) }, false],
  ])('knows whether it runs as %s', (_, win, standalone) => {
    expect(isStandalone(win)).toBe(standalone);
  });
});
