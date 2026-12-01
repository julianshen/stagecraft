import { render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { expect } from 'vitest';
import Konva from 'konva/lib/Core.js';
import KonvaSurfaceShell from '../src/konva/KonvaSurfaceShell.jsx';
import { stageViewportLayout } from '../src/konva/stageViewportLayout.js';
import { RULER_GUTTER_PX } from '../src/konva/rulerGeometry.js';

export function stageViewport(container) {
  return container.querySelector('.stagecraft-konva-stage-viewport');
}

export function rulerGutterFor(container) {
  return container.querySelector('[data-konva-rulers]') ? RULER_GUTTER_PX : 0;
}

export function expectedStageLayout(container, scene, zoom) {
  const viewport = container.querySelector('[data-konva-scroll-viewport]');
  if (!viewport) throw new Error('Expected a Konva scroll viewport');
  return stageViewportLayout(zoom, scene, {
    width: viewport.clientWidth,
    height: viewport.clientHeight,
  }, rulerGutterFor(container));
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
  showRulers,
  theme,
  inlineEdit = null,
} = {}) {
  localStorage.removeItem('stagecraft.general');
  if (showRulers !== undefined) localStorage.setItem('stagecraft.general', JSON.stringify({ showRulers }));
  const ownerKey = {};
  const policyKey = {};
  const shellProps = {
    scene, revision: 0, ownerKey, policyKey, selectionId, zoom, canMove: () => true, canRotate: () => true,
    onSelect, onMove, inlineEdit,
  };
  function CountedShell(props) {
    onRender();
    return createElement(KonvaSurfaceShell, props);
  }
  const wrap = props => createElement('div', {
    'data-testid': 'host',
    className: theme ? 'stagecraft-editor' : undefined,
    'data-theme': theme,
    style: { position: 'relative', width, height },
  }, createElement(CountedShell, { ...shellProps, ...props }));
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
    viewport,
    canvas,
    stage,
    host: view.getByTestId('host'),
    shellProps,
    rerenderShell: overrides => view.rerender(wrap(overrides)),
  };
}

export async function waitForKonvaCanvas(container, scene) {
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
      const layout = expectedStageLayout(container, scene, Number(zoomInput.value) || 100);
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
