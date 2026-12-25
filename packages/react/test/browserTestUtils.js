import { act, render, waitFor } from '@testing-library/react';
import { createElement, Profiler } from 'react';
import { expect, vi } from 'vitest';
import Konva from 'konva/lib/Core.js';
import KonvaSurfaceShell from '../src/konva/KonvaSurfaceShell.jsx';
import { stageViewportLayout } from '../src/konva/stageViewportLayout.js';
import { RULER_GUTTER_PX } from '../src/konva/rulerGeometry.js';

export function stageViewport(container) {
  return container.querySelector('.stagecraft-konva-stage-viewport');
}

export function expectedStageLayout(container, scene, zoom, showRulers) {
  const viewport = container.querySelector('[data-konva-scroll-viewport]');
  if (!viewport) throw new Error('Expected a Konva scroll viewport');
  return stageViewportLayout(zoom, scene, {
    width: viewport.clientWidth,
    height: viewport.clientHeight,
  }, showRulers ? RULER_GUTTER_PX : 0);
}

export async function mountKonvaShell({
  scene,
  zoom = 100,
  width = 480,
  height = 320,
  selectionId = 'target',
  onSelect = () => {},
  onMove = () => true,
  onRender = () => {},
  showRulers = true,
  theme,
  inlineEdit = null,
} = {}) {
  localStorage.removeItem('stagecraft.general');
  const ownerKey = {};
  const policyKey = {};
  const shellProps = {
    scene, revision: 0, ownerKey, policyKey, selectionId, zoom, showRulers, canMove: () => true, canRotate: () => true,
    onSelect, onMove, inlineEdit,
  };
  const wrap = props => createElement('div', {
    'data-testid': 'host',
    className: theme ? 'stagecraft-editor' : undefined,
    'data-theme': theme,
    style: { position: 'relative', width, height },
  }, createElement(Profiler, { id: 'konva-surface-shell', onRender }, createElement(KonvaSurfaceShell, { ...shellProps, ...props })));
  const view = render(wrap({}));
  const viewport = view.container.querySelector('[data-konva-scroll-viewport]');
  await waitFor(() => { if (!viewport) throw new Error('Konva scroll viewport not mounted'); });
  const canvas = await waitFor(() => {
    const found = view.container.querySelector('.stagecraft-konva-scroll-viewport canvas');
    if (!found) throw new Error('Konva canvas not mounted');
    return found;
  });
  const stage = getStageForContainer(Konva, view.container);
  await waitFor(() => expect(stage?.getLayers().length).toBe(2));
  return {
    ...view,
    scene,
    showRulers,
    viewport,
    canvas,
    stage,
    host: view.getByTestId('host'),
    shellProps,
    rerenderShell: overrides => view.rerender(wrap(overrides)),
  };
}

export async function waitForKonvaCanvas(container, scene, showRulers = true) {
  if (!scene || !Number.isFinite(scene.width) || !Number.isFinite(scene.height)) {
    throw new TypeError('waitForKonvaCanvas requires the rendered scene');
  }
  const canvas = await waitFor(() => {
    const found = container.querySelector('.stagecraft-konva-stage-viewport canvas, .stagecraft-konva-paper canvas');
    if (!found) throw new Error('Konva canvas not mounted');
    return found;
  }, { timeout: 5000 });
  const viewport = canvas.closest('.stagecraft-konva-scroll-viewport');
  const zoomInput = container.querySelector('input[aria-label="Zoom"]');
  if (viewport && zoomInput) {
    await waitFor(() => {
      const layout = expectedStageLayout(container, scene, Number(zoomInput.value) || 100, showRulers);
      const rect = canvas.getBoundingClientRect();
      if (Math.abs(rect.width - layout.stageWidth) > 1 || Math.abs(rect.height - layout.stageHeight) > 1) {
        throw new Error('Waiting for viewport-sized stage');
      }
    }, { timeout: 5000 });
  }
  return canvas;
}

export async function revealPoint(canvas, getPoint) {
  const viewport = canvas.closest('.stagecraft-konva-scroll-viewport');
  let point = getPoint();
  if (!viewport) return point;
  const left = Math.max(0, Math.min(viewport.scrollWidth - viewport.clientWidth, viewport.scrollLeft + point.x - viewport.clientWidth / 2));
  const top = Math.max(0, Math.min(viewport.scrollHeight - viewport.clientHeight, viewport.scrollTop + point.y - viewport.clientHeight / 2));
  if (Math.abs(left - viewport.scrollLeft) > 1 || Math.abs(top - viewport.scrollTop) > 1) {
    viewport.scrollLeft = left;
    viewport.scrollTop = top;
    viewport.dispatchEvent(new Event('scroll', { bubbles: true }));
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    point = getPoint();
  }
  return point;
}

export function getStageForContainer(Konva, container) {
  const stage = Konva.stages.find(candidate => container.contains(candidate.content));
  if (!stage) throw new Error('Could not find Konva stage for container');
  return stage;
}

export function stageOriginMatchesPaper(stage, container) {
  const paper = container.querySelector('.stagecraft-konva-paper-rect').getBoundingClientRect();
  const canvas = stage.container().getBoundingClientRect();
  return Math.abs(stage.x() - (paper.left - canvas.left)) <= 1
    && Math.abs(stage.y() - (paper.top - canvas.top)) <= 1;
}

/** Two animation frames: long enough for a commit and the paint it schedules. */
export const nextFrame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

const read = value => (typeof value === 'function' ? value() : value);
const nodeLabel = node => (node ? `${node.className}:${node.name()}` : 'nothing');

/**
 * Wait until a press at the node reaches it, and resolve with the point to press. Konva draws the hit graph
 * in an animation frame after the scene, so a press sent before that frame finds nothing or a stale shape.
 * A busy CI runner can be more than the usual second late with that frame, hence the longer wait.
 * `node` and `point` may be getters, read on every poll; the point defaults to the node's absolute position.
 */
export function waitForHit(stage, node, { point = () => read(node).getAbsolutePosition(), ...options } = {}) {
  return waitFor(() => {
    const target = read(node);
    if (!target) throw new Error('node to hit not found');
    const at = read(point);
    const hit = stage.getIntersection(at);
    if (hit !== target) throw new Error(`hit ${nodeLabel(hit)} at ${at.x},${at.y}, expected ${nodeLabel(target)}`);
    return at;
  }, { timeout: 5000, ...options });
}

/** Wait until the stage exists, the canvas has settled its viewport-sized layout, and a frame passed. */
export async function waitForStage(container, scene, showRulers = true) {
  await waitForKonvaCanvas(container, scene, showRulers);
  const stage = await waitFor(() => getStageForContainer(Konva, container), { timeout: 8000 });
  await nextFrame();
  return stage;
}

/**
 * A fake display-density environment: matchMedia records every listener and set() moves the ratio and
 * fires them, the way a window moved to another display reports it.
 */
export function fakeDisplayRatio(initial = 1) {
  const descriptor = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
  const previousMatchMedia = window.matchMedia;
  const listeners = new Set();
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: initial });
  window.matchMedia = vi.fn(query => ({
    media: query,
    matches: true,
    addEventListener: (_type, callback) => { listeners.add(callback); },
    removeEventListener: (_type, callback) => { listeners.delete(callback); },
  }));
  return {
    listeners,
    get value() { return window.devicePixelRatio; },
    set(ratio) {
      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: ratio });
      for (const listener of [...listeners]) listener();
    },
    restore() {
      window.matchMedia = previousMatchMedia;
      if (descriptor) Object.defineProperty(window, 'devicePixelRatio', descriptor);
      else delete window.devicePixelRatio;
    },
  };
}

/** Poll a counter on animation frames until it has been unchanged for `stableFrames`. */
export async function waitForStableCount(read, { stableFrames = 3, limit = 120 } = {}) {
  let previous = Number.NaN;
  let stable = 0;
  for (let frame = 0; frame < limit && stable < stableFrames; frame += 1) {
    await new Promise(resolve => requestAnimationFrame(resolve));
    const current = read();
    if (current === previous) stable += 1;
    else { previous = current; stable = 0; }
  }
  if (stable < stableFrames) throw new Error(`Counter did not settle within ${limit} frames`);
  return read();
}

/** Mount the real PresentationEditor on the Konva surface with a one-slide document. */
export async function mountKonvaPresentationEditor({ objects, slideId = 's1', surfaceProps = {}, scene } = {}) {
  const { createEditor } = await import('@stagecraft/core/editor');
  const { createDocument, documentPlugin, presentationPlugin, validateDocument } = await import('@stagecraft/core/document');
  const { buildCanonicalScene } = await import('@stagecraft/renderer/canonical');
  const { EditorProvider } = await import('../src/EditorProvider.jsx');
  const { PresentationEditor } = await import('../src/PresentationEditor.jsx');
  const doc = createDocument({ slides: [{ id: slideId, extensions: { stagecraftAuthored: true }, objects }] });
  const editor = createEditor({ document: doc, validateDocument, plugins: [documentPlugin, presentationPlugin] });
  const view = render(createElement(EditorProvider, { editor },
    createElement(PresentationEditor, { surface: 'konva', showNotesPanel: false, style: { width: 900, height: 620 }, ...surfaceProps })));
  const stage = await waitForStage(view.container, scene ?? buildCanonicalScene(doc, slideId).scene, surfaceProps.showRulers ?? true);
  return {
    view,
    editor,
    stage,
    container: view.container,
    dispose: () => { act(() => editor.dispose()); view.unmount(); },
  };
}
