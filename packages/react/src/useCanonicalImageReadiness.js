import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createCanonicalImageCache, IMAGE_DIAGNOSTIC_CODES } from '@stagecraft/renderer/canvas/imageCache.js';
import { EMPTY_HANDLES } from './imageHandles.js';

const nextImageState = (current, { scene, signature, cache, status, handles = EMPTY_HANDLES, diagnostics = [] }) => ({
  scene,
  signature,
  cache,
  status,
  handles,
  diagnostics,
  epoch: current.epoch + (status === 'ready' && (
    current.status !== 'ready' || current.cache !== cache || current.signature !== signature || current.handles !== handles
  ) ? 1 : 0),
});

/** Keeps the SVG first-visit fallback while making live cached revisits synchronous. */
export function useCanonicalImageReadiness(sceneResult, cache, source) {
  const scene = sceneResult?.status === 'ready' ? sceneResult.scene : null;
  const sceneImages = useMemo(() => scene?.nodes.filter(node => node.type === 'image').map(node => node.paint.image) ?? [], [scene]);
  const signature = useMemo(() => sceneImages.length
    ? JSON.stringify([scene.slideId, sceneImages.map(image => [image.id, image.assetId, image.crop, image.orientation, image.frame?.width, image.frame?.height])])
    : null, [scene, sceneImages]);
  const [imageState, setImageState] = useState(() => ({
    scene: null, signature: null, cache: null, status: 'ready', handles: EMPTY_HANDLES, diagnostics: [], epoch: 0,
  }));
  const [leaseRetryToken, setLeaseRetryToken] = useState(0);
  const warmCacheRef = useRef(cache);
  const warmedSlidesRef = useRef(new Map());
  const failedEnsureRef = useRef(null);
  const displayedLeaseRef = useRef(null);
  const leaseRetryRef = useRef(null);
  const currentStateMatches = imageState.cache === cache && imageState.signature === signature;
  const alreadyReady = currentStateMatches && imageState.status === 'ready';
  const cached = sceneImages.length && !alreadyReady
    ? cache?.peek(sceneImages, { sessionKey: 'presentation', touch: false })
    : null;
  const cachedReady = cached?.status === 'ready';
  const stateForScene = sceneImages.length === 0
    ? { status: 'ready', handles: EMPTY_HANDLES, diagnostics: [], epoch: imageState.epoch }
    : cachedReady
      ? { status: 'ready', handles: cached.handles, diagnostics: [], epoch: imageState.epoch }
      : imageState.cache === cache && imageState.scene?.slideId === scene?.slideId && imageState.status === 'ready'
        ? { status: 'ready', handles: imageState.handles, diagnostics: [], epoch: imageState.epoch }
        : currentStateMatches
        ? imageState
        : { status: 'loading', handles: EMPTY_HANDLES, diagnostics: [], epoch: imageState.epoch };

  // The render peek is non-touching; promoting/ensuring here completes before the browser paints,
  // so Konva never receives a handle that another cache operation has already retired.
  useLayoutEffect(() => {
    const retry = leaseRetryRef.current;
    if (retry) {
      const matches = retry.cache === cache && retry.source === source
        && retry.signature === signature && retry.slideId === scene?.slideId;
      leaseRetryRef.current = null;
      if (matches && displayedLeaseRef.current?.cache === cache) {
        // This effect runs after the loading fallback has committed, so the canvas no longer paints
        // these handles. Release them before the retry lets the cache evict the old allocation.
        displayedLeaseRef.current.release();
        displayedLeaseRef.current = null;
      }
    }
    if (warmCacheRef.current !== cache) {
      warmCacheRef.current = cache;
      warmedSlidesRef.current.clear();
      failedEnsureRef.current = null;
    }
    if (!sceneImages.length || !scene) {
      setImageState(current => nextImageState(current, {
        scene, signature, cache, status: 'ready',
      }));
      return undefined;
    }
    if (!cache) {
      return undefined;
    }

    // A render-time hit is non-touching. Promote it only once the render has committed.
    const live = cache.peek(sceneImages, { sessionKey: 'presentation', touch: false });
    if (live?.status === 'ready') {
      const promoted = cache.peek(sceneImages, { sessionKey: 'presentation' });
      warmedSlidesRef.current.set(scene.slideId, signature);
      failedEnsureRef.current = null;
      setImageState(current => current.cache === cache && current.signature === signature && current.status === 'ready'
        ? current
        : nextImageState(current, { scene, signature, cache, status: 'ready', handles: promoted.handles }));
      return undefined;
    }

    if (failedEnsureRef.current?.cache === cache && failedEnsureRef.current?.source === source
      && failedEnsureRef.current?.signature === signature) return undefined;
    warmedSlidesRef.current.delete(scene.slideId);
    let cancelled = false;
    if (typeof source?.getImage !== 'function') {
      failedEnsureRef.current = { cache, source, signature };
      setImageState(current => nextImageState(current, {
        scene, signature, cache, status: 'failed', diagnostics: [{ code: IMAGE_DIAGNOSTIC_CODES.assetMissing }],
      }));
      return undefined;
    }
    // Keep the prior bitmap alive at the edited frame while the larger decode is pending; a failed
    // ensure changes the surface decision to images-unavailable and the SVG replaces this canvas.
    setImageState(current => current.cache === cache && current.scene?.slideId === scene.slideId
      && current.status === 'ready'
      ? { ...current, scene, signature }
      : current.cache === cache && current.signature === signature && current.status === 'loading'
        ? current
        : nextImageState(current, { scene, signature, cache, status: 'loading' }));
    cache.ensure(sceneImages, assetId => source.getImage(assetId), { sessionKey: 'presentation' })
      .then(result => {
        if (cancelled) return;
        if (result.status !== 'ready' || result.diagnostics.length) {
          const displayLease = displayedLeaseRef.current;
          if (result.diagnostics.some(item => item.code === IMAGE_DIAGNOSTIC_CODES.memoryCap)
            && displayLease?.cache === cache && displayLease.handles.size > 0) {
            // The replacement may fit once its currently displayed decode is no longer pinned. First
            // commit the loading fallback; the effect above then releases that lease and retries once.
            failedEnsureRef.current = null;
            leaseRetryRef.current = { cache, source, signature, slideId: scene.slideId };
            setImageState(current => nextImageState(current, {
              scene, signature, cache, status: 'loading', handles: EMPTY_HANDLES,
            }));
            setLeaseRetryToken(token => token + 1);
            return;
          }
          failedEnsureRef.current = { cache, source, signature };
          setImageState(current => nextImageState(current, {
            scene, signature, cache, status: 'failed', diagnostics: result.diagnostics,
          }));
          return;
        }
        failedEnsureRef.current = null;
        warmedSlidesRef.current.set(scene.slideId, signature);
        setImageState(current => nextImageState(current, { scene, signature, cache, status: 'ready', handles: result.handles }));
      })
      .catch(() => {
        if (!cancelled) {
          failedEnsureRef.current = { cache, source, signature };
          setImageState(current => nextImageState(current, {
            scene, signature, cache, status: 'failed', diagnostics: [{ code: IMAGE_DIAGNOSTIC_CODES.decodeFailed }],
          }));
        }
      });
    return () => { cancelled = true; };
  }, [scene, signature, cache, source, sceneImages, leaseRetryToken]);

  // Keep every handle published to the canvas pinned in the cache. A superseded decode may finish
  // after its effect is cancelled; the cache can retire entries then, but it must not close the
  // bitmap the canvas is still painting while the replacement is pending.
  useLayoutEffect(() => {
    const current = displayedLeaseRef.current;
    const handles = stateForScene.status === 'ready' ? stateForScene.handles : EMPTY_HANDLES;
    if (current?.cache === cache && current?.handles === handles) return;
    const release = cache && handles.size ? cache.retain(handles) : null;
    displayedLeaseRef.current = release ? { cache, handles, release } : null;
    current?.release();
  }, [cache, stateForScene.status, stateForScene.handles]);

  useLayoutEffect(() => () => {
    displayedLeaseRef.current?.release();
    displayedLeaseRef.current = null;
  }, []);

  return stateForScene;
}

/** A decoded-image cache belongs to one canvas instance and one source session. */
export function useCanonicalImageCache(editor, source, enabled = true) {
  const [owner, setOwner] = useState(null);
  const ownerRef = useRef(null);
  useLayoutEffect(() => {
    return () => {
      const current = ownerRef.current;
      if (current) {
        current.cache.dispose();
        ownerRef.current = null;
      }
    };
  }, [editor, source]);
  useLayoutEffect(() => {
    if (!enabled) return;
    const current = ownerRef.current;
    if (current?.editor === editor && current?.source === source) return;
    const next = { editor, source, cache: createCanonicalImageCache() };
    ownerRef.current = next;
    setOwner(next);
  }, [editor, source, enabled]);
  return enabled && owner?.editor === editor && owner?.source === source ? owner.cache : null;
}
