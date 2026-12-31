import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createSettingsStore } from '@stagecraft/react/lib/storedSettings.js';
import { stubLocalStorage } from '../../../../tests/helpers/localStorage.js';
import { otherTabSaves } from '../../../../tests/helpers/otherTab.js';
import { useStoredSettings } from './useStoredSettings.js';

const store = stubLocalStorage();
const isNumber = (v) => typeof v === 'number';
const settings = createSettingsStore('k', { a: 1, b: 1 }, { a: isNumber, b: isNumber });
const use = () => renderHook(() => useStoredSettings(settings)).result;
const save = (hook, patch) => act(() => hook.current[1](patch));

describe('useStoredSettings', () => {
  it('saves only what was changed, over what another tab has saved since', () => {
    const hook = use();
    otherTabSaves(store, 'k', { a: 2 }, { told: false });
    save(hook, { b: 3 });
    expect(JSON.parse(store.get('k'))).toEqual({ a: 2, b: 3 });
    expect(hook.current[0]).toEqual({ a: 2, b: 3 });
  });

  it('shows what another tab saves, and the defaults once storage is cleared', () => {
    const hook = use();
    otherTabSaves(store, 'k', { a: 2 });
    expect(hook.current[0]).toEqual({ a: 2, b: 1 });
    store.clear();
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: null })); });
    expect(hook.current[0]).toEqual({ a: 1, b: 1 });
  });

  it('keeps or gives up a refused change whole, the last one of the same values', () => {
    const hook = use();
    const { setItem } = localStorage;
    localStorage.setItem = () => { throw new Error('full'); };
    save(hook, { a: 2, b: 2 });
    save(hook, { a: 3, b: 3 });
    expect(hook.current[0]).toEqual({ a: 3, b: 3 });
    localStorage.setItem = setItem;
    otherTabSaves(store, 'k', { a: 9 });
    expect(hook.current[0]).toEqual({ a: 9, b: 1 }); // not the other tab's `a` with the `b` that went with this one's
  });

  it('takes no notice of other keys, nor of anything once unmounted', () => {
    const { result, unmount } = renderHook(() => useStoredSettings(settings));
    const before = result.current[0];
    otherTabSaves(store, 'other', { a: 2 });
    expect(result.current[0]).toBe(before);
    unmount();
    otherTabSaves(store, 'k', { a: 2 });
    expect(result.current[0]).toBe(before);
  });

  it('keeps every change of the session where storage refuses to be written', () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('full'); } });
    const hook = use();
    save(hook, { a: 2 });
    save(hook, { b: 3 });
    expect(hook.current[0]).toEqual({ a: 2, b: 3 });
  });

  it('keeps a change storage refused when another tab saves, and stores it with the next that is taken', () => {
    const hook = use();
    const { setItem } = localStorage;
    localStorage.setItem = () => { throw new Error('full'); };
    save(hook, { a: 2 });
    localStorage.setItem = setItem;
    otherTabSaves(store, 'k', { b: 5 });
    expect(hook.current[0]).toEqual({ a: 2, b: 5 });
    save(hook, { b: 6 });
    expect(JSON.parse(store.get('k'))).toEqual({ a: 2, b: 6 });
    otherTabSaves(store, 'k', { a: 9 }); // stored by now, so no longer this tab's to keep
    expect(hook.current[0]).toEqual({ a: 9, b: 6 });
  });

  it.each([true, false])('gives up a refused change once another tab stores its own (told of it: %s)', (told) => {
    const hook = use();
    const { setItem } = localStorage;
    localStorage.setItem = () => { throw new Error('full'); };
    save(hook, { a: 2 });
    localStorage.setItem = setItem;
    otherTabSaves(store, 'k', { a: 9 }, { told });
    expect(hook.current[0].a).toBe(told ? 9 : 2);
    save(hook, { b: 6 });
    expect(JSON.parse(store.get('k'))).toEqual({ a: 9, b: 6 });
    expect(hook.current[0]).toEqual({ a: 9, b: 6 });
  });
});
