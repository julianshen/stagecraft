import { useEffect, useRef, useState } from 'react';

// A settings store (`createSettingsStore`) as state, shared with the app's other tabs: `[values, save]`. What another
// tab saves shows here, and `save(patch)` writes only what it names, over what is stored by then, so a tab never puts
// back its own old copy of the rest.
export function useStoredSettings(store) {
  const [values, setValues] = useState(store.read);
  // What this tab last knew to be stored, and the changes storage refused to take: this tab is all that holds those,
  // until a write is taken or another tab stores a value of its own for them.
  const stored = useRef(values);
  const refused = useRef({});
  const readStored = () => {
    const now = store.read();
    refused.current = Object.fromEntries(Object.entries(refused.current).filter(([k]) => now[k] === stored.current[k]));
    stored.current = now;
    return now;
  };

  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== store.key && e.key !== null) return; // null: all of it was cleared
      setValues({ ...readStored(), ...refused.current });
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [store]);

  const save = (patch) => {
    const now = readStored();
    const changes = { ...refused.current, ...patch };
    const next = { ...now, ...changes };
    if (store.write(next)) {
      stored.current = next;
      refused.current = {};
    } else refused.current = changes;
    setValues(next);
  };
  return [values, save];
}
