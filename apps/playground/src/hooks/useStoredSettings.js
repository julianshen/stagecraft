import { useEffect, useRef, useState } from 'react';

// A settings store (`createSettingsStore`) as state, shared with the app's other tabs: `[values, save]`. What another
// tab saves shows here, and `save(patch)` writes only what it names, over what is stored by then, so a tab never puts
// back its own old copy of the rest.
export function useStoredSettings(store) {
  const [values, setValues] = useState(store.read);
  // What this tab last knew to be stored, and the changes (patches) storage refused to take: this tab is all that
  // holds those, until a write is taken. One is given up, whole, once another tab stores a value of its own for any
  // part of it, since the parts of a change belong together.
  const stored = useRef(values);
  const refused = useRef([]);
  const readStored = () => {
    const now = store.read();
    refused.current = refused.current.filter((patch) => Object.keys(patch).every((k) => now[k] === stored.current[k]));
    stored.current = now;
    return now;
  };

  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== store.key && e.key !== null) return; // null: all of it was cleared
      setValues(Object.assign({}, readStored(), ...refused.current));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [store]);

  const save = (patch) => {
    const now = readStored();
    // An earlier change this one replaces altogether has nothing left to keep.
    const changes = [...refused.current.filter((earlier) => !Object.keys(earlier).every((k) => k in patch)), patch];
    const next = Object.assign({}, now, ...changes);
    if (store.write(next)) {
      stored.current = next;
      refused.current = [];
    } else refused.current = changes;
    setValues(next);
  };
  return [values, save];
}
