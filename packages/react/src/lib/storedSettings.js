// One persisted-settings contract for every Settings group: a localStorage key,
// frozen defaults, and a per-key validator. `read()` returns exactly the default
// keys, each falling back when absent, invalid, or the store is unreadable
// (unknown/legacy keys are dropped, after `upgrade` has had the stored object to carry
// over what an earlier version kept another way); `write(values)` persists and returns whether it
// could: where storage fails, the in-memory state stays authoritative for the session.
export function createSettingsStore(key, defaults, valid, upgrade = (stored) => stored) {
  const read = () => {
    let stored = {};
    try {
      stored = upgrade(JSON.parse(localStorage.getItem(key)) || {});
    } catch { /* unavailable storage / malformed JSON → defaults */ }
    return Object.fromEntries(Object.entries(defaults).map(
      ([k, dflt]) => [k, valid[k](stored[k]) ? stored[k] : dflt],
    ));
  };
  const write = (values) => {
    try {
      localStorage.setItem(key, JSON.stringify(values));
      return true;
    } catch { return false; /* storage unavailable */ }
  };
  return { key, defaults, read, write };
}
