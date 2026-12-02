import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor, act } from '@testing-library/react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { createDocument, documentPlugin, presentationPlugin, validateDocument } from '@stagecraft/core/document';
import { provedPicture } from '../../../../tests/helpers/pptxFixture.js';
import { createEditor } from '@stagecraft/core/editor';
import { buildCanonicalScene } from '@stagecraft/renderer/canonical';
import Konva from 'konva/lib/Core.js';
import { EditorProvider } from '../EditorProvider.jsx';
import { PresentationEditor } from '../PresentationEditor.jsx';
import '../styles/presentation-scope.css';
import '../styles/presentation-slides.css';
import KonvaSurfaceShell from './KonvaSurfaceShell.jsx';
import { stageViewportLayout } from './stageViewportLayout.js';
import { expectedStageLayout, getStageForContainer, mountKonvaShell, stageOriginMatchesPaper, stageViewport } from '../../test/browserTestUtils.js';

const PX = 9525;

function testScene() {
  const doc = createDocument({ slides: [{
    id: 's1',
    extensions: { stagecraftAuthored: true },
    objects: [
      {
        id: 'static',
        type: 'shape',
        shape: 'rect',
        fill: '#0ea5e9',
        geometry: { x: 600 * PX, y: 350 * PX, width: 80 * PX, height: 60 * PX, rotation: 0 },
        extensions: { stagecraftAuthored: true },
      },
      {
        id: 'target',
        type: 'text',
        geometry: { x: 400 * PX, y: 200 * PX, width: 160 * PX, height: 120 * PX, rotation: 0 },
        extensions: { stagecraftAuthored: true },
        text: { paragraphs: [{ id: 'p1', runs: [{ id: 'r1', text: 'Text', editable: true, style: { typeface: 'Arial', sz: '1800', color: '#111827' }, extensions: { stagecraftAuthored: true } }] }] },
      },
    ],
  }] });
  return buildCanonicalScene(doc, 's1').scene;
}

async function mountShell(options = {}) {
  return mountKonvaShell({ scene: testScene(), ...options });
}

function pointerAt(canvas, point, type = 'mousedown', extra = {}) {
  const rect = canvas.getBoundingClientRect();
  return canvas.dispatchEvent(new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    buttons: type === 'mouseup' ? 0 : 1,
    clientX: rect.left + point.x,
    clientY: rect.top + point.y,
    ...extra,
  }));
}

afterEach(() => cleanup());

describe('Konva viewport-sized stage', () => {
  it('paints a proved picture through the image dispatch and keeps the frame as its hit region', async () => {
    const image = provedPicture('picture', 'asset:rId2', {
      geometry: { x: 20 * PX, y: 20 * PX, width: 200 * PX, height: 100 * PX, rotation: 0 },
      extensions: { pptxImage: { format: 'png', fill: 'stretch', effects: 'none', flipH: true, flipV: false, crop: { left: 0, top: 0, right: 0, bottom: 0 }, orientation: 1 } },
    });
    const doc = createDocument({
      assets: [{ id: 'asset:rId2', extensions: { stagecraftAuthored: true, contentType: 'image/png' } }],
      slides: [{ id: 's1', extensions: { stagecraftAuthored: true }, background: { type: 'solid', color: '#ffffff' }, objects: [image] }],
    });
    const scene = buildCanonicalScene(doc, 's1').scene;
    const view = await mountKonvaShell({ scene, selectionId: 'picture' });
    try {
      const bitmap = document.createElement('canvas');
      bitmap.width = 2; bitmap.height = 1;
      const bitmapContext = bitmap.getContext('2d');
      bitmapContext.fillStyle = '#e2492a'; bitmapContext.fillRect(1, 0, 1, 1);
      await act(async () => view.rerenderShell({ imageHandles: new Map([['picture', bitmap]]), imageEpoch: 1 }));
      const pictureNode = view.stage.findOne('.picture');
      const painted = view.stage.toCanvas({ pixelRatio: 1 });
      const leftPoint = pictureNode.getAbsoluteTransform().point({ x: 30, y: 50 });
      const rightPoint = pictureNode.getAbsoluteTransform().point({ x: 170, y: 50 });
      const left = painted.getContext('2d').getImageData(Math.floor(leftPoint.x), Math.floor(leftPoint.y), 1, 1).data;
      const right = painted.getContext('2d').getImageData(Math.floor(rightPoint.x), Math.floor(rightPoint.y), 1, 1).data;
      expect([...left]).toEqual([226, 73, 42, 255]);
      expect([...right]).toEqual([255, 255, 255, 255]);
      expect(view.stage.getIntersection(pictureNode.getAbsoluteTransform().point({ x: 180, y: 50 }))).toBe(pictureNode);
    } finally {
      view.unmount();
    }
  });

  it('repaints the image pixels after a resized decode publishes a replacement handle', async () => {
    const image = provedPicture('picture', 'asset:rId2', {
      geometry: { x: 20 * PX, y: 20 * PX, width: 200 * PX, height: 100 * PX, rotation: 0 },
    });
    const doc = createDocument({
      assets: [{ id: 'asset:rId2', extensions: { stagecraftAuthored: true, contentType: 'image/png' } }],
      slides: [{ id: 's1', extensions: { stagecraftAuthored: true }, background: { type: 'solid', color: '#ffffff' }, objects: [image] }],
    });
    const scene = buildCanonicalScene(doc, 's1').scene;
    const bitmap = color => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 4;
      const context = canvas.getContext('2d');
      context.fillStyle = color;
      context.fillRect(0, 0, 4, 4);
      return canvas;
    };
    const view = await mountKonvaShell({ scene });
    try {
      const node = view.stage.findOne('.picture');
      const layer = node.getLayer();
      const center = node.getAbsoluteTransform().point({ x: node.width() / 2, y: node.height() / 2 });
      const pixel = () => {
        const ratio = layer.getCanvas().getPixelRatio();
        return Array.from(layer.getCanvas()._canvas.getContext('2d').getImageData(Math.floor(center.x * ratio), Math.floor(center.y * ratio), 1, 1).data);
      };
      await act(async () => view.rerenderShell({ imageHandles: new Map([['picture', bitmap('#e2492a')]]), imageEpoch: 1 }));
      await waitFor(() => expect(pixel()).toEqual([226, 73, 42, 255]));
      await act(async () => view.rerenderShell({ imageHandles: new Map([['picture', bitmap('#2678d8')]]), imageEpoch: 2 }));
      await waitFor(() => expect(pixel()).toEqual([38, 120, 216, 255]));
    } finally {
      view.unmount();
    }
  });

  it('keeps the gesture-start image handle for the entire drag when newer handles arrive', async () => {
    const image = provedPicture('picture', 'asset:rId2', {
      geometry: { x: 40 * PX, y: 40 * PX, width: 200 * PX, height: 100 * PX, rotation: 0 },
    });
    const doc = createDocument({
      assets: [{ id: 'asset:rId2', extensions: { stagecraftAuthored: true, contentType: 'image/png' } }],
      slides: [{ id: 's1', extensions: { stagecraftAuthored: true }, background: { type: 'solid', color: '#ffffff' }, objects: [image] }],
    });
    const scene = buildCanonicalScene(doc, 's1').scene;
    const paint = color => {
      const bitmap = document.createElement('canvas');
      bitmap.width = bitmap.height = 2;
      const context = bitmap.getContext('2d');
      context.fillStyle = color;
      context.fillRect(0, 0, 2, 2);
      return bitmap;
    };
    const gestureBitmap = paint('#e2492a');
    const replacementBitmap = paint('#2678d8');
    const view = await mountKonvaShell({
      scene,
      selectionId: 'picture',
    });
    try {
      const node = view.stage.findOne('.picture');
      await act(async () => view.rerenderShell({ imageHandles: new Map([['picture', gestureBitmap]]), imageEpoch: 1 }));
      const beforeGesture = view.stage.toCanvas({ pixelRatio: 1 });
      const beforeCenter = node.getAbsoluteTransform().point({ x: 100, y: 50 });
      const beforePixel = beforeGesture.getContext('2d').getImageData(Math.floor(beforeCenter.x), Math.floor(beforeCenter.y), 1, 1).data;
      expect(Array.from(beforePixel)).toEqual([226, 73, 42, 255]);
      act(() => node.fire('dragstart', { evt: { buttons: 1 }, target: node }));
      await act(async () => view.rerenderShell({ imageHandles: new Map([['picture', replacementBitmap]]), imageEpoch: 2 }));
      act(() => { node.fire('dragmove', { evt: { buttons: 1 }, target: node }); node.getLayer().draw(); });

      const painted = view.stage.toCanvas({ pixelRatio: 1 });
      const center = node.getAbsoluteTransform().point({ x: 100, y: 50 });
      const pixel = painted.getContext('2d').getImageData(Math.floor(center.x), Math.floor(center.y), 1, 1).data;
      expect(Array.from(pixel)).toEqual([226, 73, 42, 255]);
    } finally {
      view.unmount();
    }
  });

  it('never allocates a slide-sized backing canvas on the initial 400% mount', () => {
    const scene = testScene();
    const host = document.createElement('div');
    Object.assign(host.style, { width: '480px', height: '320px', position: 'fixed', top: '0', left: '0' });
    document.body.appendChild(host);
    const root = createRoot(host);
    const widthDescriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'width');
    const heightDescriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'height');
    const widthWrites = [];
    const heightWrites = [];
    const widthSpy = vi.spyOn(HTMLCanvasElement.prototype, 'width', 'set').mockImplementation(function setWidth(value) {
      widthWrites.push(Number(value));
      return widthDescriptor.set.call(this, value);
    });
    const heightSpy = vi.spyOn(HTMLCanvasElement.prototype, 'height', 'set').mockImplementation(function setHeight(value) {
      heightWrites.push(Number(value));
      return heightDescriptor.set.call(this, value);
    });
    try {
      flushSync(() => root.render(
        <KonvaSurfaceShell scene={scene} revision={0} ownerKey={{}} policyKey={{}} selectionId="target" zoom={400} canMove={() => true} onMove={() => true} />,
      ));
      const viewport = host.querySelector('.stagecraft-konva-scroll-viewport');
      const stage = getStageForContainer(Konva, host);
      const ratio = window.devicePixelRatio || 1;
      expect(stage.width()).toBe(stageViewport(host).clientWidth);
      expect(stage.height()).toBe(stageViewport(host).clientHeight);
      expect(Math.max(...widthWrites)).toBeLessThanOrEqual(Math.ceil(viewport.clientWidth * ratio));
      expect(Math.max(...heightWrites)).toBeLessThanOrEqual(Math.ceil(viewport.clientHeight * ratio));
    } finally {
      flushSync(() => root.unmount());
      widthSpy.mockRestore();
      heightSpy.mockRestore();
      host.remove();
    }
  });

  it.each([100, 400])('keeps stage backing viewport-sized and hit-testing aligned after scroll at %i%% zoom', async zoom => {
    const view = await mountShell({ zoom });
    try {
      await waitFor(() => {
        expect(view.stage.width()).toBe(stageViewport(view.container).clientWidth);
        expect(view.stage.height()).toBe(stageViewport(view.container).clientHeight);
      });
      view.viewport.scrollLeft = zoom === 100 ? 140 : 700;
      view.viewport.scrollTop = zoom === 100 ? 80 : 400;
      act(() => view.viewport.dispatchEvent(new Event('scroll')));

      const target = view.stage.findOne('.target');
      await waitFor(() => {
        expect(stageOriginMatchesPaper(view.stage, view.container)).toBe(true);
      });
      const point = target.getAbsolutePosition();
      expect(view.stage.getIntersection(point)).toBe(target);
      view.stage.setPointersPositions(new MouseEvent('mousemove', {
        clientX: view.canvas.getBoundingClientRect().left + point.x,
        clientY: view.canvas.getBoundingClientRect().top + point.y,
      }));
      expect(view.stage.getIntersection(view.stage.getPointerPosition())).toBe(target);
    } finally {
      view.unmount();
    }
  });

  it('keeps a cached neighboring shape aligned during a 400% scrolled drag', async () => {
    const doc = createDocument({ slides: [{
      id: 'scroll-cache',
      extensions: { stagecraftAuthored: true },
      objects: [
        { id: 'neighbor', type: 'shape', shape: 'rect', fill: '#0ea5e9', geometry: { x: 510 * PX, y: 200 * PX, width: 40 * PX, height: 60 * PX, rotation: 0 }, extensions: { stagecraftAuthored: true } },
        { id: 'dragged', type: 'shape', shape: 'rect', fill: '#ef4444', geometry: { x: 450 * PX, y: 200 * PX, width: 50 * PX, height: 60 * PX, rotation: 0 }, extensions: { stagecraftAuthored: true } },
      ],
    }] });
    const scene = buildCanonicalScene(doc, 'scroll-cache').scene;
    const view = await mountShell({ scene, zoom: 400, selectionId: 'dragged' });
    try {
      view.viewport.scrollLeft = 700;
      view.viewport.scrollTop = 400;
      act(() => view.viewport.dispatchEvent(new Event('scroll')));
      await waitFor(() => {
        expect(stageOriginMatchesPaper(view.stage, view.container)).toBe(true);
      });
      const dragged = view.stage.findOne('.dragged');
      const start = dragged.getAbsolutePosition();
      const rect = view.canvas.getBoundingClientRect();
      expect(view.stage.getIntersection(start)).toBe(dragged);
      act(() => {
        view.canvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 41, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1, clientX: rect.left + start.x, clientY: rect.top + start.y }));
        view.canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: rect.left + start.x, clientY: rect.top + start.y }));
        window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: rect.left + start.x + 24, clientY: rect.top + start.y + 12 }));
      });
      const cache = view.stage.findOne('.__konva-static-cache');
      expect(cache).toBeTruthy();
      const cacheOrigin = cache.getAbsolutePosition();
      expect(cacheOrigin.x).toBeCloseTo(0, 5);
      expect(cacheOrigin.y).toBeCloseTo(0, 5);
      const neighbor = view.stage.findOne('.neighbor');
      expect(neighbor.visible()).toBe(false);
      view.stage.draw();
      const neighborCenter = neighbor.getAbsolutePosition();
      const backing = neighbor.getLayer().getCanvas()._canvas;
      const ratio = neighbor.getLayer().getCanvas().getPixelRatio();
      const pixel = backing.getContext('2d').getImageData(Math.round(neighborCenter.x * ratio), Math.round(neighborCenter.y * ratio), 1, 1).data;
      expect(Array.from(pixel)).toEqual([14, 165, 233, 255]);
    } finally {
      view.unmount();
    }
  });

  it('does not cancel a gesture when raw zoom changes within the same clamped zoom', async () => {
    const scene = testScene();
    const ownerKey = {};
    const policyKey = {};
    const gestureActive = { current: false };
    const propsForZoom = zoom => ({
      scene,
      revision: 0,
      ownerKey,
      policyKey,
      selectionId: 'target',
      zoom,
      layout: stageViewportLayout(zoom, scene, { width: 480, height: 320 }),
      isGestureActiveRef: gestureActive,
      canMove: () => true,
      canRotate: () => true,
      onSelect: () => {},
      onMove: () => true,
    });
    const { default: KonvaStage } = await import('./KonvaStage.jsx');
    const view = render(<KonvaStage {...propsForZoom(450)} />);
    try {
      const stage = getStageForContainer(Konva, view.container);
      const node = stage.findOne('.target');
      act(() => node.startDrag());
      expect(gestureActive.current).toBe(true);
      view.rerender(<KonvaStage {...propsForZoom(500)} />);
      expect(gestureActive.current).toBe(true);
      expect(node.isDragging()).toBe(true);
    } finally {
      view.unmount();
    }
  });

  it('sizes the stage to the whole viewport when rulers are off', async () => {
    const view = await mountShell({ zoom: 100, width: 480, height: 320, showRulers: false });
    try {
      await waitFor(() => {
        expect(view.stage.width()).toBe(view.viewport.clientWidth);
        expect(view.stage.height()).toBe(view.viewport.clientHeight);
      });
      // Rulers reserve a 32px gutter on both axes of the same host; off, the stage gets all of it.
      const stageViewportRect = stageViewport(view.container).getBoundingClientRect();
      const viewportRect = view.viewport.getBoundingClientRect();
      expect(stageViewportRect.left).toBe(viewportRect.left);
      expect(stageViewportRect.top).toBe(viewportRect.top);
      const paperRect = view.container.querySelector('.stagecraft-konva-paper-rect').getBoundingClientRect();
      expect(paperRect.left).toBe(viewportRect.left);
      expect(paperRect.top).toBe(viewportRect.top);
      expect(view.container.querySelector('[data-konva-ruler]')).toBeNull();
      expect(stageOriginMatchesPaper(view.stage, view.container)).toBe(true);
    } finally {
      view.unmount();
    }
  });

  it('centres a slide smaller than its viewport at fit zoom', async () => {
    const view = await mountShell({ zoom: 25, width: 640, height: 420 });
    try {
      const content = view.canvas.parentElement;
      const viewportRect = view.viewport.getBoundingClientRect();
      const stageRect = content.getBoundingClientRect();
      expect(view.stage.width()).toBe(240);
      expect(view.stage.height()).toBe(135);
      const layout = expectedStageLayout(view.container, view.scene, 25, view.showRulers);
      expect(stageRect.left + stageRect.width / 2).toBeCloseTo(viewportRect.left + layout.contentLeft + layout.contentViewportWidth / 2, 0);
      expect(stageRect.top + stageRect.height / 2).toBeCloseTo(viewportRect.top + layout.contentTop + layout.contentViewportHeight / 2, 0);
    } finally {
      view.unmount();
    }
  });

  it('keeps the paper to the 25% slide bounds and exposes the panel background outside it', async () => {
    const view = await mountShell({ zoom: 25, width: 640, height: 420 });
    try {
      await waitFor(() => expect(stageOriginMatchesPaper(view.stage, view.container)).toBe(true));
      const paper = view.container.querySelector('.stagecraft-konva-paper-rect');
      expect(paper).toBeTruthy();
      const paperRect = paper.getBoundingClientRect();
      const viewportRect = view.viewport.getBoundingClientRect();
      expect(paperRect.width).toBeCloseTo(240, 0);
      expect(paperRect.height).toBeCloseTo(135, 0);
      const layout = expectedStageLayout(view.container, view.scene, 25, view.showRulers);
      expect(paperRect.left).toBeCloseTo(viewportRect.left + layout.paperLeft, 0);
      expect(paperRect.top).toBeCloseTo(viewportRect.top + layout.paperTop, 0);
      expect(getComputedStyle(view.viewport).backgroundColor).toBe('rgb(238, 241, 246)');
      expect(getComputedStyle(view.container.querySelector('.stagecraft-konva-stage-viewport')).backgroundColor).toBe('rgba(0, 0, 0, 0)');
      const outsideX = paperRect.left - 20;
      const outsideY = paperRect.top + paperRect.height / 2;
      expect(outsideX).toBeGreaterThanOrEqual(viewportRect.left);
      expect(outsideX).toBeLessThan(paperRect.left);
      expect(outsideY).toBeGreaterThan(paperRect.top);
      const outsideTarget = document.elementFromPoint(outsideX, outsideY);
      expect(outsideTarget).not.toBe(paper);
      expect(outsideTarget?.closest('[data-konva-scroll-viewport]')).toBe(view.viewport);
      expect(outsideTarget?.closest('.konvajs-content')).toBeNull();
      const canvas = view.container.querySelector('.konvajs-content canvas');
      const context = canvas.getContext('2d');
      const canvasRect = canvas.getBoundingClientRect();
      const ratio = canvas.width / canvasRect.width;
      const insidePixelX = Math.floor((paperRect.left + paperRect.width / 2 - canvasRect.left) * ratio);
      const insidePixelY = Math.floor((paperRect.top + paperRect.height / 2 - canvasRect.top) * ratio);
      await waitFor(() => expect(Array.from(context.getImageData(insidePixelX, insidePixelY, 1, 1).data)).toEqual([255, 255, 255, 255]));
    } finally {
      view.unmount();
    }
  });

  it.each([25, 50])('keeps the fitted %i%% canvas flush to the slide edges and hit-tests a bottom-right object', async zoom => {
    const baseScene = testScene();
    const sourceNode = baseScene.nodes.find(node => node.id === 'static');
    const edgeNode = {
      ...sourceNode,
      id: 'near-bottom-right',
      frame: { x: 900, y: 480, width: 50, height: 40, rotation: 0 },
    };
    const scene = { ...baseScene, nodes: [...baseScene.nodes, edgeNode] };
    const selected = [];
    const view = await mountShell({ scene, zoom, width: 700, height: 500, onSelect: id => selected.push(id) });
    try {
      const paper = view.container.querySelector('.stagecraft-konva-paper-rect');
      const paperRect = paper.getBoundingClientRect();
      const canvasRect = view.stage.container().getBoundingClientRect();
      const rulerContent = view.container.querySelector('.stagecraft-konva-stage-viewport').getBoundingClientRect();
      const layout = expectedStageLayout(view.container, view.scene, zoom, view.showRulers);
      expect(view.stage.width()).toBe(layout.stageWidth);
      expect(view.stage.height()).toBe(layout.stageHeight);
      expect(rulerContent.left).toBeCloseTo(view.viewport.getBoundingClientRect().left + layout.contentLeft, 0);
      expect(rulerContent.top).toBeCloseTo(view.viewport.getBoundingClientRect().top + layout.contentTop, 0);
      expect(canvasRect.left).toBeCloseTo(paperRect.left, 0);
      expect(canvasRect.top).toBeCloseTo(paperRect.top, 0);
      expect(canvasRect.right).toBeCloseTo(paperRect.right, 0);
      expect(canvasRect.bottom).toBeCloseTo(paperRect.bottom, 0);

      const painted = view.container.querySelector('.konvajs-content canvas');
      const rect = painted.getBoundingClientRect();
      const ratio = painted.width / rect.width;
      const rightEdge = Math.floor((rect.right - 2 - rect.left) * ratio);
      const bottomEdge = Math.floor((rect.bottom - 2 - rect.top) * ratio);
      const row = Math.floor(rect.height * ratio / 2);
      const column = Math.floor(rect.width * ratio / 2);
      const context = painted.getContext('2d');
      await waitFor(() => {
        expect(context.getImageData(rightEdge, row, 1, 1).data[3]).toBe(255);
        expect(context.getImageData(column, bottomEdge, 1, 1).data[3]).toBe(255);
      });

      const node = view.stage.findOne('.near-bottom-right');
      const point = node.getAbsolutePosition();
      await waitFor(() => expect(view.stage.getIntersection(point)).toBe(node));
      act(() => pointerAt(view.canvas, point));
      expect(selected).toContain('near-bottom-right');
    } finally {
      view.unmount();
    }
  });

  it('keeps the full slide paper aligned behind the viewport when scrolled at 400%', async () => {
    const view = await mountShell({ zoom: 400, width: 480, height: 320 });
    try {
      const paper = view.container.querySelector('.stagecraft-konva-paper-rect');
      expect(paper).toBeTruthy();
      const width = paper.getBoundingClientRect().width;
      const height = paper.getBoundingClientRect().height;
      expect(width).toBeCloseTo(3840, 0);
      expect(height).toBeCloseTo(2160, 0);
      const viewportRect = view.viewport.getBoundingClientRect();
      view.viewport.scrollLeft = 500;
      view.viewport.scrollTop = 300;
      act(() => view.viewport.dispatchEvent(new Event('scroll')));
      await waitFor(() => {
        const paperRect = paper.getBoundingClientRect();
        const layout = expectedStageLayout(view.container, view.scene, 400, view.showRulers);
        expect(paperRect.left).toBeCloseTo(viewportRect.left + layout.paperLeft - 500, 0);
        expect(paperRect.top).toBeCloseTo(viewportRect.top + layout.paperTop - 300, 0);
        expect(paperRect.left).toBeLessThan(viewportRect.left);
        expect(paperRect.right).toBeGreaterThan(viewportRect.right);
        expect(paperRect.top).toBeLessThan(viewportRect.top);
        expect(paperRect.bottom).toBeGreaterThan(viewportRect.bottom);
        expect(stageOriginMatchesPaper(view.stage, view.container)).toBe(true);
      });
      expect(getComputedStyle(paper).backgroundColor).toBe('rgba(0, 0, 0, 0)');
      expect(getComputedStyle(view.viewport).backgroundColor).toBe('rgb(238, 241, 246)');
      expect(getComputedStyle(view.container.querySelector('.stagecraft-konva-stage-viewport')).backgroundColor).toBe('rgba(0, 0, 0, 0)');
      const canvas = view.container.querySelector('.konvajs-content canvas');
      expect(canvas).toBeTruthy();
      const canvasRect = canvas.getBoundingClientRect();
      const ratio = canvas.width / canvasRect.width;
      const hit = document.elementFromPoint(viewportRect.left + 8, viewportRect.top + 8);
      expect(hit?.closest('[data-konva-scroll-viewport]')).toBe(view.viewport);
      expect(hit?.closest('.konvajs-content')).toBeNull();
      const pixelX = Math.floor((viewportRect.left + 40 - canvasRect.left) * ratio);
      const pixelY = Math.floor((viewportRect.top + 40 - canvasRect.top) * ratio);
      await waitFor(() => expect(Array.from(canvas.getContext('2d').getImageData(pixelX, pixelY, 1, 1).data)).toEqual([255, 255, 255, 255]));
    } finally {
      view.unmount();
    }
  });

  it.each(['resize', 'zoom'])('cancels a drag and clears its snapshot when the stage changes by %s', async change => {
    const view = await mountShell({ zoom: 100 });
    try {
      await waitFor(() => {
        expect(view.stage.width()).toBe(stageViewport(view.container).clientWidth);
        expect(view.stage.height()).toBe(stageViewport(view.container).clientHeight);
      });
      const target = view.stage.findOne('.target');
      const start = target.position();
      const point = target.getAbsolutePosition();
      await waitFor(() => expect(view.stage.getIntersection(point)).toBe(target));
      act(() => {
        pointerAt(view.canvas, point);
        window.dispatchEvent(new MouseEvent('mousemove', {
          bubbles: true,
          cancelable: true,
          buttons: 1,
          clientX: view.canvas.getBoundingClientRect().left + point.x + 40,
          clientY: view.canvas.getBoundingClientRect().top + point.y + 20,
        }));
      });
      await waitFor(() => {
        expect(target.isDragging()).toBe(true);
        expect(view.stage.find('.__konva-static-cache').length).toBeGreaterThan(0);
      });

      if (change === 'resize') {
        view.host.style.width = '360px';
        await waitFor(() => expect(view.stage.width()).toBe(stageViewport(view.container).clientWidth));
      } else {
        view.rerender(
          <div data-testid="host" style={{ width: 480, height: 320, position: 'relative' }}>
            <KonvaSurfaceShell {...view.shellProps} zoom={150} />
          </div>,
        );
        await waitFor(() => {
          const canvas = view.container.querySelector('.stagecraft-konva-scroll-viewport canvas');
          view.stage = getStageForContainer(Konva, view.container);
          expect(view.stage?.scaleX()).toBeCloseTo(0.75);
        });
      }

      await waitFor(() => {
        const currentTarget = view.stage.findOne('.target');
        expect(currentTarget.isDragging()).toBe(false);
        expect(view.stage.find('.__konva-static-cache')).toHaveLength(0);
        expect(currentTarget.position()).toEqual(start);
      });
    } finally {
      view.unmount();
    }
  });

  it('keeps keyboard nudging functional through the scrolled 400% PresentationEditor surface', async () => {
    const doc = createDocument({ slides: [{
      id: 's1',
      background: { type: 'solid', color: '#ffffff' },
      extensions: { stagecraftAuthored: true },
      objects: [
        {
          id: 'static', type: 'shape', shape: 'rect', fill: '#0ea5e9',
          geometry: { x: 600 * PX, y: 350 * PX, width: 80 * PX, height: 60 * PX, rotation: 0 },
          extensions: { stagecraftAuthored: true },
        },
        {
          id: 'target', type: 'text',
          geometry: { x: 400 * PX, y: 200 * PX, width: 160 * PX, height: 120 * PX, rotation: 0 },
          extensions: { stagecraftAuthored: true },
          text: { paragraphs: [{ id: 'p1', runs: [{ id: 'r1', text: 'Text', editable: true, style: { typeface: 'Arial', sz: '1800', color: '#111827' }, extensions: { stagecraftAuthored: true } }] }] },
        },
      ],
    }] });
    const editor = createEditor({ document: doc, validateDocument, plugins: [documentPlugin, presentationPlugin] });
    const view = render(
      <EditorProvider editor={editor}>
        <div style={{ width: 620, height: 500 }}>
          <PresentationEditor showSlideList={false} showAttributePanel={false} showNotesPanel={false} surface="konva" />
        </div>
      </EditorProvider>,
    );
    try {
      const canvasSection = view.getByLabelText('Slide canvas');
      canvasSection.style.width = '600px';
      canvasSection.style.height = '360px';
      canvasSection.style.padding = '0';
      canvasSection.style.overflow = 'hidden';
      canvasSection.style.display = 'flex';
      canvasSection.style.flexDirection = 'column';
      const workspace = canvasSection.parentElement;
      workspace.style.height = '360px';
      workspace.style.minHeight = '0';
      const canvas = await waitFor(() => {
        const found = view.container.querySelector('.stagecraft-konva-scroll-viewport canvas');
        if (!found) throw new Error('Konva surface did not mount');
        return found;
      });
      const viewport = view.container.querySelector('.stagecraft-konva-scroll-viewport');
      const stage = getStageForContainer(Konva, view.container);
      fireEvent.click(view.getByRole('tab', { name: 'View' }));
      const zoom = view.getByLabelText('Zoom');
      fireEvent.change(zoom, { target: { value: '400' } });
      fireEvent.keyDown(zoom, { key: 'Enter' });
      await waitFor(() => expect(stage.scaleX()).toBe(2));
      viewport.scrollLeft = 500;
      viewport.scrollTop = 250;
      act(() => viewport.dispatchEvent(new Event('scroll')));
      const target = stage.findOne('.target');
      await waitFor(() => expect(stage.getIntersection(target.getAbsolutePosition())).toBe(target));
      fireEvent.click(view.getByRole('button', { name: 'Select object target' }));
      const beforeNudge = editor.getSnapshot().document.slides[0].objects[1].geometry.x;
      canvasSection.focus();
      fireEvent.keyDown(canvasSection, { key: 'ArrowRight' });
      await waitFor(() => expect(editor.getSnapshot().document.slides[0].objects[1].geometry.x).toBe(beforeNudge + 12700));
    } finally {
      view.unmount();
    }
  });

  it('cancels the active gesture and clears a clipped snapshot when the viewport scrolls', async () => {
    const view = await mountShell({ zoom: 200 });
    try {
      view.viewport.scrollLeft = 400;
      view.viewport.scrollTop = 120;
      act(() => view.viewport.dispatchEvent(new Event('scroll')));
      await waitFor(() => expect(stageOriginMatchesPaper(view.stage, view.container)).toBe(true));
      const target = view.stage.findOne('.target');
      const point = target.getAbsolutePosition();
      await waitFor(() => expect(view.stage.getIntersection(point)).toBe(target));
      act(() => {
        pointerAt(view.canvas, point);
        window.dispatchEvent(new MouseEvent('mousemove', {
          bubbles: true,
          cancelable: true,
          buttons: 1,
          clientX: view.canvas.getBoundingClientRect().left + point.x + 40,
          clientY: view.canvas.getBoundingClientRect().top + point.y + 20,
        }));
      });
      expect(target.isDragging()).toBe(true);
      await waitFor(() => expect(view.stage.find('.__konva-static-cache').length).toBeGreaterThan(0));
      expect(target.isDragging()).toBe(true);

      view.viewport.scrollLeft = 100;
      act(() => view.viewport.dispatchEvent(new Event('scroll')));
      await waitFor(() => {
        expect(view.stage.find('.__konva-static-cache')).toHaveLength(0);
        expect(target.isDragging()).toBe(false);
        expect(target.visible()).toBe(true);
      });
    } finally {
      view.unmount();
    }
  });

  it('coalesces repeated scroll offsets into one direct stage draw in the scroll frame', async () => {
    const onRender = vi.fn();
    const view = await mountShell({ zoom: 200, onRender });
    try {
      await waitFor(() => expect(view.stage.width()).toBe(stageViewport(view.container).clientWidth));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const rendersBeforeScroll = onRender.mock.calls.length;
      const batchDraw = vi.spyOn(view.stage, 'batchDraw');
      const directDraw = vi.spyOn(view.stage, 'draw');
      view.viewport.scrollLeft = 20;
      view.viewport.dispatchEvent(new Event('scroll'));
      view.viewport.scrollLeft = 40;
      view.viewport.dispatchEvent(new Event('scroll'));
      view.viewport.scrollLeft = 80;
      view.viewport.dispatchEvent(new Event('scroll'));
      expect(view.stage.x()).toBeCloseTo(0);
      expect(view.stage.y()).toBeCloseTo(0);
      expect(onRender).toHaveBeenCalledTimes(rendersBeforeScroll);
      await new Promise(resolve => requestAnimationFrame(() => resolve()));
      expect(view.stage.x()).toBe(-80);
      expect(view.stage.y()).toBeCloseTo(0);
      expect(batchDraw).not.toHaveBeenCalled();
      expect(directDraw).toHaveBeenCalledTimes(1);
    } finally {
      view.unmount();
    }
  });

  it('resizes stage and backing canvases when the viewport is resized', async () => {
    const view = await mountShell({ zoom: 200 });
    try {
      await waitFor(() => {
        expect(view.stage.width()).toBe(stageViewport(view.container).clientWidth);
        expect(view.stage.height()).toBe(stageViewport(view.container).clientHeight);
      });
      const initialLayerCanvas = view.stage.getLayers()[0].getCanvas()._canvas;
      const initialBackingWidth = initialLayerCanvas.width;
      const initialBackingHeight = initialLayerCanvas.height;
      expect(view.stage.width()).toBe(stageViewport(view.container).clientWidth);
      expect(view.stage.height()).toBe(stageViewport(view.container).clientHeight);
      expect(initialLayerCanvas.width).toBeGreaterThan(0);

      view.host.style.width = '360px';
      view.host.style.height = '250px';
      await waitFor(() => {
        expect(view.stage.width()).toBe(stageViewport(view.container).clientWidth);
        expect(view.stage.height()).toBe(stageViewport(view.container).clientHeight);
        expect(view.stage.width()).toBe(328);
      });
      const resizedCanvas = view.stage.getLayers()[0].getCanvas()._canvas;
      expect(resizedCanvas.width).toBe(view.stage.getLayers()[0].getCanvas().getPixelRatio() * view.stage.width());
      expect(resizedCanvas.height).toBe(view.stage.getLayers()[0].getCanvas().getPixelRatio() * view.stage.height());
      expect(resizedCanvas.width).not.toBe(initialBackingWidth);
      expect(resizedCanvas.height).not.toBe(initialBackingHeight);
    } finally {
      view.unmount();
    }
  });

  it('keeps DPR-2 stage backing plus a clipped gesture snapshot under 90 MiB at 100/200/400% zoom', async () => {
    const previousPixelRatio = Konva.pixelRatio;
    Konva.pixelRatio = 2;
    const measured = [];
    try {
      for (const zoom of [100, 200, 400]) {
        const view = await mountShell({ zoom, width: 1600, height: 900 });
        try {
          const target = view.stage.findOne('.target');
          const initial = target.getAbsolutePosition();
          const maxLeft = Math.max(0, view.viewport.scrollWidth - view.viewport.clientWidth);
          const maxTop = Math.max(0, view.viewport.scrollHeight - view.viewport.clientHeight);
          view.viewport.scrollLeft = Math.max(0, Math.min(maxLeft, initial.x - view.viewport.clientWidth / 2));
          view.viewport.scrollTop = Math.max(0, Math.min(maxTop, initial.y - view.viewport.clientHeight / 2));
          act(() => view.viewport.dispatchEvent(new Event('scroll')));
          await waitFor(() => {
            const point = target.getAbsolutePosition();
            expect(view.stage.getIntersection(point)).toBe(target);
          });
          const point = target.getAbsolutePosition();
          act(() => {
            pointerAt(view.canvas, point);
            window.dispatchEvent(new MouseEvent('mousemove', {
              bubbles: true, cancelable: true, buttons: 1,
              clientX: view.canvas.getBoundingClientRect().left + point.x + 8,
              clientY: view.canvas.getBoundingClientRect().top + point.y + 8,
            }));
          });
          await waitFor(() => expect(view.stage.find('.__konva-static-cache').length).toBeGreaterThan(0));
          view.stage.draw();
          const layerBytes = view.stage.getLayers().reduce((total, layer) => {
            const sceneCanvas = layer.getCanvas();
            const hitCanvas = layer.getHitCanvas();
            return total + 4 * sceneCanvas.width * sceneCanvas.height + 4 * hitCanvas.width * hitCanvas.height;
          }, 0);
          const snapshotBytes = view.stage.find('.__konva-static-cache').reduce((total, node) => {
            const image = node.image();
            return total + (image ? 4 * image.width * image.height : 0);
          }, 0);
          const totalMiB = (layerBytes + snapshotBytes) / (1024 * 1024);
          measured.push({
            zoom,
            viewportCss: [view.viewport.clientWidth, view.viewport.clientHeight],
            stageCss: [view.stage.width(), view.stage.height()],
            stageMiB: layerBytes / (1024 * 1024),
            snapshotMiB: snapshotBytes / (1024 * 1024),
            totalMiB,
          });
          expect(totalMiB).toBeLessThanOrEqual(90);
          act(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
            window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
          });
          await waitFor(() => expect(view.stage.find('.__konva-static-cache')).toHaveLength(0));
        } finally {
          view.unmount();
        }
      }
      console.info('KONVA_STAGE_SIZE_DPR2_MEMORY', measured.map(row => ({
        zoom: row.zoom,
        viewportCss: row.viewportCss,
        stageCss: row.stageCss,
        stageMiB: Number(row.stageMiB.toFixed(2)),
        snapshotMiB: Number(row.snapshotMiB.toFixed(2)),
        totalMiB: Number(row.totalMiB.toFixed(2)),
      })));
    } finally {
      Konva.pixelRatio = previousPixelRatio;
    }
  });
});
