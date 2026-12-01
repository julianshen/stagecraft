import { useEffect, useState } from 'react';

const currentDpr = () => globalThis.devicePixelRatio || 1;

/** Track display density changes, including moving a window between displays. */
export function useDevicePixelRatio() {
  const [dpr, setDpr] = useState(currentDpr);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return undefined;
    const query = matchMedia(`(resolution: ${dpr}dppx)`);
    const update = () => setDpr(currentDpr());
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [dpr]);
  return dpr;
}
