import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import Konva from 'konva/lib/Core.js';
import { createDocument } from '@stagecraft/core/document';
import { buildCanonicalScene } from '@stagecraft/renderer/canonical';
import KonvaStage from '../../packages/react/src/konva/KonvaStage.jsx';

const PT = 12700;
const ZOOM_1600 = (1600 / 960) * 100;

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

function make256Objects() {
  const objects = [];
  for (let i = 0; i < 256; i++) {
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

window.__runKonvaTransformerBench = async () => {
  const objects = make256Objects();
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
    slides: [{
      id: 's1',
      layoutId: 'l1',
      extensions: { stagecraftAuthored: true },
      background: { type: 'solid', color: '#ffffff' },
      objects,
    }],
  });

  const built = buildCanonicalScene(doc, 's1');

  const measureCase = async (label, selectionIdx, zoom = ZOOM_1600, { disableCache = false } = {}) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    let commitCalls = 0;

    try {
      flushSync(() => {
        root.render(
          <KonvaStage
            scene={built.scene}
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

      const stage = Konva.stages.at(-1);
      const tr = stage.findOne('Transformer');
      if (!tr || tr.nodes().length !== 1) throw new Error('Transformer not attached');
      if (disableCache) {
        stage.getLayers()[0].toCanvas = () => { throw new Error('bench-uncached'); };
      }

      for (let i = 0; i < 10; i++) {
        stage.draw();
        await nextFrame();
      }

      const canvas = stage.getContent().querySelector('canvas');
      const layer0Ctx = canvas.getContext('2d');
      const rect = canvas.getBoundingClientRect();

      // 0. Measure anchor pointerdown capture and the first move frame separately.
      const br = tr.findOne('.bottom-right');
      const brPos = br.getAbsolutePosition();
      const pointerDownFrameMs = [];
      const firstMoveFrameMs = [];
      for (let i = 0; i < 20; i++) {
        const pointerId = i + 100;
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
      const layers = stage.getLayers().map((l, idx) => {
        const sc = l.getCanvas();
        const hc = l.getHitCanvas();
        return {
          index: idx,
          sceneBytes: 4 * sc.width * sc.height,
          hitBytes: 4 * hc.width * hc.height,
        };
      });
      const bufferHitBytes = stage.bufferHitCanvas ? 4 * stage.bufferHitCanvas.width * stage.bufferHitCanvas.height : 0;
      const layerBackingBytes = layers.reduce((acc, l) => acc + l.sceneBytes + l.hitBytes, 0) + bufferHitBytes;
      const cacheImgs = stage.find('.__konva-static-cache');
      const gestureCacheBytes = cacheImgs.reduce((acc, n) => {
        const img = n.image();
        return acc + (img ? 4 * img.width * img.height : 0);
      }, 0);
      const totalBackingWithCacheBytes = layerBackingBytes + gestureCacheBytes;

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
      if (commitCalls !== 0) throw new Error(`Expected 0 commits on Escape cancel, got ${commitCalls}`);

      return {
        label,
        selectionIndex: selectionIdx,
        count: 256,
        dpr: window.devicePixelRatio,
        viewportCss: [stage.width(), stage.height()],
        samples: { warmup: 10, pointerDown: 20, firstMove: 20, drag: 80, resize: 80 },
        transformerAttachedNodes: tr.nodes().length,
        wasTransforming,
        pointerDownFrameMs: stats(pointerDownFrameMs),
        firstMoveFrameMs: stats(firstMoveFrameMs),
        memory: {
          layerCount: layers.length,
          cacheImageCount: cacheImgs.length,
          layerBackingBytes,
          gestureCacheBytes,
          totalBackingWithCacheBytes,
          totalBackingWithCacheMB: Number((totalBackingWithCacheBytes / (1024 * 1024)).toFixed(2)),
        },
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
      host.remove();
    }
  };

  const measureUnselectedPointerDownCase = async (label, initialIdx, targetIdx, zoom = ZOOM_1600, { disableCache = false } = {}) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);

    try {
      let currentSelectionId = objects[initialIdx].id;
      // Stable identities, as PresentationEditor memoizes them: a fresh ownerKey or
      // policyKey on the selection re-render would cancel the gesture and rebuild the
      // paint environment inside the timed press.
      const ownerKey = {};
      const policyKey = {};
      const allow = () => true;
      const onSelect = id => { currentSelectionId = id; renderStage(id); };
      const renderStage = selId => {
        flushSync(() => {
          root.render(
            <KonvaStage
              scene={built.scene}
              revision={0}
              ownerKey={ownerKey}
              policyKey={policyKey}
              selectionId={selId}
              zoom={zoom}
              readOnly={false}
              canMove={allow}
              canRotate={allow}
              onSelect={onSelect}
              onMove={allow}
            />,
          );
        });
      };
      renderStage(currentSelectionId);

      const stage = Konva.stages.at(-1);
      if (disableCache) {
        stage.getLayers()[0].toCanvas = () => { throw new Error('bench-uncached'); };
      }

      for (let i = 0; i < 10; i++) {
        stage.draw();
        await nextFrame();
      }

      const canvas = stage.getContent().querySelector('canvas');
      const layer0Ctx = canvas.getContext('2d');
      const rect = canvas.getBoundingClientRect();
      const targetNode = stage.findOne(`.${objects[targetIdx].id}`);
      const targetPos = targetNode.getAbsolutePosition();

      const pointerDownFrameMs = [];
      for (let i = 0; i < 20; i++) {
        // Reset selection back to initialIdx before each pointerdown
        if (currentSelectionId !== objects[initialIdx].id) {
          renderStage(objects[initialIdx].id);
          stage.draw();
          await nextFrame();
        }
        const pointerId = i + 200;
        pointerDownFrameMs.push(timed(() => {
          canvas.dispatchEvent(new PointerEvent('pointerdown', {
            bubbles: true, cancelable: true, pointerId, pointerType: 'mouse', isPrimary: true,
            clientX: rect.left + targetPos.x, clientY: rect.top + targetPos.y, button: 0, buttons: 1,
          }));
          // In real browsers, pointerdown is followed immediately by mousedown which Konva listens to for selection
          canvas.dispatchEvent(new MouseEvent('mousedown', {
            bubbles: true, cancelable: true,
            clientX: rect.left + targetPos.x, clientY: rect.top + targetPos.y, button: 0, buttons: 1,
          }));
          stage.draw();
          layer0Ctx.getImageData(0, 0, 1, 1);
        }).ms);
        const snapshots = stage.find('.__konva-static-cache').length;
        if (disableCache ? snapshots !== 0 : snapshots === 0) {
          throw new Error(`Expected ${disableCache ? 'no' : 'a'} static snapshot after the press, got ${snapshots}`);
        }
        window.dispatchEvent(new MouseEvent('mouseup', {
          bubbles: true, cancelable: true,
          clientX: rect.left + targetPos.x, clientY: rect.top + targetPos.y, button: 0, buttons: 0,
        }));
        window.dispatchEvent(new PointerEvent('pointerup', {
          bubbles: true, cancelable: true, pointerId, pointerType: 'mouse', isPrimary: true,
          clientX: rect.left + targetPos.x, clientY: rect.top + targetPos.y, button: 0, buttons: 0,
        }));
        if (currentSelectionId !== objects[targetIdx].id) {
          throw new Error(`Expected currentSelectionId to be ${objects[targetIdx].id}, got ${currentSelectionId}`);
        }
        const attachedNodes = stage.findOne('Transformer')?.nodes() ?? [];
        if (attachedNodes.length !== 1 || attachedNodes[0] !== stage.findOne(`.${objects[targetIdx].id}`)) {
          throw new Error(`Expected Transformer to be attached to ${objects[targetIdx].id}`);
        }
        await nextFrame();
      }

      return {
        label,
        dpr: window.devicePixelRatio,
        viewportCss: [stage.width(), stage.height()],
        samples: { warmup: 10, pointerDown: 20 },
        pointerDownFrameMs: stats(pointerDownFrameMs),
      };
    } finally {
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
  results.unselectedPointerDown = await measureUnselectedPointerDownCase('unselected-o128', 0, 128);
  results.unselectedPointerDownUncached = await measureUnselectedPointerDownCase('unselected-o128-uncached', 0, 128, ZOOM_1600, { disableCache: true });
  if (window.devicePixelRatio >= 2) {
    results.edgeZoom400 = await measureCase('edge-z400-o0', 0, 400);
    results.edgeZoom400Uncached = await measureCase('edge-z400-o0-uncached', 0, 400, { disableCache: true });
    results.middleZoom400 = await measureCase('middle-z400-o128', 128, 400);
    results.middleZoom400Uncached = await measureCase('middle-z400-o128-uncached', 128, 400, { disableCache: true });
  }
  return results;
};
