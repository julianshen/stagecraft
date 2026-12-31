import { act } from '@testing-library/react';

// Another tab of the app: its saved settings land in the shared storage, and this tab is told of it with a `storage`
// event (pass `told: false` for a save this tab has not heard of yet).
export function otherTabSaves(store, key, patch, { told = true } = {}) {
  store.set(key, JSON.stringify({ ...JSON.parse(store.get(key) ?? '{}'), ...patch }));
  if (told) act(() => { window.dispatchEvent(new StorageEvent('storage', { key })); });
}
