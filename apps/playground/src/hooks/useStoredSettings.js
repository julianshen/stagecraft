import { useEffect, useRef, useState } from 'react';

// A settings store (`createSettingsStore`) as state, shared with the app's other tabs: `[values, save]`. What another
// tab saves shows here, and `save(patch)` writes only what it names, over what is stored by then, so a tab never puts
// back its own old copy of the rest.
export function useStoredSettings(store) {
  const [values, setValues] = useState(store.read);
  // Storage refused the last write: what this tab holds is then all there is of it.
  const unsaved = useRef(false);

  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== store.key && e.key !== null) return; // null: all of it was cleared
      unsaved.current = false;
      setValues(store.read());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [store]);

  const save = (patch) => {
    const next = { ...(unsaved.current ? values : store.read()), ...patch };
    unsaved.current = !store.write(next);
    setValues(next);
  };
  return [values, save];
}
