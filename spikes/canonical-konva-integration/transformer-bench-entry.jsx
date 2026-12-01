import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import Konva from 'konva/lib/Core.js';
import { createDocument, documentPlugin, presentationPlugin, validateDocument } from '@stagecraft/core/document';
import { createEditor } from '@stagecraft/core/editor';
import { buildCanonicalScene } from '@stagecraft/renderer/canonical';
import { nativeImageAppearanceProof } from '@stagecraft/core/lib/nativeAppearance.js';
import { createCanonicalImageCache, decodeImageBitmap } from '@stagecraft/renderer/canvas/imageCache.js';
import { BenchKonvaSurface, createKonvaShellBenchMount } from './konva-shell-bench.jsx';
import { stageViewportLayout } from '../../packages/react/src/konva/stageViewportLayout.js';
import { EditorProvider } from '../../packages/react/src/EditorProvider.jsx';
import { PresentationEditor } from '../../packages/react/src/PresentationEditor.jsx';

const PT = 12700;
const ZOOM_1600 = (1600 / 960) * 100;
const VIEWPORT = { width: 1600, height: 900 };

function createViewportMount(zoom, scene) {
  return createKonvaShellBenchMount({ width: VIEWPORT.width, height: VIEWPORT.height, scene, zoom, showRulers: false });
}

async function revealPoint(viewport, getPoint) {
  let point = getPoint();
  const left = Math.max(0, Math.min(viewport.scrollWidth - viewport.clientWidth, viewport.scrollLeft + point.x - viewport.clientWidth / 2));
  const top = Math.max(0, Math.min(viewport.scrollHeight - viewport.clientHeight, viewport.scrollTop + point.y - viewport.clientHeight / 2));
  if (Math.abs(left - viewport.scrollLeft) > 1 || Math.abs(top - viewport.scrollTop) > 1) {
    viewport.scrollLeft = left;
    viewport.scrollTop = top;
    viewport.dispatchEvent(new Event('scroll', { bubbles: true }));
    await nextFrame();
    await nextFrame();
    point = getPoint();
  }
  return point;
}

const stats = values => {
  const s = [...values].sort((a, b) => a - b);
  return {
    median: Number(s[Math.floor(s.length / 2)].toFixed(3)),
    p95: Number(s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)].toFixed(3)),
    max: Number(s[s.length - 1].toFixed(3)),
  };
};

const timed = fn => {
  const start = performance.now();
  const out = fn();
  return { ms: performance.now() - start, out };
};

const nextFrame = () => new Promise(resolve => requestAnimationFrame(ts => resolve(ts)));

function make192Objects() {
  const objects = [];
  for (let i = 0; i < 192; i++) {
    const col = i % 16;
    const row = Math.floor(i / 16);
    if (i % 4 === 0) {
      objects.push({
        id: `o${i}`,
        type: 'shape',
        shape: i % 8 === 0 ? 'rect' : 'ellipse',
        fill: '#2563eb',
        geometry: {
          x: (20 + col * 96) * PT,
          y: (20 + row * 54) * PT,
          width: 82 * PT,
          height: 40 * PT,
          rotation: 0,
        },
        extensions: { stagecraftAuthored: true },
      });
    } else {
      objects.push({
        id: `o${i}`,
        type: 'text',
        geometry: {
          x: (20 + col * 96) * PT,
          y: (20 + row * 54) * PT,
          width: 88 * PT,
          height: 44 * PT,
          rotation: 0,
        },
        bodyLayout: { anchor: 'top', wrap: 'square' },
        extensions: { stagecraftAuthored: true },
        text: {
          paragraphs: [{
            id: `p${i}`,
            style: { alignment: 'left' },
            runs: [{
              id: `r${i}`,
              text: `Cell ${i}`,
              editable: true,
              style: { typeface: 'Arial', sz: '1200', color: '#0f172a' },
              extensions: { stagecraftAuthored: true },
            }],
          }],
        },
      });
    }
  }
  return objects;
}

async function makeImageWorkload() {
  const objects = [];
  const assets = [];
  const bytesById = new Map();
  for (let i = 0; i < 64; i++) {
    const assetId = `asset:bench-image-${i}`;
    const width = i < 6 ? 1024 : 256;
    const height = i < 6 ? 768 : 128;
    const bitmap = document.createElement('canvas');
    bitmap.width = width;
    bitmap.height = height;
    const ctx = bitmap.getContext('2d');
    const pixels = ctx.createImageData(width, height);
    let seed = (0x9e3779b9 ^ (i + 1) * 0x85ebca6b) >>> 0;
    for (let p = 0; p < pixels.data.length; p += 4) {
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      pixels.data[p] = seed & 255;
      pixels.data[p + 1] = (seed >>> 8) & 255;
      pixels.data[p + 2] = (seed >>> 16) & 255;
      pixels.data[p + 3] = i % 2 === 0 && (p / 4) % 5 === 0 ? 0 : 255;
    }
    ctx.putImageData(pixels, 0, 0);
    const blob = await new Promise(resolve => bitmap.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error(`Unable to encode benchmark image ${i}`);
    bytesById.set(assetId, { bytes: new Uint8Array(await blob.arrayBuffer()), contentType: 'image/png', width, height });
    assets.push({ id: assetId, extensions: { stagecraftAuthored: true, contentType: 'image/png' } });
    const col = i % 16;
    const row = 12 + Math.floor(i / 16);
    const object = {
      id: `img${i}`,
      type: 'image',
      source: { format: 'pptx', part: 'ppt/slides/slide1.xml', path: [i] },
      geometry: {
        x: (20 + col * 96) * PT,
        y: (20 + row * 54) * PT,
        width: 82 * PT,
        height: 40 * PT,
        rotation: i % 8 === 0 ? 15 : 0,
      },
      image: { assetId },
      extensions: {
        pptxImage: {
          format: 'png', fill: 'stretch', effects: 'none', flipH: i % 3 === 0, flipV: i % 5 === 0,
          crop: { left: i % 4 === 0 ? 5000 : 0, top: i % 6 === 0 ? 3000 : 0, right: i % 7 === 0 ? 4000 : 0, bottom: 0 },
          orientation: 1,
        },
      },
    };
    object.extensions.stagecraftNativeAppearance = nativeImageAppearanceProof(object);
    objects.push(object);
  }
  return { objects, assets, bytesById };
}

window.__runKonvaTransformerBench = async () => {
  const shapeTextObjects = make192Objects();
  const imageWorkload = await makeImageWorkload();
  const objects = [...shapeTextObjects, ...imageWorkload.objects];
  const doc = createDocument({
    id: 'bench-k4-256',
    size: { width: 1600 * PT, height: 900 * PT },
    layouts: [{ id: 'l1', masterId: 'm1' }],
    masters: [{ id: 'm1', themeId: 'theme-1' }],
    themes: [{
      id: 'theme-1',
      extensions: {
        pptxFontScheme: {
          minor: { latin: 'Arial', eastAsian: 'Arial', complexScript: 'Arial' },
          major: { latin: 'Arial', eastAsian: 'Arial', complexScript: 'Arial' },
        },
      },
    }],
    assets: imageWorkload.assets,
    slides: [{
      id: 's1',
      layoutId: 'l1',
      extensions: { stagecraftAuthored: true },
      background: { type: 'solid', color: '#ffffff' },
      objects,
    }],
  });

  const built = buildCanonicalScene(doc, 's1');
  if (built.status !== 'ready' || built.scene.nodes.length !== 256) {
    throw new Error(`Expected 256 admitted image/shape/text nodes, got ${built.status} ${built.scene?.nodes?.length}`);
  }
  const imageDescriptors = built.scene.nodes.filter(node => node.type === 'image').map(node => node.paint.image);
  if (imageDescriptors.length !== 64) throw new Error(`Expected 64 images, got ${imageDescriptors.length}`);
  const sourceByteCount = [...imageWorkload.bytesById.values()].reduce((sum, image) => sum + image.bytes.byteLength, 0);
  if (sourceByteCount > 32 * 1024 * 1024) throw new Error(`Image source bytes exceed the 32 MiB session cap: ${sourceByteCount}`);
  const sceneBuildSamples = [];
  for (let sample = 0; sample < 20; sample++) {
    const started = performance.now();
    const repeated = buildCanonicalScene(doc, 's1');
    sceneBuildSamples.push(performance.now() - started);
    if (repeated.status !== 'ready' || repeated.scene.nodes.length !== 256) throw new Error(`Scene build ${sample} refused`);
  }

  const coldPreparation = [];
  const coldResolveMs = [];
  const coldDecodeMs = [];
  let imageHandles = null;
  let imageCache = null;
  for (let sample = 0; sample < 20; sample++) {
    const resolveMs = [];
    const decodeMs = [];
    const cache = createCanonicalImageCache({
      decode: async (...args) => {
        const started = performance.now();
        const result = await decodeImageBitmap(...args);
        decodeMs.push(performance.now() - started);
        return result;
      },
    });
    const started = performance.now();
    const prepared = await cache.ensure(imageDescriptors, async assetId => {
      const resolveStart = performance.now();
      const data = imageWorkload.bytesById.get(assetId);
      resolveMs.push(performance.now() - resolveStart);
      return data;
    }, { sessionKey: `cold-${sample}` });
    const wallMs = performance.now() - started;
    if (prepared.status !== 'ready' || prepared.handles.size !== 64) throw new Error(`Cold image prepare ${sample} refused`);
    coldPreparation.push(wallMs);
    coldResolveMs.push(resolveMs.reduce((sum, value) => sum + value, 0));
    coldDecodeMs.push(decodeMs.reduce((sum, value) => sum + value, 0));
    cache.dispose();
  }

  const warmDecodeMs = [];
  imageCache = createCanonicalImageCache({
    decode: async (...args) => {
      const started = performance.now();
      const result = await decodeImageBitmap(...args);
      warmDecodeMs.push(performance.now() - started);
      return result;
    },
  });
  let byteResolveCalls = 0;
  const resolveImage = assetId => {
    byteResolveCalls += 1;
    const stored = imageWorkload.bytesById.get(assetId);
    return stored ? { ...stored, bytes: new Uint8Array(stored.bytes) } : null;
  };
  const initialPrepareStart = performance.now();
  const preparedImages = await imageCache.ensure(imageDescriptors, resolveImage, { sessionKey: 'warm-session' });
  const firstImagePreparationMs = performance.now() - initialPrepareStart;
  if (preparedImages.status !== 'ready' || preparedImages.handles.size !== 64) throw new Error('Initial image preparation refused');
  imageHandles = preparedImages.handles;
  const decodedMemoryBytes = [...imageHandles.values()].reduce((sum, bitmap) => sum + bitmap.width * bitmap.height * 4, 0);
  const imagePreparation = {
    workload: { objectCount: objects.length, shapeTextCount: shapeTextObjects.length, imageCount: imageDescriptors.length },
    sourceByteCount,
    sourceByteLimitBytes: 32 * 1024 * 1024,
    sceneBuildSamples: 20,
    sceneBuildMs: stats(sceneBuildSamples),
    coldSamples: 20,
    coldPrepareWallMs: stats(coldPreparation),
    coldResolverWorkMs: stats(coldResolveMs),
    coldDecodeWorkMs: stats(coldDecodeMs),
    firstPrepareWallMs: Number(firstImagePreparationMs.toFixed(3)),
    firstDecodeWorkMs: Number(warmDecodeMs.reduce((sum, value) => sum + value, 0).toFixed(3)),
    firstResolvedAssetCount: byteResolveCalls,
    warmupEnsures: 10,
    warmEnsureMs: null,
    decodedMemoryBytes,
    decodedMemoryMiB: Number((decodedMemoryBytes / (1024 * 1024)).toFixed(2)),
    cacheLimitBytes: 256 * 1024 * 1024,
  };
  const warmEnsureSamples = [];
  for (let i = 0; i < 10; i++) {
    const started = performance.now();
    const warm = await imageCache.ensure(imageDescriptors, resolveImage, { sessionKey: 'warm-session' });
    warmEnsureSamples.push(performance.now() - started);
    if (warm.status !== 'ready' || warm.handles.size !== 64) throw new Error(`Warm image ensure ${i} refused`);
    imageHandles = warm.handles;
  }
  imagePreparation.warmEnsureMs = stats(warmEnsureSamples);
  imagePreparation.warmResolverCalls = byteResolveCalls - 64;

  const measureCase = async (label, selectionIdx, zoom = ZOOM_1600, { disableCache = false } = {}) => {
    const mount = createViewportMount(zoom, built.scene);
    const root = createRoot(mount.host);
    let commitCalls = 0;

    try {
      flushSync(() => {
        root.render(
          <BenchKonvaSurface
            scene={built.scene}
            imageHandles={imageHandles}
            imageEpoch={1}
            showRulers={false}
            revision={0}
            ownerKey={{}}
            policyKey={{}}
            selectionId={objects[selectionIdx].id}
            zoom={zoom}
            readOnly={false}
            canMove={() => true}
            canRotate={() => true}
            onSelect={() => {}}
            onMove={() => { commitCalls += 1; return true; }}
          />,
        );
      });

      const stage = mount.stage;
      const tr = stage.findOne('Transformer');
      if (!tr || tr.nodes().length !== 1) throw new Error('Transformer not attached');
      if (stage.width() !== mount.layout.stageWidth || stage.height() !== mount.layout.stageHeight) {
        throw new Error(`Expected viewport stage ${mount.layout.stageWidth}x${mount.layout.stageHeight}, got ${stage.width()}x${stage.height()}`);
      }
      if (disableCache) {
        stage.getLayers()[0].toCanvas = () => { throw new Error('bench-uncached'); };
      }

      const canvas = stage.getContent().querySelector('canvas');
      const layer0Ctx = canvas.getContext('2d');
      const rect = canvas.getBoundingClientRect();
      const firstPaintMs = timed(() => {
        stage.draw();
        layer0Ctx.getImageData(0, 0, 1, 1);
      }).ms;
      for (let i = 0; i < 10; i++) {
        stage.draw();
        await nextFrame();
      }
      const warmRepaintMs = [];
      if (label === 'edge-o0') {
        for (let i = 0; i < 80; i++) {
          const started = performance.now();
          stage.draw();
          layer0Ctx.getImageData(0, 0, 1, 1);
          warmRepaintMs.push(performance.now() - started);
          await nextFrame();
        }
      }

      // 0. Measure anchor pointerdown capture and the first move frame separately.
      const br = tr.findOne('.bottom-right');
      await revealPoint(mount.viewport, () => br.getAbsolutePosition());
      let brPos = br.getAbsolutePosition();
      const pointerDownFrameMs = [];
      const firstMoveFrameMs = [];
      for (let i = 0; i < 20; i++) {
        const pointerId = i + 100;
        brPos = br.getAbsolutePosition();
        pointerDownFrameMs.push(timed(() => {
          canvas.dispatchEvent(new PointerEvent('pointerdown', {
            bubbles: true, cancelable: true, pointerId, pointerType: 'mouse', isPrimary: true,
            clientX: rect.left + brPos.x, clientY: rect.top + brPos.y, button: 0, buttons: 1,
          }));
          stage.draw();
          layer0Ctx.getImageData(0, 0, 1, 1);
        }).ms);
        firstMoveFrameMs.push(timed(() => {
          canvas.dispatchEvent(new MouseEvent('mousedown', {
            bubbles: true, cancelable: true, clientX: rect.left + brPos.x, clientY: rect.top + brPos.y, button: 0, buttons: 1,
          }));
          window.dispatchEvent(new MouseEvent('mousemove', {
            bubbles: true, cancelable: true, clientX: rect.left + brPos.x + 2, clientY: rect.top + brPos.y + 2, buttons: 1,
          }));
          stage.draw();
          layer0Ctx.getImageData(0, 0, 1, 1);
        }).ms);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
        window.dispatchEvent(new PointerEvent('pointerup', {
          bubbles: true, cancelable: true, pointerId, pointerType: 'mouse', isPrimary: true,
          clientX: rect.left + brPos.x + 2, clientY: rect.top + brPos.y + 2, button: 0, buttons: 0,
        }));
        await nextFrame();
      }

      // 1. Transformer-attached node drag (80 frames)
      const targetNode = stage.findOne(`.${objects[selectionIdx].id}`);
      await revealPoint(mount.viewport, () => targetNode.getAbsolutePosition());
      const nodePos = targetNode.getAbsolutePosition();
      const dragHandlerMs = [];
      const dragPaintMs = [];
      const dragFlushedMs = [];
      const dragHitTestMs = [];
      const dragRafIntervalMs = [];

      canvas.dispatchEvent(new MouseEvent('mousedown', {
        bubbles: true, cancelable: true, clientX: rect.left + nodePos.x, clientY: rect.top + nodePos.y, button: 0, buttons: 1,
      }));
      window.dispatchEvent(new MouseEvent('mousemove', {
        bubbles: true, cancelable: true, clientX: rect.left + nodePos.x + 1, clientY: rect.top + nodePos.y, buttons: 1,
      }));
      for (let i = 1; i <= 80; i++) {
        const t0 = performance.now();
        dragHandlerMs.push(timed(() => {
          window.dispatchEvent(new MouseEvent('mousemove', {
            bubbles: true, cancelable: true, clientX: rect.left + nodePos.x + 1 + i * 0.5, clientY: rect.top + nodePos.y + i * 0.25, buttons: 1,
          }));
        }).ms);
        const tDraw0 = performance.now();
        stage.draw();
        const tDraw1 = performance.now();
        layer0Ctx.getImageData(0, 0, 1, 1);
        const tFlush = performance.now();
        dragPaintMs.push(Number((tDraw1 - tDraw0).toFixed(1)));
        dragFlushedMs.push(Number((tFlush - tDraw0).toFixed(1)));
        dragHitTestMs.push(timed(() => stage.getIntersection({ x: nodePos.x + 1 + i * 0.5, y: nodePos.y + i * 0.25 })).ms);
        await nextFrame();
        dragRafIntervalMs.push(performance.now() - t0);
      }
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
      await nextFrame();

      // 2. Transformer-attached corner resize (80 frames)
      const resizeHandlerMs = [];
      const resizePaintMs = [];
      const resizeFlushedMs = [];
      const resizeHitTestMs = [];
      const resizeRafIntervalMs = [];

      canvas.dispatchEvent(new MouseEvent('mousedown', {
        bubbles: true, cancelable: true, clientX: rect.left + brPos.x, clientY: rect.top + brPos.y, button: 0, buttons: 1,
      }));
      for (let i = 1; i <= 80; i++) {
        const t0 = performance.now();
        resizeHandlerMs.push(timed(() => {
          window.dispatchEvent(new MouseEvent('mousemove', {
            bubbles: true, cancelable: true, clientX: rect.left + brPos.x + i * 0.5, clientY: rect.top + brPos.y + i * 0.25, buttons: 1,
          }));
        }).ms);
        const tDraw0 = performance.now();
        stage.draw();
        const tDraw1 = performance.now();
        layer0Ctx.getImageData(0, 0, 1, 1);
        const tFlush = performance.now();
        resizePaintMs.push(Number((tDraw1 - tDraw0).toFixed(1)));
        resizeFlushedMs.push(Number((tFlush - tDraw0).toFixed(1)));
        resizeHitTestMs.push(timed(() => stage.getIntersection({ x: brPos.x + i * 0.5, y: brPos.y + i * 0.25 })).ms);
        await nextFrame();
        resizeRafIntervalMs.push(performance.now() - t0);
      }
      const wasTransforming = tr.isTransforming();
      // Read before the Escape below, which cancels the gesture and clears the cache.
      const memory = memoryFor(stage);

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
      if (commitCalls !== 0) throw new Error(`Expected 0 commits on Escape cancel, got ${commitCalls}`);

      return {
        label,
        selectionIndex: selectionIdx,
        count: 256,
        zoom,
        dpr: window.devicePixelRatio,
        viewportCss: [mount.viewport.clientWidth, mount.viewport.clientHeight],
        stageCss: [stage.width(), stage.height()],
        samples: { warmup: 10, warmRepaint: warmRepaintMs.length, pointerDown: 20, firstMove: 20, drag: 80, resize: 80 },
        firstPaintMs: Number(firstPaintMs.toFixed(3)),
        ...(warmRepaintMs.length ? { warmRepaintMs: stats(warmRepaintMs) } : {}),
        imagePreparation,
        transformerAttachedNodes: tr.nodes().length,
        wasTransforming,
        pointerDownFrameMs: stats(pointerDownFrameMs),
        firstMoveFrameMs: stats(firstMoveFrameMs),
        memory,
        drag: {
          handlerMs: stats(dragHandlerMs),
          paintMs: stats(dragPaintMs),
          flushedFrameMs: stats(dragFlushedMs),
          hitTestMs: stats(dragHitTestMs),
          rafIntervalMs: stats(dragRafIntervalMs),
        },
        resize: {
          handlerMs: stats(resizeHandlerMs),
          paintMs: stats(resizePaintMs),
          flushedFrameMs: stats(resizeFlushedMs),
          hitTestMs: stats(resizeHitTestMs),
          rafIntervalMs: stats(resizeRafIntervalMs),
        },
      };
    } finally {
      flushSync(() => root.unmount());
      mount.remove();
    }
  };

  const memoryFor = stage => {
    const layers = stage.getLayers();
    const bufferHitBytes = stage.bufferHitCanvas ? 4 * stage.bufferHitCanvas.width * stage.bufferHitCanvas.height : 0;
    const layerBackingBytes = layers.reduce((acc, l) => {
      const sc = l.getCanvas();
      const hc = l.getHitCanvas();
      return acc + 4 * sc.width * sc.height + 4 * hc.width * hc.height;
    }, 0) + bufferHitBytes;
    const cacheImgs = stage.find('.__konva-static-cache');
    const gestureCacheBytes = cacheImgs.reduce((acc, n) => {
      const img = n.image();
      return acc + (img ? 4 * img.width * img.height : 0);
    }, 0);
    const totalBackingWithCacheBytes = layerBackingBytes + gestureCacheBytes;
    return {
      layerCount: layers.length,
      cacheImageCount: cacheImgs.length,
      layerBackingBytes,
      gestureCacheBytes,
      totalBackingWithCacheBytes,
      totalBackingWithCacheMB: Number((totalBackingWithCacheBytes / (1024 * 1024)).toFixed(2)),
    };
  };

  // The stage that owns the canvas we dispatch on, proven to live inside this case's host, so a
  // stage left behind by an earlier case (or a second canvas in the editor) can never be timed.
  const stageForCanvas = (host, canvas) => {
    const content = canvas.closest('.konvajs-content');
    if (!content || !host.contains(content)) return null;
    const matches = Konva.stages.filter(s => s.content === content);
    return matches.length === 1 ? matches[0] : null;
  };

  // A press on an unselected object selects it without capturing: the capture is deferred to
  // the first move. Each sample times the press and that move separately, asserts the snapshot
  // count at both steps, and checks the selection plus Transformer before moving.
  //
  // The bench grid overlaps (each object is a transparent hit rect on its frame), so a press
  // point is only used when Konva hit-tests it to the intended node; the chosen object ids are
  // recorded in the result.
  const measureUnselectedPressCase = async (label, initialIdx, targetIdx, zoom = ZOOM_1600, { disableCache = false, surface = 'stage' } = {}) => {
    const host = document.createElement('div');
    host.className = 'stagecraft-bench-host';
    Object.assign(host.style, {
      position: 'fixed', top: '0', left: '0', width: `${VIEWPORT.width}px`, height: `${VIEWPORT.height}px`,
      margin: '0', padding: '0', overflow: 'hidden',
    });
    document.body.appendChild(host);
    const root = createRoot(host);

    // The paint spy must come off even when a sample throws, or a later case in the same page
    // measures through a patch that was never restored.
    let restoreDrawScene = null;
    try {
      let currentSelectionId = null;
      // Stable identities, as PresentationEditor memoizes them: a fresh ownerKey or
      // policyKey on the selection re-render would cancel the gesture and rebuild the
      // paint environment inside the timed press.
      const ownerKey = {};
      const policyKey = {};
      const allow = () => true;
      const renderStage = selId => {
        flushSync(() => {
          root.render(
            <BenchKonvaSurface
              scene={built.scene}
              imageHandles={imageHandles}
              imageEpoch={1}
              showRulers={false}
              revision={0}
              ownerKey={ownerKey}
              policyKey={policyKey}
              selectionId={selId}
              zoom={zoom}
              readOnly={false}
              canMove={allow}
              canRotate={allow}
              onSelect={id => { currentSelectionId = id; renderStage(id); }}
              onMove={allow}
            />,
          );
        });
      };
      const waitFor = async (predicate, what, timeout = 8000) => {
        const start = performance.now();
        for (;;) {
          const value = predicate();
          if (value) return value;
          if (performance.now() - start > timeout) throw new Error(`Timed out waiting for ${what}`);
          await nextFrame();
        }
      };
      if (surface === 'editor') {
        // Same case through the real editor, which owns its stage, selection state and
        // memoized ownerKey/policyKey. Its selection render lands on a later task than the press.
        const editor = createEditor({ document: doc, validateDocument, plugins: [documentPlugin, presentationPlugin] });
        const imageSource = { format: 'pptx', capabilities: { readOnly: false, edits: ['object-geometry'] }, getImage: resolveImage };
        flushSync(() => {
          root.render(<EditorProvider editor={editor}><PresentationEditor source={imageSource} surface="konva" showRulers={false} /></EditorProvider>);
        });
        // Match the stage-only case's zoom, so the two surfaces are measured at the same stage size.
        const viewTab = [...host.querySelectorAll('button[role="tab"]')].find(b => b.textContent.trim() === 'View');
        if (!viewTab) throw new Error('Bench editor: View tab not found');
        viewTab.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        const zoomInput = await waitFor(
          () => host.querySelector('input[aria-label="Zoom"]'),
          'the bench zoom control',
        );
        const setInputValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setInputValue.call(zoomInput, String(zoom));
        zoomInput.dispatchEvent(new Event('input', { bubbles: true }));
        zoomInput.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      } else {
        renderStage(null);
      }

      // One task hop without the rAF wait, for bracketing work React schedules. A single channel
      // serves the whole case so the bracket times React's work, not channel construction.
      const hopChannel = new MessageChannel();
      const hopWaiters = [];
      hopChannel.port1.onmessage = () => { hopWaiters.shift()?.(); };
      const settleHop = () => new Promise(resolve => { hopWaiters.push(resolve); hopChannel.port2.postMessage(null); });
      // The editor mounts its Konva surface asynchronously, so the canvas and its stage are awaited.
      const canvas = await waitFor(
        () => host.querySelector('.stagecraft-konva-paper canvas') ?? host.querySelector('canvas'),
        'the bench canvas',
      );
      // The stage that owns the canvas we dispatch on, proven to live inside this case's host,
      // so a stage left behind by an earlier case (or a second canvas) can never be timed.
      const stage = await waitFor(() => stageForCanvas(host, canvas), 'exactly one stage for the bench canvas');
      const viewport = canvas.closest('.stagecraft-konva-scroll-viewport');
      const expectedStageWidth = stageViewportLayout(zoom, built.scene, {
        width: viewport.clientWidth,
        height: viewport.clientHeight,
      }).stageWidth;
      if (stage.width() !== expectedStageWidth) {
        throw new Error(`Expected a ${expectedStageWidth}px stage for zoom ${zoom}, got ${stage.width()}`);
      }
      const layer0Ctx = canvas.getContext('2d');
      const rect = canvas.getBoundingClientRect();
      if (disableCache) {
        stage.getLayers()[0].toCanvas = () => { throw new Error('bench-uncached'); };
      }

      const firstPaintMs = timed(() => {
        stage.draw();
        canvas.getContext('2d').getImageData(0, 0, 1, 1);
      }).ms;
      for (let i = 0; i < 10; i++) {
        stage.draw();
        await nextFrame();
      }

      const hitPoints = new Map();
      const hitPointFor = nodeId => {
        if (hitPoints.has(nodeId)) return hitPoints.get(nodeId);
        const node = stage.findOne(`.${nodeId}`);
        let found = null;
        if (node) {
          const box = node.getClientRect({ skipStroke: true });
          const fractions = [
            [0.5, 0.5], [0.25, 0.5], [0.75, 0.5], [0.5, 0.25], [0.5, 0.75],
            [0.25, 0.25], [0.75, 0.75], [0.25, 0.75], [0.75, 0.25],
            [0.1, 0.5], [0.9, 0.5], [0.5, 0.1], [0.5, 0.9],
          ];
          for (const [fx, fy] of fractions) {
            const pos = { x: box.x + box.width * fx, y: box.y + box.height * fy };
            if (stage.getIntersection(pos) === node) { found = pos; break; }
          }
        }
        hitPoints.set(nodeId, found);
        return found;
      };

      // Prefer the requested target; fall back to the next hittable object so the case never
      // times a press that lands on a neighbour.
      const pickObject = (from, skipId) => {
        for (let k = 0; k < objects.length; k++) {
          const candidate = objects[(from + k) % objects.length];
          if (candidate.id === skipId) continue;
          if (hitPointFor(candidate.id)) return candidate.id;
        }
        throw new Error(`No hittable bench object for a ${surface} press`);
      };
      const initialId = pickObject(initialIdx);
      const targetId = pickObject(targetIdx, initialId);
      // Resolved once: the bracket loop must time React's work, not a 256-node lookup.
      const targetNode = stage.findOne(`.${targetId}`);

      const pressAt = (nodeId, pointerId) => {
        const pos = hitPointFor(nodeId);
        if (!pos) throw new Error(`Bench node ${nodeId} is not hittable`);
        canvas.dispatchEvent(new PointerEvent('pointerdown', {
          bubbles: true, cancelable: true, pointerId, pointerType: 'mouse', isPrimary: true,
          clientX: rect.left + pos.x, clientY: rect.top + pos.y, button: 0, buttons: 1,
        }));
        canvas.dispatchEvent(new MouseEvent('mousedown', {
          bubbles: true, cancelable: true,
          clientX: rect.left + pos.x, clientY: rect.top + pos.y, button: 0, buttons: 1,
        }));
        return pos;
      };
      const release = (pos, pointerId) => {
        window.dispatchEvent(new MouseEvent('mouseup', {
          bubbles: true, cancelable: true, clientX: rect.left + pos.x, clientY: rect.top + pos.y, button: 0, buttons: 0,
        }));
        window.dispatchEvent(new PointerEvent('pointerup', {
          bubbles: true, cancelable: true, pointerId, pointerType: 'mouse', isPrimary: true,
          clientX: rect.left + pos.x, clientY: rect.top + pos.y, button: 0, buttons: 0,
        }));
      };
      const transformerTargets = () => stage.findOne('Transformer')?.nodes() ?? [];
      const selectByPress = async nodeId => {
        const attached = transformerTargets();
        if (attached.length === 1 && attached[0] === stage.findOne(`.${nodeId}`)) {
          currentSelectionId = nodeId;
          return;
        }
        const pos = pressAt(nodeId, 900);
        release(pos, 900);
        currentSelectionId = nodeId;
        await nextFrame();
      };

      if (surface === 'stage') {
        renderStage(initialId);
        await nextFrame();
      } else {
        await selectByPress(initialId);
      }

      const pointerDownFrameMs = [];
      const firstMoveFrameMs = [];
      const selectionLatencyMs = [];
      const selectionRenderTaskMs = [];
      const attributedPaintMs = [];
      const selectionAttachMs = [];
      // KonvaStage schedules the overlay repaint (Transformer batchDraw) for the next frame, so the
      // Transformer attaching does not mean the selection's overlay draw has landed. Samples that
      // needed an extra wait, and samples where the bounded wait timed out, are counted here.
      let overlayWaitSamples = 0;
      let overlayWaitTimeouts = 0;
      const overlayWaitReasons = [];
      const selectionPaintMs = [];
      const forcedDrawMs = [];
      let bracketProbe = null;

      // Per-layer paint attribution: every layer.drawScene during the selection window is recorded,
      // and the bench's own forced draw+flush is tagged so it can be excluded from the paint number.
      const paintLog = [];
      let paintWindowStart = 0;
      let inForcedDraw = false;
      const originalDrawScene = Konva.Layer.prototype.drawScene;
      restoreDrawScene = () => { Konva.Layer.prototype.drawScene = originalDrawScene; };
      Konva.Layer.prototype.drawScene = function patchedDrawScene(...args) {
        const stage = this.getStage?.();
        const layerIndex = stage ? stage.getLayers().indexOf(this) : -1;
        const started = paintWindowStart && layerIndex >= 0 ? performance.now() : 0;
        try {
          return originalDrawScene.apply(this, args);
        } finally {
          if (started) {
            // A capture (gesture prewarm / static slice) draws this layer into an offscreen canvas:
            // Node.toCanvas passes that canvas as the first argument, so the target canvas says
            // which kind of draw it is — no stack sniffing.
            const capture = Boolean(args[0]) && args[0] !== this.getCanvas();
            paintLog.push({ layer: layerIndex, ms: performance.now() - started, forced: inForcedDraw, capture });
          }
        }
      };
      let memory = null;
      for (let i = 0; i < 20; i++) {
        await selectByPress(initialId);
        const pointerId = i + 200;
        let pos = null;
        const pressStart = performance.now();
        paintLog.length = 0;
        paintWindowStart = pressStart;
        pointerDownFrameMs.push(timed(() => {
          pos = pressAt(targetId, pointerId);
          // This draw is the bench's own: tag it so it is never attributed to the selection.
          inForcedDraw = true;
          stage.draw();
          layer0Ctx.getImageData(0, 0, 1, 1);
          inForcedDraw = false;
        }).ms);
        const pressEndedAt = performance.now();
        // The bare stage selects inside the press (its host re-renders through flushSync); the
        // editor routes selection through its own commands, so the re-render and the Transformer
        // attach land on later tasks, so two numbers are bracketed with MessageChannel hops:
        //   selectionRenderTaskMs — from the hop that precedes the detection to the detection,
        //     i.e. the task(s) that committed the selection (the press task is excluded), plus the
        //     draw and flush that follow. This is the per-frame budget candidate.
        //   selectionLatencyMs — press start to selection committed and re-drawn. Spans several
        //     tasks, so it is click-to-selection latency, not a frame budget.
        if (surface === 'editor') {
          // The hop is posted, React's commit runs, then our message resolves — so the bracket is
          // measured from the moment the hop was posted, not from when it resolved.
          let bracketFrom = performance.now();
          let renderTaskMs = 0;
          let detected = false;
          for (let hop = 0; hop < 240; hop++) {
            const attachedNow = transformerTargets();
            if (attachedNow.length === 1 && attachedNow[0] === targetNode) {
              renderTaskMs = performance.now() - bracketFrom;
              detected = true;
              break;
            }
            bracketFrom = performance.now();
            await settleHop();
          }
          if (!detected) {
            throw new Error(`Timed out waiting for the Transformer on ${targetId} after the editor press`);
          }
          const detectedMs = performance.now() - pressStart;
          selectionAttachMs.push(Number(detectedMs.toFixed(3)));
          // The attribution window must stay open until the overlay repaint the selection caused has
          // actually been drawn to the on-screen overlay canvas — the Transformer attaching only
          // schedules it. Wait on frames (draws run in rAF), bounded, and count both outcomes; this
          // happens before the bench's own forced draw so nothing is confused with it.
          const overlayDrawn = () => paintLog.some(entry => !entry.forced && !entry.capture && entry.layer === 1);
          if (!overlayDrawn()) {
            overlayWaitSamples += 1;
            let waited = 0;
            for (let frame = 0; frame < 8 && !overlayDrawn(); frame++) {
              await nextFrame();
              waited += 1;
            }
            if (!overlayDrawn()) {
              overlayWaitTimeouts += 1;
              overlayWaitReasons.push(`sample ${i}: no on-screen overlay draw within ${waited} frames`);
            }
          }
          const paint = paintLog.filter(entry => !entry.forced && !entry.capture);
          // Invariant: a selection sample that never repainted the overlay would silently hold an
          // attributed paint that excludes the draw the selection exists to cause.
          if (paint.filter(entry => entry.layer === 1).length < 1) {
            throw new Error(`Selection sample ${i} recorded no on-screen overlay draw`);
          }
          const sceneMs = Number(paint.filter(entry => entry.layer === 0).reduce((acc, entry) => acc + entry.ms, 0).toFixed(3));
          const overlayMs = Number(paint.filter(entry => entry.layer === 1).reduce((acc, entry) => acc + entry.ms, 0).toFixed(3));
          selectionPaintMs.push({
            sceneMs,
            overlayMs,
            sceneDraws: paint.filter(entry => entry.layer === 0).length,
            overlayDraws: paint.filter(entry => entry.layer === 1).length,
            // Called out separately so a capture (KONVA-CACHE) or the bench's own forced draw can
            // never be read as a selection repaint.
            captureDraws: paintLog.filter(entry => entry.capture && !entry.forced).length,
            forcedDraws: paintLog.filter(entry => entry.forced).length,
          });
          // The real work a selection costs, next to selectionRenderTaskMs (which adds the bench's
          // own forced draw+flush and therefore is not a pure figure).
          attributedPaintMs.push(Number((renderTaskMs + sceneMs + overlayMs).toFixed(3)));
          inForcedDraw = true;
          const drawFlushMs = timed(() => {
            stage.draw();
            layer0Ctx.getImageData(0, 0, 1, 1);
          }).ms;
          inForcedDraw = false;
          forcedDrawMs.push(Number(drawFlushMs.toFixed(3)));
          paintWindowStart = 0;
          selectionLatencyMs.push(Number((detectedMs + drawFlushMs).toFixed(3)));
          selectionRenderTaskMs.push(Number((renderTaskMs + drawFlushMs).toFixed(3)));
          if (!bracketProbe && renderTaskMs > 0.5) {
            bracketProbe = {
              sampleIndex: i,
              pressFrameMs: Number(pointerDownFrameMs[i].toFixed(3)),
              pressEndedOffsetMs: Number((pressEndedAt - pressStart).toFixed(3)),
              renderTaskMs: Number(renderTaskMs.toFixed(3)),
              drawFlushMs: Number(drawFlushMs.toFixed(3)),
            };
          }
        }
        if (stage.find('.__konva-static-cache').length !== 0) {
          throw new Error('A press that changes selection must not keep a static snapshot');
        }
        const attached = transformerTargets();
        if (attached.length !== 1 || attached[0] !== targetNode) {
          const ids = attached.map(n => n.name()).join(', ');
          throw new Error(`Expected the Transformer on ${targetId} after the ${surface} press, got [${ids}] (selection ${currentSelectionId})`);
        }
        currentSelectionId = targetId;
        firstMoveFrameMs.push(timed(() => {
          window.dispatchEvent(new MouseEvent('mousemove', {
            bubbles: true, cancelable: true, buttons: 1,
            clientX: rect.left + pos.x + 32, clientY: rect.top + pos.y,
          }));
          stage.draw();
          layer0Ctx.getImageData(0, 0, 1, 1);
        }).ms);
        const afterMove = stage.find('.__konva-static-cache').length;
        if (disableCache ? afterMove !== 0 : afterMove === 0) {
          throw new Error(`Expected ${disableCache ? 'no' : 'a'} lazy snapshot after the first move, got ${afterMove}`);
        }
        if (!memory) memory = memoryFor(stage);
        // Cancel rather than commit so the node returns to its start box and the hit points
        // stay valid across samples.
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        release(pos, pointerId);
        // Two frames so a repaint queued by the cancel (clearStaticCache batchDraws the scene layer)
        // cannot land inside the next sample's paint window.
        await nextFrame();
        await nextFrame();
      }

      return {
        label,
        surface,
        zoom,
        dpr: window.devicePixelRatio,
        viewportCss: [stage.width(), stage.height()],
        samples: { warmup: 10, pointerDown: 20, firstMove: 20 },
        firstPaintMs: Number(firstPaintMs.toFixed(3)),
        imagePreparation,
        initialObjectId: initialId,
        targetObjectId: targetId,
        pointerDownFrameMs: stats(pointerDownFrameMs),
        firstMoveFrameMs: stats(firstMoveFrameMs),
        selectionLatencyMs: selectionLatencyMs.length > 0 ? stats(selectionLatencyMs) : null,
        selectionRenderTaskMs: selectionRenderTaskMs.length > 0 ? stats(selectionRenderTaskMs) : null,
        // renderTaskMs + the scene and overlay paint the selection actually caused.
        attributedPaintMs: attributedPaintMs.length > 0 ? stats(attributedPaintMs) : null,
        // Samples whose attribution window had to wait for the selection's overlay draw, and the
        // ones where the bounded wait expired (with the reason).
        overlayWait: { samples: overlayWaitSamples, timeouts: overlayWaitTimeouts, reasons: overlayWaitReasons },
        selectionAttachMs: selectionAttachMs.length > 0 ? stats(selectionAttachMs) : null,
        selectionPaint: selectionPaintMs.length > 0 ? {
          sceneMs: stats(selectionPaintMs.map(sample => sample.sceneMs)),
          overlayMs: stats(selectionPaintMs.map(sample => sample.overlayMs)),
          sceneDraws: stats(selectionPaintMs.map(sample => sample.sceneDraws)),
          overlayDraws: stats(selectionPaintMs.map(sample => sample.overlayDraws)),
          captureDraws: stats(selectionPaintMs.map(sample => sample.captureDraws)),
          forcedDraws: stats(selectionPaintMs.map(sample => sample.forcedDraws)),
        } : null,
        forcedDrawMs: forcedDrawMs.length > 0 ? stats(forcedDrawMs) : null,
        bracketProbe,
        memory,
      };
    } finally {
      restoreDrawScene?.();
      flushSync(() => root.unmount());
      host.remove();
    }
  };

  const results = {
    dpr: window.devicePixelRatio,
    edge: await measureCase('edge-o0', 0),
    edgeUncached: await measureCase('edge-o0-uncached', 0, ZOOM_1600, { disableCache: true }),
    middle: await measureCase('middle-o128', 128),
    middleUncached: await measureCase('middle-o128-uncached', 128, ZOOM_1600, { disableCache: true }),
  };
  results.unselectedPointerDown = await measureUnselectedPressCase('unselected-o128', 0, 128);
  results.unselectedPointerDownUncached = await measureUnselectedPressCase('unselected-o128-uncached', 0, 128, ZOOM_1600, { disableCache: true });
  results.edgeZoom400 = await measureCase('edge-z400-o0', 0, 400);
  results.edgeZoom400Uncached = await measureCase('edge-z400-o0-uncached', 0, 400, { disableCache: true });
  results.middleZoom400 = await measureCase('middle-z400-o128', 128, 400);
  results.middleZoom400Uncached = await measureCase('middle-z400-o128-uncached', 128, 400, { disableCache: true });
  results.imagePreparation = imagePreparation;
  imageCache.dispose();
  results.unselectedEditorPointerDown = await measureUnselectedPressCase('unselected-editor-o128', 0, 128, ZOOM_1600, { surface: 'editor' });
  results.unselectedEditorPointerDownUncached = await measureUnselectedPressCase('unselected-editor-o128-uncached', 0, 128, ZOOM_1600, { disableCache: true, surface: 'editor' });
  return results;
};
