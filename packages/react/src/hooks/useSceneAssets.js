import { useEffect, useReducer } from 'react';
import { ensureAssets } from '@stagecraft/renderer/canvas/assets.js';

/**
 * Loads a scene's pictures and fonts into `env`, and renders again once they have come. Returns a number that is new
 * each time: what is painted depends on it. `size` is whatever the scene is shown at: a new one checks again, since a
 * picture the bounded image cache has dropped meanwhile must be decoded again (a cheap no-op otherwise). Nothing is
 * loaded while `wanted` is false.
 */
export function useSceneAssets(scene, env, size, wanted = true) {
  const [rev, changed] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    if (!wanted) return undefined;
    let live = true;
    ensureAssets(scene, env).then((any) => { if (any && live) changed(); });
    return () => { live = false; };
  }, [scene, env, size, wanted]);
  return rev;
}
