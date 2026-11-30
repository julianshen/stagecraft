import { Component, memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import Konva from 'konva/lib/Core.js';
import { Stage, Layer, Rect, Shape, Transformer } from 'react-konva/es/ReactKonvaCore';
import 'konva/lib/DragAndDrop.js';
import 'konva/lib/shapes/Rect.js';
import 'konva/lib/shapes/Transformer.js';
import { Image as KonvaImage } from 'konva/lib/shapes/Image.js';
import { createCanonicalPaintEnvironment, paintCanonicalNode } from '@stagecraft/renderer/canonical';
import { stageViewportLayout } from './stageViewportLayout.js';
import {
  EMU_PER_PX,
  MIN_OBJECT_SIZE_PX,
  ROTATION_SNAPS_15,
  clampTransformBox,
  geometriesEqual,
  normalizeTransformGeometry,
} from './transformGeometry.js';

const SELECTION_BLUE = '#2563eb';
// CSS px. The Transformer draws in absolute coordinates; the outline Rect sits in the
// scaled layer, so it divides by the stage scale.
const SELECTION_BORDER_PX = 2;

const frameBox = frame => ({
  centerX: frame.x + frame.width / 2,
  centerY: frame.y + frame.height / 2,
  width: frame.width,
  height: frame.height,
  rotation: frame.rotation,
});
const isCommitted = result => result === true || (typeof result === 'object' && result !== null && result.ok === true);
const MAX_STATIC_CACHE_BYTES = 30 * 1024 * 1024;

class GestureUnmountGuard extends Component {
  componentWillUnmount() {
    this.props.onUnmount?.();
  }
  render() {
    return this.props.children;
  }
}

// Scene layer content. Its rendered output depends only on the scene, the movability signature and
// the values a drag captures (ownerKey/policyKey/revision). selectionId is deliberately NOT part of the
// memo key: a selection change must repaint only the Transformer overlay, never the 256-object scene
// layer (KONVA-SELECT-RERENDER). Everything per-gesture that can change without a scene re-render is
// read through `latest` at event time, so the stale-closure hazard is removed rather than tolerated.
// scale, canRotate and fontEpochBump are not read here: scale lives on the Stage, canRotate on the
// Transformer, and fonts are resolved at paint time, so a font-epoch change repaints through the
// existing batchDraw effect without re-rendering this subtree.
const SceneContent = memo(function SceneContent({
  scene,
  movableSignature,
  revision,
  ownerKey,
  policyKey,
  latest,
  shapeRefs,
  bgRectRef,
  gestureRef,
  transformerRef,
  editingObjectId,
}) {
  const movable = useMemo(
    () => new Set(scene.nodes.filter((_node, index) => movableSignature[index] === '1').map(node => node.id)),
    [scene, movableSignature],
  );
  const nodeMovable = node => movable.has(node.id);
  return (<>
          <Rect
            ref={bgRectRef}
            x={0}
            y={0}
            width={scene.width}
            height={scene.height}
            fill={scene.background}
            onClick={() => latest.current.onSelect?.(null)}
            onTap={() => latest.current.onSelect?.(null)}
          />
          {scene.nodes.map(node => {
            const centerX = node.frame.x + node.frame.width / 2;
            const centerY = node.frame.y + node.frame.height / 2;
            const movable = nodeMovable(node);
            return (
              <Shape
                key={node.id}
                ref={instance => {
                  if (instance) shapeRefs.current.set(node.id, instance);
                  else shapeRefs.current.delete(node.id);
                }}
                name={node.id}
                x={centerX}
                y={centerY}
                offsetX={node.frame.width / 2}
                offsetY={node.frame.height / 2}
                width={node.frame.width}
                height={node.frame.height}
                rotation={node.frame.rotation}
                fill="transparent"
                draggable={movable}
                onMouseDown={e => {
                  if (e.evt?.button !== undefined && e.evt.button !== 0) return;
                  e.cancelBubble = true;
                  latest.current.onSelect?.(node.id);
                }}
                onTouchStart={e => {
                  if (e.evt?.touches && e.evt.touches.length > 1) return;
                  e.cancelBubble = true;
                  latest.current.onSelect?.(node.id);
                }}
                onTap={e => {
                  e.cancelBubble = true;
                  latest.current.onSelect?.(node.id);
                }}
                onDblClick={e => {
                  e.cancelBubble = true;
                  if (node.type === 'text' || node.textIds.length > 0) {
                    latest.current.onRequestTextEdit?.(node.id);
                  }
                }}
                onDragStart={e => {
                  if (
                    gestureRef.current !== null
                    || transformerRef.current?.isTransforming?.()
                    || (e.evt?.buttons !== undefined && (e.evt.buttons & 1) === 0)
                    || (e.evt?.touches && e.evt.touches.length > 1)
                    || !latest.current.isMovable(node)
                  ) {
                    e.target.stopDrag();
                    e.target.position({ x: centerX, y: centerY });
                    return;
                  }
                  latest.current.beginGesture({
                    kind: 'drag',
                    id: node.id,
                    slideId: scene.slideId,
                    ownerKey,
                    policyKey,
                    revision,
                    geometry: { ...node.geometry },
                    startCenterX: centerX,
                    startCenterY: centerY,
                    konvaNode: e.target,
                  });
                }}
                onDragMove={() => {
                  latest.current.ensureGestureCache();
                }}
                onDragEnd={e => {
                  if (gestureRef.current?.kind !== 'drag' || gestureRef.current.konvaNode !== e.target) {
                    return;
                  }
                  const g = latest.current.endGesture();
                  if (!e.target.getStage() || !g) {
                    return;
                  }
                  if (
                    g.stale
                    || g.id !== node.id
                    || g.id !== latest.current.selectionId
                    || g.ownerKey !== ownerKey
                    || g.policyKey !== policyKey
                    || g.slideId !== scene.slideId
                    || g.revision !== revision
                    || !latest.current.isMovable(node)
                  ) {
                    e.target.position({ x: centerX, y: centerY });
                    e.target.scale({ x: 1, y: 1 });
                    e.target.getLayer()?.batchDraw();
                    try {
                      latest.current.onError?.(new Error('Move could not be applied.'));
                    } catch {
                      return;
                    }
                    return;
                  }
                  const dx = Math.round((e.target.x() - g.startCenterX) * EMU_PER_PX);
                  const dy = Math.round((e.target.y() - g.startCenterY) * EMU_PER_PX);
                  if (dx === 0 && dy === 0) {
                    e.target.position({ x: g.startCenterX, y: g.startCenterY });
                    e.target.getLayer()?.batchDraw();
                    return;
                  }
                  const nextX = g.geometry.x + dx;
                  const nextY = g.geometry.y + dy;
                  if (!Number.isSafeInteger(nextX) || !Number.isSafeInteger(nextY)) {
                    e.target.position({ x: g.startCenterX, y: g.startCenterY });
                    e.target.scale({ x: 1, y: 1 });
                    e.target.getLayer()?.batchDraw();
                    try {
                      latest.current.onError?.(new Error('Invalid geometry coordinates.'));
                    } catch {
                      return;
                    }
                    return;
                  }
                  let committed = false;
                  try {
                    const result = latest.current.onMove?.({
                      slideId: g.slideId,
                      objectId: g.id,
                      geometry: { ...g.geometry, x: nextX, y: nextY },
                      expectedRevision: g.revision,
                    });
                    committed = isCommitted(result);
                  } catch {
                    committed = false;
                  }
                  if (!committed) {
                    e.target.position({ x: g.startCenterX, y: g.startCenterY });
                    e.target.scale({ x: 1, y: 1 });
                    e.target.getLayer()?.batchDraw();
                    try {
                      latest.current.onError?.(new Error('Move could not be applied.'));
                    } catch {
                      return;
                    }
                  }
                }}
                sceneFunc={ctx => {
                  paintCanonicalNode(ctx._context, node, latest.current.getEnv(), { omitText: node.id === editingObjectId });
                }}
                hitFunc={(ctx, shape) => {
                  ctx.beginPath();
                  if (node.hitShape === 'ellipse') {
                    ctx.ellipse(
                      node.frame.width / 2,
                      node.frame.height / 2,
                      node.frame.width / 2,
                      node.frame.height / 2,
                      0,
                      0,
                      Math.PI * 2,
                    );
                  } else {
                    ctx.rect(0, 0, node.frame.width, node.frame.height);
                  }
                  ctx.closePath();
                  ctx.fillStrokeShape(shape);
                }}
              />
            );
          })}
  </>);
});

export default function KonvaStage({
  scene,
  revision,
  ownerKey,
  policyKey,
  selectionId,
  zoom = 100,
  layout: suppliedLayout,
  viewportSize,
  scrollContainerRef,
  readOnly = false,
  canMove,
  canRotate,
  isGestureActiveRef,
  fontEpochBump = 0,
  cancelToken = 0,
  invalidateGestureRef,
  cancelGestureRef,
  onSelect,
  onMove,
  onRequestTextEdit,
  editingObjectId = null,
  onError,
}) {
  const gestureRef = useRef(null);
  const envRef = useRef(null);
  const stageRef = useRef(null);
  const bgRectRef = useRef(null);
  const transformerRef = useRef(null);
  const shapeRefs = useRef(new Map());
  const latest = useRef(null);
  // Movability is the only per-node render input that comes from callbacks whose identity changes every
  // render (readOnly/canMove), so the layer keys on a value signature instead of those functions.
  const movableSignature = scene.nodes.map(node => (isMovable(node) ? '1' : '0')).join('');
  const staticCacheRef = useRef(null);
  const sceneRef = useRef(scene);
  sceneRef.current = scene;

  function setGestureActive(active) {
    if (isGestureActiveRef) isGestureActiveRef.current = active;
  }

  const shiftSnapsRef = useRef(false);
  function applyShiftSnaps(shiftKey) {
    const tr = transformerRef.current;
    if (!tr || shiftSnapsRef.current === shiftKey) return;
    shiftSnapsRef.current = shiftKey;
    tr.rotationSnaps(shiftKey ? ROTATION_SNAPS_15 : []);
    tr.rotationSnapTolerance(shiftKey ? 7.5 : 0);
  }
  const lastContextRef = useRef(null);
  const nextContext = [ownerKey, policyKey, revision, scene.slideId, readOnly, zoom];
  if (
    lastContextRef.current
    && lastContextRef.current.some((val, idx) => val !== nextContext[idx])
    && gestureRef.current
  ) {
    gestureRef.current.stale = true;
  }
  lastContextRef.current = nextContext;

  function getEnv() {
    if (!envRef.current || envRef.current.getStats().disposed) {
      envRef.current = createCanonicalPaintEnvironment();
    }
    return envRef.current;
  }

  useEffect(() => {
    getEnv();
    return () => {
      envRef.current?.dispose();
      envRef.current = null;
    };
  }, [ownerKey]);

  useEffect(() => {
    if (fontEpochBump > 0) {
      getEnv().invalidateFonts();
      stageRef.current?.batchDraw();
    }
  }, [fontEpochBump]);

  const layout = suppliedLayout ?? stageViewportLayout(zoom, scene, viewportSize);
  const { scale, stageWidth, stageHeight } = layout;

  function clearStaticCache({ draw = true } = {}) {
    const cache = staticCacheRef.current;
    if (!cache) return;
    staticCacheRef.current = null;
    cache.cleanupListeners?.();
    cache.pointerCleanup?.();
    for (const imgNode of cache.nodes) {
      const canvas = imgNode.image?.();
      if (canvas && 'width' in canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      imgNode.destroy();
    }
    for (const shape of cache.hiddenShapes) {
      shape.visible(true);
    }
    if (draw) bgRectRef.current?.getLayer()?.batchDraw?.();
  }

  function getVisibleViewport() {
    const container = stageRef.current?.container?.();
    if (!container) {
      return { left: 0, top: 0, right: stageWidth, bottom: stageHeight, scrollTargets: [] };
    }
    const containerRect = container.getBoundingClientRect();
    if (containerRect.width <= 0 || containerRect.height <= 0) {
      return { left: 0, top: 0, right: stageWidth, bottom: stageHeight, scrollTargets: [] };
    }
    let clipLeft = 0;
    let clipTop = 0;
    let clipRight = window.innerWidth || document.documentElement.clientWidth || stageWidth;
    let clipBottom = window.innerHeight || document.documentElement.clientHeight || stageHeight;
    const scrollTargets = [window];
    for (let el = container.parentElement; el && el !== document.documentElement; el = el.parentElement) {
      const style = window.getComputedStyle(el);
      if (
        style.overflowX === 'auto' || style.overflowX === 'scroll' || style.overflowX === 'hidden' || style.overflowX === 'clip'
        || style.overflowY === 'auto' || style.overflowY === 'scroll' || style.overflowY === 'hidden' || style.overflowY === 'clip'
      ) {
        const r = el.getBoundingClientRect();
        clipLeft = Math.max(clipLeft, r.left);
        clipTop = Math.max(clipTop, r.top);
        clipRight = Math.min(clipRight, r.right);
        clipBottom = Math.min(clipBottom, r.bottom);
        scrollTargets.push(el);
      }
    }
    const left = Math.max(0, clipLeft - containerRect.left);
    const top = Math.max(0, clipTop - containerRect.top);
    const right = Math.min(stageWidth, clipRight - containerRect.left);
    const bottom = Math.min(stageHeight, clipBottom - containerRect.top);
    if (right <= left || bottom <= top) return null;
    return { left, top, right, bottom, scrollTargets };
  }

  function armPrewarmPointerLifecycle(activeNodeId, pointerId) {
    const cache = staticCacheRef.current;
    if (!cache?.prewarmed || cache.activeNodeId !== activeNodeId) return;
    cache.pointerCleanup?.();
    const onPointerEnd = event => {
      if (event.pointerId !== pointerId) return;
      const currentCache = staticCacheRef.current;
      if (!currentCache?.prewarmed || currentCache.activeNodeId !== activeNodeId) return;
      if (event.type === 'pointerup' && gestureRef.current?.id === activeNodeId) {
        promotePrewarmedCache(activeNodeId);
      } else if (event.type === 'pointercancel' || event.type === 'lostpointercapture') {
        if (gestureRef.current?.id === activeNodeId) cancelGesture({ restoreStart: true });
        else clearStaticCache();
      } else if (event.type === 'pointerup' && !gestureRef.current) {
        clearStaticCache();
      }
    };
    window.addEventListener('pointerup', onPointerEnd, true);
    window.addEventListener('pointercancel', onPointerEnd, true);
    window.addEventListener('lostpointercapture', onPointerEnd, true);
    cache.pointerCleanup = () => {
      window.removeEventListener('pointerup', onPointerEnd, true);
      window.removeEventListener('pointercancel', onPointerEnd, true);
      window.removeEventListener('lostpointercapture', onPointerEnd, true);
    };
  }

  function startStaticCache(activeNodeId, { prewarmPointerId = null } = {}) {
    clearStaticCache();
    const bgRect = bgRectRef.current;
    const layer = bgRect?.getLayer?.();
    const nodes = sceneRef.current?.nodes;
    if (!layer || !nodes || nodes.length <= 1) return;
    const activeIdx = nodes.findIndex(n => n.id === activeNodeId);
    if (activeIdx < 0) return;
    const activeShape = shapeRefs.current.get(activeNodeId);
    if (!activeShape) return;

    const belowShapes = [];
    const aboveShapes = [];
    for (let i = 0; i < nodes.length; i++) {
      if (i === activeIdx) continue;
      const shape = shapeRefs.current.get(nodes[i].id);
      if (!shape) continue;
      if (i < activeIdx) belowShapes.push(shape);
      else aboveShapes.push(shape);
    }
    let slices = [[belowShapes, 0], [aboveShapes, 1]].filter(([s]) => s.length > 0);
    if (slices.length === 0) return;

    const vis = getVisibleViewport();
    if (!vis) return;
    const marginX = vis.right - vis.left;
    const marginY = vis.bottom - vis.top;
    const rawX = Math.max(0, vis.left - marginX);
    const rawY = Math.max(0, vis.top - marginY);
    const rawRight = Math.min(stageWidth, vis.right + marginX);
    const rawBottom = Math.min(stageHeight, vis.bottom + marginY);
    if (rawRight <= rawX || rawBottom <= rawY) return;

    const snapshotRatio = layer.getCanvas().getPixelRatio() || 1;
    const sliceBytes = Math.ceil((rawRight - rawX) * snapshotRatio) * Math.ceil((rawBottom - rawY) * snapshotRatio) * 4;
    if (sliceBytes > MAX_STATIC_CACHE_BYTES) {
      return;
    }
    if (slices.length === 2 && 2 * sliceBytes > MAX_STATIC_CACHE_BYTES) {
      slices = [belowShapes.length >= aboveShapes.length ? [belowShapes, 0] : [aboveShapes, 1]];
    }

    const snapX = Math.max(0, Math.floor(rawX * snapshotRatio) / snapshotRatio);
    const snapY = Math.max(0, Math.floor(rawY * snapshotRatio) / snapshotRatio);
    const snapRight = Math.min(stageWidth, Math.ceil(rawRight * snapshotRatio) / snapshotRatio);
    const snapBottom = Math.min(stageHeight, Math.ceil(rawBottom * snapshotRatio) / snapshotRatio);
    const captureRect = { x: snapX, y: snapY, width: snapRight - snapX, height: snapBottom - snapY };
    if (captureRect.width <= 0 || captureRect.height <= 0) return;

    const captureSlice = () => layer.toCanvas({
      x: captureRect.x,
      y: captureRect.y,
      width: captureRect.width,
      height: captureRect.height,
      pixelRatio: snapshotRatio,
    });

    const captured = [];
    const insertedNodes = [];
    let cleanupListeners = null;
    const allSliceShapes = [...new Set([...belowShapes, ...aboveShapes])];
    const visibilityBeforeCapture = new Map([
      [bgRect, bgRect.visible()],
      [activeShape, activeShape.visible()],
      ...allSliceShapes.map(shape => [shape, shape.visible()]),
    ]);
    const setSliceVisibility = (shapes, visible) => {
      for (const shape of shapes) shape.visible(visible && visibilityBeforeCapture.get(shape));
    };
    bgRect.visible(false);
    activeShape.visible(false);
    try {
      if (slices.length === 2) {
        setSliceVisibility(aboveShapes, false);
        captured.push([0, captureSlice()]);
        setSliceVisibility(belowShapes, false);
        setSliceVisibility(aboveShapes, true);
        captured.push([1, captureSlice()]);
        setSliceVisibility(aboveShapes, false);
      } else {
        const [onlyShapes, zOffset] = slices[0];
        const chosenShapes = new Set(onlyShapes);
        setSliceVisibility(allSliceShapes.filter(shape => !chosenShapes.has(shape)), false);
        captured.push([zOffset, captureSlice()]);
        setSliceVisibility(onlyShapes, false);
      }

      for (const [zOffset, canvas] of captured) {
        const imgNode = new KonvaImage({
          x: (captureRect.x - (stageRef.current?.x() ?? 0)) / scale,
          y: (captureRect.y - (stageRef.current?.y() ?? 0)) / scale,
          width: canvas.width / (snapshotRatio * scale),
          height: canvas.height / (snapshotRatio * scale),
          image: canvas,
          listening: false,
          name: '__konva-static-cache',
        });
        layer.add(imgNode);
        imgNode.zIndex(activeShape.zIndex() + zOffset);
        insertedNodes.push(imgNode);
      }

      const onViewportChange = () => {
        const cache = staticCacheRef.current;
        if (!cache) return;
        const currentVis = getVisibleViewport();
        if (
          !currentVis
          || currentVis.left < cache.capturedRect.x
          || currentVis.top < cache.capturedRect.y
          || currentVis.right > cache.capturedRect.x + cache.capturedRect.width
          || currentVis.bottom > cache.capturedRect.y + cache.capturedRect.height
        ) {
          clearStaticCache();
        }
      };
      const onDprChange = () => {
        clearStaticCache();
      };
      const dprMql = typeof window.matchMedia === 'function'
        ? window.matchMedia(`(resolution: ${snapshotRatio}dppx)`)
        : null;
      dprMql?.addEventListener?.('change', onDprChange);
      for (const target of vis.scrollTargets) {
        target.addEventListener('scroll', onViewportChange, { passive: true });
      }
      window.addEventListener('resize', onViewportChange, { passive: true });
      cleanupListeners = () => {
        dprMql?.removeEventListener?.('change', onDprChange);
        for (const target of vis.scrollTargets) {
          target.removeEventListener('scroll', onViewportChange);
        }
        window.removeEventListener('resize', onViewportChange);
      };

      staticCacheRef.current = {
        nodes: insertedNodes,
        hiddenShapes: slices.flatMap(([s]) => s),
        capturedRect: captureRect,
        activeNodeId,
        prewarmed: prewarmPointerId !== null,
        cleanupListeners,
      };
      if (prewarmPointerId !== null) {
        armPrewarmPointerLifecycle(activeNodeId, prewarmPointerId);
      }
    } catch {
      cleanupListeners?.();
      for (const imgNode of insertedNodes) {
        imgNode.destroy();
      }
      for (const [, canvas] of captured) {
        if (canvas && 'width' in canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
      }
      staticCacheRef.current = null;
    } finally {
      const cachedShapes = new Set(staticCacheRef.current?.hiddenShapes ?? []);
      for (const [shape, wasVisible] of visibilityBeforeCapture) {
        shape.visible(cachedShapes.has(shape) ? false : wasVisible);
      }
    }
  }

  useEffect(() => clearStaticCache, [scene, fontEpochBump, scale, stageWidth, stageHeight]);

  useLayoutEffect(() => {
    const viewport = scrollContainerRef?.current;
    const stage = stageRef.current;
    if (!viewport || !stage) return undefined;
    let frame = 0;
    let lastLeft = viewport.scrollLeft;
    let lastTop = viewport.scrollTop;
    const onScroll = () => {
      const left = viewport.scrollLeft;
      const top = viewport.scrollTop;
      if (left === lastLeft && top === lastTop) return;
      lastLeft = left;
      lastTop = top;
      if (gestureRef.current) cancelGesture({ restoreStart: true, draw: false });
      else clearStaticCache({ draw: false });
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const autoDrawEnabled = Konva.autoDrawEnabled;
        Konva.autoDrawEnabled = false;
        try {
          stage.position({ x: -lastLeft, y: -lastTop });
        } finally {
          Konva.autoDrawEnabled = autoDrawEnabled;
        }
        stage.draw();
      });
    };
    stage.position({ x: -lastLeft, y: -lastTop });
    viewport.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      viewport.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [scrollContainerRef, stageWidth, stageHeight, scale]);

  function beginGesture(g) {
    gestureRef.current = { ...g, cacheStarted: false };
    setGestureActive(true);
  }

  function ensureGestureCache() {
    const g = gestureRef.current;
    if (g && !g.cacheStarted) {
      g.cacheStarted = true;
      if (staticCacheRef.current?.prewarmed && staticCacheRef.current.activeNodeId === g.id) {
        promotePrewarmedCache(g.id);
      } else {
        startStaticCache(g.id);
      }
    }
  }

  function promotePrewarmedCache(activeNodeId) {
    const cache = staticCacheRef.current;
    if (!cache?.prewarmed || cache.activeNodeId !== activeNodeId) return false;
    cache.prewarmed = false;
    cache.pointerCleanup?.();
    cache.pointerCleanup = null;
    return true;
  }

  function prewarmStaticCache(nodeId, event) {
    const pointer = event?.evt;
    if (
      !pointer
      || pointer.button !== 0
      || pointer.isPrimary === false
      || gestureRef.current
    ) return;
    const node = sceneRef.current?.nodes.find(candidate => candidate.id === nodeId);
    if (!node || !isMovable(node)) return;
    if (staticCacheRef.current?.activeNodeId === nodeId) {
      armPrewarmPointerLifecycle(nodeId, pointer.pointerId);
      return;
    }
    startStaticCache(nodeId, { prewarmPointerId: pointer.pointerId });
  }

  function endGesture({ draw = true, clearCache = true } = {}) {
    const g = gestureRef.current;
    gestureRef.current = null;
    setGestureActive(false);
    if (clearCache) clearStaticCache({ draw });
    return g;
  }

  function invalidateGesture() {
    endGesture();
  }
  if (invalidateGestureRef) {
    invalidateGestureRef.current = invalidateGesture;
  }
  if (cancelGestureRef) {
    cancelGestureRef.current = () => cancelGesture({ restoreStart: false });
  }

  function restoreNodeBox(node, { centerX, centerY, width, height, rotation }) {
    if (width !== undefined && height !== undefined) {
      node.size({ width, height });
      node.offset({ x: width / 2, y: height / 2 });
    }
    node.position({ x: centerX, y: centerY });
    if (rotation !== undefined) {
      node.rotation(rotation);
    }
    node.scale({ x: 1, y: 1 });
  }

  /** Reset a node to a canonical box (when given) and repaint it together with the Transformer. */
  function resetNode(node, box, { draw = true } = {}) {
    if (box) {
      restoreNodeBox(node, box);
    } else {
      node.scale({ x: 1, y: 1 });
    }
    const tr = transformerRef.current;
    tr?.forceUpdate?.();
    if (draw) {
      node.getLayer()?.batchDraw();
      tr?.getLayer()?.batchDraw();
    }
  }

  function cancelGesture({ restoreStart = true, draw = true, clearCache = true } = {}) {
    const g = endGesture({ draw, clearCache });
    if (!g) return;
    const tr = transformerRef.current;
    if (tr?.isTransforming?.()) {
      tr.stopTransform();
    }
    const node = g.konvaNode;
    if (!node || !node.getStage()) return;
    if (node.isDragging()) {
      node.stopDrag();
    }
    if (restoreStart) {
      resetNode(node, g.startBox ?? { centerX: g.startCenterX, centerY: g.startCenterY }, { draw });
    } else {
      const latest = sceneRef.current?.nodes.find(n => n.id === g.id);
      resetNode(node, latest ? frameBox(latest.frame) : null, { draw });
    }
    if (g.stale) {
      try {
        onError?.(new Error(g.kind === 'transform' ? 'Transform could not be applied.' : 'Move could not be applied.'));
      } catch {
        return;
      }
    }
  }

  useEffect(() => {
    cancelGesture({ restoreStart: false });
    return () => cancelGesture({ restoreStart: false });
  }, [ownerKey, policyKey, revision, scene.slideId, readOnly]);

  useEffect(() => {
    cancelGesture({ restoreStart: true, clearCache: false });
    return () => cancelGesture({ restoreStart: true, clearCache: false });
  }, [layout.zoom, stageWidth, stageHeight]);

  useEffect(() => {
    cancelGesture({ restoreStart: true });
  }, [cancelToken]);

  useEffect(() => {
    if (gestureRef.current && selectionId !== gestureRef.current.id) {
      cancelGesture({ restoreStart: true });
    } else if (
      staticCacheRef.current?.prewarmed
      && selectionId !== staticCacheRef.current.activeNodeId
    ) {
      clearStaticCache();
    }
  }, [selectionId]);

  useEffect(() => {
    const onBlur = () => cancelGesture();
    const onKeyDown = event => {
      if (event.key === 'Escape') {
        cancelGesture();
        return;
      }
      if (event.key === 'Shift') {
        applyShiftSnaps(true);
      }
    };
    const onKeyUp = event => {
      if (event.key === 'Shift') {
        applyShiftSnaps(false);
      }
    };
    window.addEventListener('blur', onBlur);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  useEffect(() => {
    const content = stageRef.current?.content;
    if (!content) return undefined;
    const onCancel = () => cancelGesture();
    content.addEventListener('pointercancel', onCancel);
    content.addEventListener('lostpointercapture', onCancel);
    return () => {
      content.removeEventListener('pointercancel', onCancel);
      content.removeEventListener('lostpointercapture', onCancel);
    };
  }, []);

  function isMovable(node) {
    if (readOnly || typeof canMove !== 'function') return false;
    try {
      return Boolean(canMove(node));
    } catch (err) {
      onError?.(err);
      return false;
    }
  }

  function handleStagePointerDown(event) {
    const pointer = event?.evt;
    if (!pointer || pointer.button !== 0 || pointer.isPrimary === false) return;
    const target = event.target;
    const pressedNode = sceneRef.current?.nodes.find(node => shapeRefs.current.get(node.id) === target);
    if (pressedNode) {
      // A press that moves the selection would stack the capture on the press; the selection
      // re-render is the expensive part there (through PresentationEditor it lands on a later
      // task). Capture lazily on the first move instead. The anchor branch below always passes
      // the already-selected id, so it keeps its prewarm. A live gesture keeps its snapshot: a
      // second primary pointer (a pen is primary for its own pointer type) can press another
      // node mid-drag.
      if (pressedNode.id !== selectionId) {
        if (!gestureRef.current) clearStaticCache();
        return;
      }
      prewarmStaticCache(pressedNode.id, event);
      return;
    }
    if (target?.getParent?.() !== transformerRef.current) return;
    const name = target.name?.() ?? '';
    const isResizeAnchor = /(^|\s)(top|middle|bottom)-(left|center|right)(\s|$)/.test(name);
    const isRotateAnchor = /(^|\s)rotater(\s|$)/.test(name);
    if (!isResizeAnchor && !isRotateAnchor) return;
    const selected = sceneRef.current?.nodes.find(node => node.id === selectionId);
    if (selected && (isResizeAnchor ? isMovable(selected) : isRotatable(selected))) {
      prewarmStaticCache(selected.id, event);
    }
  }

  function isRotatable(node) {
    if (!isMovable(node)) return false;
    if (typeof canRotate !== 'function') return true;
    try {
      return Boolean(canRotate(node));
    } catch (err) {
      onError?.(err);
      return false;
    }
  }

  // Latest-props ref: every handler inside the memoized scene layer reads live values from here
  // instead of closing over them, so a selection change never needs to re-render that layer.
  // Refreshed after commit instead of during render: React can run this body and then discard the
  // render (a transition that suspends), and a handler must never act on props that never committed.
  // The first render seeds the ref because react-konva's own layout effects paint the scene before
  // this component's effects run — and that seed is only ever replaced by committed values.
  const latestProps = {
    selectionId,
    getEnv,
    isMovable,
    onSelect,
    onRequestTextEdit,
    onMove,
    onError,
    beginGesture,
    endGesture,
    ensureGestureCache,
  };
  if (latest.current === null) latest.current = latestProps;
  useLayoutEffect(() => {
    latest.current = latestProps;
  });

  const selectedNode = scene.nodes.find(n => n.id === selectionId) ?? null;
  const selectedMovable = selectedNode ? isMovable(selectedNode) : false;
  const selectedRotatable = selectedNode ? isRotatable(selectedNode) : false;

  useLayoutEffect(() => {
    const tr = transformerRef.current;
    if (!tr) return undefined;
    if (gestureRef.current?.kind === 'transform') {
      cancelGesture({ restoreStart: true });
    } else if (tr.isTransforming()) {
      tr.stopTransform();
    }
    const target = selectedMovable && selectedNode && selectedNode.id !== editingObjectId
      ? shapeRefs.current.get(selectedNode.id)
      : null;
    tr.nodes(target ? [target] : []);
    tr.getLayer()?.batchDraw();
    return () => {
      if (gestureRef.current?.kind === 'transform') {
        cancelGesture({ restoreStart: true });
      } else if (tr.isTransforming()) {
        tr.stopTransform();
      }
      tr.nodes([]);
    };
  }, [editingObjectId, selectedMovable, selectedNode?.id, scene]);

  return (
    <GestureUnmountGuard onUnmount={invalidateGesture}>
      <Stage
        ref={stageRef}
        width={stageWidth}
        height={stageHeight}
        scaleX={scale}
        scaleY={scale}
        onPointerDown={handleStagePointerDown}
      >
        <Layer>
          <SceneContent
            scene={scene}
            movableSignature={movableSignature}
            revision={revision}
            ownerKey={ownerKey}
            policyKey={policyKey}
            latest={latest}
            shapeRefs={shapeRefs}
            bgRectRef={bgRectRef}
            gestureRef={gestureRef}
            transformerRef={transformerRef}
            editingObjectId={editingObjectId}
          />
        </Layer>
        <Layer listening={selectedMovable}>
          {selectedNode && !selectedMovable && (
            <Rect
              name="selection-outline"
              x={selectedNode.frame.x + selectedNode.frame.width / 2}
              y={selectedNode.frame.y + selectedNode.frame.height / 2}
              offsetX={selectedNode.frame.width / 2}
              offsetY={selectedNode.frame.height / 2}
              width={selectedNode.frame.width}
              height={selectedNode.frame.height}
              rotation={selectedNode.frame.rotation}
              stroke={SELECTION_BLUE}
              strokeWidth={SELECTION_BORDER_PX / Math.max(0.25, scale)}
              listening={false}
            />
          )}
          <Transformer
            ref={transformerRef}
            flipEnabled={false}
            keepRatio={false}
            rotateEnabled={selectedRotatable}
            ignoreStroke
            borderStroke={SELECTION_BLUE}
            borderStrokeWidth={SELECTION_BORDER_PX}
            anchorStroke={SELECTION_BLUE}
            anchorFill="#ffffff"
            anchorSize={8}
            boundBoxFunc={(oldBox, newBox) => clampTransformBox(oldBox, newBox, MIN_OBJECT_SIZE_PX * scale)}
            onTransformStart={e => {
              const target = e.target;
              const node = selectedNode;
              if (
                !node
                || !selectedMovable
                || gestureRef.current !== null
                || target?.isDragging?.()
                || (e.evt?.buttons !== undefined && (e.evt.buttons & 1) === 0)
                || e.evt?.altKey
              ) {
                transformerRef.current?.stopTransform();
                if (node && !target?.isDragging?.()) restoreNodeBox(target, frameBox(node.frame));
                return;
              }
              applyShiftSnaps(Boolean(e.evt?.shiftKey));
              beginGesture({
                kind: 'transform',
                id: node.id,
                slideId: scene.slideId,
                ownerKey,
                policyKey,
                revision,
                geometry: { ...node.geometry },
                startBox: frameBox(node.frame),
                konvaNode: target,
              });
            }}
            onTransform={e => {
              if (e.evt?.altKey) {
                cancelGesture({ restoreStart: true });
                return;
              }
              if (e.evt) {
                applyShiftSnaps(Boolean(e.evt.shiftKey));
              }
              ensureGestureCache();
            }}
            onTransformEnd={e => {
              if (gestureRef.current?.kind !== 'transform') {
                return;
              }
              const g = latest.current.endGesture();
              const target = e.target;
              if (!target?.getStage?.()) {
                return;
              }
              const failTransform = (message = 'Transform could not be applied.') => {
                resetNode(target, g.startBox);
                try {
                  onError?.(new Error(message));
                } catch {
                  return;
                }
              };
              const current = sceneRef.current?.nodes.find(n => n.id === g.id);
              if (
                g.stale
                || !current
                || g.id !== selectionId
                || g.ownerKey !== ownerKey
                || g.policyKey !== policyKey
                || g.slideId !== scene.slideId
                || g.revision !== revision
                || !isMovable(current)
              ) {
                failTransform();
                return;
              }
              const normalized = normalizeTransformGeometry({
                centerX: target.x(),
                centerY: target.y(),
                widthPx: target.width(),
                heightPx: target.height(),
                scaleX: target.scaleX(),
                scaleY: target.scaleY(),
                rotation: target.rotation(),
                startGeometry: g.geometry,
              });
              if (!normalized) {
                failTransform('Invalid geometry coordinates.');
                return;
              }
              if (geometriesEqual(normalized, g.geometry)) {
                resetNode(target, g.startBox);
                return;
              }
              resetNode(target, {
                centerX: (normalized.x + normalized.width / 2) / EMU_PER_PX,
                centerY: (normalized.y + normalized.height / 2) / EMU_PER_PX,
                width: normalized.width / EMU_PER_PX,
                height: normalized.height / EMU_PER_PX,
                rotation: normalized.rotation ?? 0,
              });
              let committed = false;
              try {
                const result = onMove?.({
                  slideId: g.slideId,
                  objectId: g.id,
                  geometry: normalized,
                  expectedRevision: g.revision,
                });
                committed = isCommitted(result);
              } catch {
                committed = false;
              }
              if (!committed) {
                failTransform();
              }
            }}
          />
        </Layer>
      </Stage>
    </GestureUnmountGuard>
  );
}
