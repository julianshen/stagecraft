import { useEffect, useRef, useState } from 'react';

// A settings store (`createSettingsStore`) as state, shared with the app's other tabs: `[values, save]`. What another
// tab saves shows here, and `save(patch)` writes only what it names, over what is stored by then, so a tab never puts
// back its own old copy of the rest.
export function useStoredSettings(store) {
  const [values, setValues] = useState(store.read);
  // Changes storage refused to take: this tab is all that holds them, until a write is taken.
  const refused = useRef({});

  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== store.key && e.key !== null) return; // null: all of it was cleared
      setValues({ ...store.read(), ...refused.current });
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [store]);

  const save = (patch) => {
    const changes = { ...refused.current, ...patch };
    const next = { ...store.read(), ...changes };
    refused.current = store.write(next) ? {} : changes;
    setValues(next);
  };
  return [values, save];
}
