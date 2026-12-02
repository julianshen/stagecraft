import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { IMAGE_DIAGNOSTIC_CODES } from '@stagecraft/renderer/canvas/imageCache.js';
import { EMPTY_HANDLES } from './imageHandles.js';

const nextImageState = (current, { scene, signature, cache, status, handles = EMPTY_HANDLES, diagnostics = [] }) => ({
  scene,
  signature,
  cache,
  status,
  handles,
  diagnostics,
  epoch: current.epoch + (status === 'ready' && (
    current.status !== 'ready' || current.cache !== cache || current.signature !== signature
  ) ? 1 : 0),
});

/** Keeps the SVG first-visit fallback while making live cached revisits synchronous. */
export function useCanonicalImageReadiness(sceneResult, cache, source) {
  const scene = sceneResult?.status === 'ready' ? sceneResult.scene : null;
  const sceneImages = useMemo(() => scene?.nodes.filter(node => node.type === 'image').map(node => node.paint.image) ?? [], [scene]);
  const signature = useMemo(() => sceneImages.length
    ? JSON.stringify([scene.slideId, sceneImages.map(image => [image.id, image.assetId, image.crop, image.orientation])])
    : null, [scene, sceneImages]);
  const [imageState, setImageState] = useState(() => ({
    scene: null, signature: null, cache: null, status: 'ready', handles: EMPTY_HANDLES, diagnostics: [], epoch: 0,
  }));
  const warmCacheRef = useRef(cache);
  const warmedSlidesRef = useRef(new Map());
  const currentStateMatches = imageState.cache === cache && imageState.signature === signature;
  const alreadyReady = currentStateMatches && imageState.status === 'ready';
  const warmSignature = warmCacheRef.current === cache ? warmedSlidesRef.current.get(scene?.slideId) : null;
  const cached = sceneImages.length && !alreadyReady && warmSignature === signature
    ? cache?.peek(sceneImages, { sessionKey: 'presentation', touch: false })
    : null;
  const cachedReady = cached?.status === 'ready';
  const stateForScene = sceneImages.length === 0
    ? { status: 'ready', handles: EMPTY_HANDLES, diagnostics: [], epoch: imageState.epoch }
    : cachedReady
      ? { status: 'ready', handles: cached.handles, diagnostics: [], epoch: imageState.epoch }
      : currentStateMatches
        ? imageState
        : { status: 'loading', handles: EMPTY_HANDLES, diagnostics: [], epoch: imageState.epoch };

  useLayoutEffect(() => {
    if (warmCacheRef.current !== cache) {
      warmCacheRef.current = cache;
      warmedSlidesRef.current.clear();
    }
    if (!sceneImages.length || !scene) {
      setImageState(current => nextImageState(current, {
        scene, signature, cache, status: 'ready',
      }));
      return undefined;
    }
    if (!cache) {
      setImageState(current => nextImageState(current, {
        scene, signature, cache, status: 'failed', diagnostics: [{ code: IMAGE_DIAGNOSTIC_CODES.disposed }],
      }));
      return undefined;
    }

    // A render-time hit is non-touching. Promote it only once the render has committed.
    const live = cache.peek(sceneImages, { sessionKey: 'presentation', touch: false });
    if (live?.status === 'ready') {
      const promoted = cache.peek(sceneImages, { sessionKey: 'presentation' });
      warmedSlidesRef.current.set(scene.slideId, signature);
      setImageState(current => current.cache === cache && current.signature === signature && current.status === 'ready'
        ? current
        : nextImageState(current, { scene, signature, cache, status: 'ready', handles: promoted.handles }));
      return undefined;
    }

    warmedSlidesRef.current.delete(scene.slideId);
    let cancelled = false;
    if (typeof source?.getImage !== 'function') {
      setImageState(current => nextImageState(current, {
        scene, signature, cache, status: 'failed', diagnostics: [{ code: IMAGE_DIAGNOSTIC_CODES.assetMissing }],
      }));
      return undefined;
    }
    setImageState(current => current.cache === cache && current.signature === signature && current.status === 'loading'
      ? current
      : nextImageState(current, { scene, signature, cache, status: 'loading' }));
    cache.ensure(sceneImages, assetId => source.getImage(assetId), { sessionKey: 'presentation' })
      .then(result => {
        if (cancelled) return;
        if (result.status !== 'ready' || result.diagnostics.length) {
          setImageState(current => nextImageState(current, {
            scene, signature, cache, status: 'failed', diagnostics: result.diagnostics,
          }));
          return;
        }
        warmedSlidesRef.current.set(scene.slideId, signature);
        setImageState(current => nextImageState(current, { scene, signature, cache, status: 'ready', handles: result.handles }));
      })
      .catch(() => {
        if (!cancelled) setImageState(current => nextImageState(current, {
          scene, signature, cache, status: 'failed', diagnostics: [{ code: IMAGE_DIAGNOSTIC_CODES.decodeFailed }],
        }));
      });
    return () => { cancelled = true; };
  }, [scene, signature, cache, source, sceneImages]);

  return stateForScene;
}
