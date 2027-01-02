import { describe, it, expect, vi } from 'vitest';
import { stubLocalStorage } from '../../../../tests/helpers/localStorage.js';
import { createSettingsStore } from './storedSettings.js';

const store = stubLocalStorage();
const s = createSettingsStore('k', { on: true, n: 1 }, {
  on: (v) => typeof v === 'boolean',
  n: (v) => Number.isInteger(v),
});

describe('createSettingsStore', () => {
  it('reads defaults, valid stored values, and drops invalid or unknown keys', () => {
    expect(s.read()).toEqual({ on: true, n: 1 });
    store.set('k', JSON.stringify({ on: false, n: 'x', extra: 1 }));
    expect(s.read()).toEqual({ on: false, n: 1 });
  });

  it('round-trips through write', () => {
    expect(s.write({ on: false, n: 7 })).toBe(true);
    expect(s.read()).toEqual({ on: false, n: 7 });
  });

  it('has what an earlier version stored brought up to date before it is checked', () => {
    const renamed = createSettingsStore('k', { n: 1 }, { n: Number.isInteger }, ({ old, ...rest }) => ({ n: old, ...rest }));
    store.set('k', JSON.stringify({ old: 5 }));
    expect(renamed.read()).toEqual({ n: 5 });
    store.set('k', JSON.stringify({ old: 5, n: 6 }));
    expect(renamed.read()).toEqual({ n: 6 });
    store.set('k', 'null');
    expect(renamed.read()).toEqual({ n: 1 });
  });

  it('survives malformed JSON and unavailable storage on read and write', () => {
    store.set('k', '{bad');
    expect(s.read()).toEqual({ on: true, n: 1 });
    vi.stubGlobal('localStorage', undefined);
    expect(s.read()).toEqual({ on: true, n: 1 });
    expect(s.write({ on: true, n: 1 })).toBe(false);
  });
});
