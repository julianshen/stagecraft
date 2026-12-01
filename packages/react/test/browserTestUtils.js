import { waitFor } from '@testing-library/react';
import { stageViewportLayout } from '../src/konva/stageViewportLayout.js';
import { RULER_GUTTER_PX } from '../src/konva/rulerGeometry.js';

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
      const layout = stageViewportLayout(Number(zoomInput.value) || 100, scene, {
        width: viewport.clientWidth,
        height: viewport.clientHeight,
      }, { gutter: container.querySelector('[data-konva-rulers]') ? RULER_GUTTER_PX : 0 });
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
