import { describe, it, expect, vi } from 'vitest';
import { stubLocalStorage } from '../../../../tests/helpers/localStorage.js';
import { GENERAL_STORAGE_KEY, GENERAL_DEFAULTS, readGeneralSettings } from './generalSettings.js';

const store = stubLocalStorage();

describe('readGeneralSettings', () => {
  it('exposes the storage key SettingsView writes (the shared contract)', () => {
    expect(GENERAL_STORAGE_KEY).toBe('stagecraft.general');
  });

  it('defaults both toggles to true and no talk target when nothing is stored', () => {
    expect(readGeneralSettings()).toEqual({ snapToGrid: true, showRulers: true, presentTarget: 0, drawOnCanvas: true, editOnCanvas: true });
  });

  it('returns a stored talk target in whole minutes', () => {
    store.set(GENERAL_STORAGE_KEY, JSON.stringify({ presentTarget: 40 }));
    expect(readGeneralSettings().presentTarget).toBe(40);
  });

  it('rejects a talk target that is not a sane whole number of minutes', () => {
    for (const bad of [-5, 1.5, 'forty', 100000, NaN, null, true]) {
      store.set(GENERAL_STORAGE_KEY, JSON.stringify({ presentTarget: bad }));
      expect(readGeneralSettings().presentTarget).toBe(0);
    }
  });

  it('returns stored false values', () => {
    store.set(GENERAL_STORAGE_KEY, JSON.stringify({ snapToGrid: false, showRulers: false }));
    expect(readGeneralSettings()).toEqual({ snapToGrid: false, showRulers: false, presentTarget: 0, drawOnCanvas: true, editOnCanvas: true });
  });

  it('defaults a key missing from a partial stored object', () => {
    store.set(GENERAL_STORAGE_KEY, JSON.stringify({ showRulers: false }));
    expect(readGeneralSettings()).toEqual({ snapToGrid: true, showRulers: false, presentTarget: 0, drawOnCanvas: true, editOnCanvas: true });
  });

  // Saving any setting saved these two as well, off: that was no one's choice.
  it('draws and edits on canvas whatever was stored while that was off by default', () => {
    store.set(GENERAL_STORAGE_KEY, JSON.stringify({ snapToGrid: false, canvasRenderer: false, canvasEditor: false }));
    expect(readGeneralSettings()).toMatchObject({ snapToGrid: false, drawOnCanvas: true, editOnCanvas: true });
    store.set(GENERAL_STORAGE_KEY, JSON.stringify({ drawOnCanvas: false, editOnCanvas: false }));
    expect(readGeneralSettings()).toMatchObject({ drawOnCanvas: false, editOnCanvas: false });
  });

  it('falls back to the defaults on malformed JSON', () => {
    store.set(GENERAL_STORAGE_KEY, '{not json');
    expect(readGeneralSettings()).toEqual(GENERAL_DEFAULTS);
  });

  it('falls back to the defaults on a stored non-object', () => {
    store.set(GENERAL_STORAGE_KEY, 'null');
    expect(readGeneralSettings()).toEqual(GENERAL_DEFAULTS);
  });

  it('treats a non-boolean stored value as absent (defaults true)', () => {
    store.set(GENERAL_STORAGE_KEY, JSON.stringify({ snapToGrid: 'no', showRulers: 0 }));
    expect(readGeneralSettings()).toEqual({ snapToGrid: true, showRulers: true, presentTarget: 0, drawOnCanvas: true, editOnCanvas: true });
  });

  it('returns only the live keys (legacy inert keys are dropped)', () => {
    store.set(GENERAL_STORAGE_KEY, JSON.stringify({ snapToGrid: false, autosave: false, language: 'fr-FR' }));
    expect(readGeneralSettings()).toEqual({ snapToGrid: false, showRulers: true, presentTarget: 0, drawOnCanvas: true, editOnCanvas: true });
  });

  it('falls back to the defaults when storage itself throws', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('denied'); } });
    expect(readGeneralSettings()).toEqual(GENERAL_DEFAULTS);
  });

  it('falls back to the defaults when localStorage is unavailable entirely', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(readGeneralSettings()).toEqual(GENERAL_DEFAULTS);
  });
});
