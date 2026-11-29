import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, waitFor, act } from '@testing-library/react';
import { createDocument } from '@stagecraft/core/document';
import { buildCanonicalScene } from '@stagecraft/renderer/canonical';
import Konva from 'konva/lib/Core.js';
import KonvaSurfaceShell from './KonvaSurfaceShell.jsx';

const PT = 12700;
const PX = 9525;

function testScene() {
  const doc = createDocument({ slides: [{
    id: 's1',
    extensions: { stagecraftAuthored: true },
    objects: [{
      id: 'target',
      type: 'shape',
      shape: 'rect',
      fill: '#d946ef',
      geometry: { x: 300 * PT, y: 180 * PT, width: 120 * PT, height: 90 * PT, rotation: 0 },
      extensions: { stagecraftAuthored: true },
    }],
  }] });
  return buildCanonicalScene(doc, 's1').scene;
}

async function mountShell({ zoom = 100, width = 480, height = 320, onMove = () => true } = {}) {
  const scene = testScene();
  const ownerKey = {};
  const policyKey = {};
  const shellProps = { scene, revision: 0, ownerKey, policyKey, selectionId: 'target', zoom, canMove: () => true, canRotate: () => true, onSelect: () => {}, onMove };
  const result = render(
    <div data-testid="host" style={{ width, height, position: 'relative' }}>
      <KonvaSurfaceShell {...shellProps} />
    </div>,
  );
  const viewport = result.container.querySelector('.stagecraft-konva-scroll-viewport');
  await waitFor(() => expect(viewport).toBeTruthy());
  const canvas = await waitFor(() => {
    const found = result.container.querySelector('.stagecraft-konva-scroll-viewport canvas');
    if (!found) throw new Error('Konva canvas not mounted');
    return found;
  });
  const stage = Konva.stages.find(candidate => candidate.container().contains(canvas));
  await waitFor(() => expect(stage?.getLayers().length).toBe(2));
  return { ...result, scene, viewport, canvas, stage, host: result.getByTestId('host'), shellProps };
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
  it.each([100, 400])('keeps stage backing viewport-sized and hit-testing aligned after scroll at %i%% zoom', async zoom => {
    const view = await mountShell({ zoom });
    try {
      await waitFor(() => {
        expect(view.stage.width()).toBe(view.viewport.clientWidth);
        expect(view.stage.height()).toBe(view.viewport.clientHeight);
      });
      view.viewport.scrollLeft = zoom === 100 ? 140 : 700;
      view.viewport.scrollTop = zoom === 100 ? 80 : 400;
      act(() => view.viewport.dispatchEvent(new Event('scroll')));

      const target = view.stage.findOne('.target');
      const point = target.getAbsolutePosition();
      await waitFor(() => {
        expect(view.stage.x()).toBe(-view.viewport.scrollLeft);
        expect(view.stage.y()).toBe(-view.viewport.scrollTop);
        expect(view.stage.getIntersection(point)).toBe(target);
      });
      view.stage.setPointersPositions(new MouseEvent('mousemove', {
        clientX: view.canvas.getBoundingClientRect().left + point.x,
        clientY: view.canvas.getBoundingClientRect().top + point.y,
      }));
      expect(view.stage.getIntersection(view.stage.getPointerPosition())).toBe(target);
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
      expect(view.stage.width()).toBe(Math.round(view.scene.width * 0.25));
      expect(view.stage.height()).toBe(Math.round(view.scene.height * 0.25));
      expect(stageRect.left + stageRect.width / 2).toBeCloseTo(viewportRect.left + viewportRect.width / 2, 0);
      expect(stageRect.top + stageRect.height / 2).toBeCloseTo(viewportRect.top + viewportRect.height / 2, 0);
    } finally {
      view.unmount();
    }
  });

  it('cancels the active gesture and clears a clipped snapshot when the viewport scrolls', async () => {
    const view = await mountShell({ zoom: 200 });
    try {
      const target = view.stage.findOne('.target');
      const point = target.getAbsolutePosition();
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

  it('resizes stage and backing canvases when the viewport is resized', async () => {
    const view = await mountShell({ zoom: 200 });
    try {
      const initialLayerCanvas = view.stage.getLayers()[0].getCanvas()._canvas;
      expect(view.stage.width()).toBe(view.viewport.clientWidth);
      expect(view.stage.height()).toBe(view.viewport.clientHeight);
      expect(initialLayerCanvas.width).toBeGreaterThan(0);

      view.host.style.width = '360px';
      view.host.style.height = '250px';
      await waitFor(() => {
        expect(view.stage.width()).toBe(view.viewport.clientWidth);
        expect(view.stage.height()).toBe(view.viewport.clientHeight);
        expect(view.stage.width()).toBe(360);
        expect(view.stage.height()).toBe(250);
      });
      const resizedCanvas = view.stage.getLayers()[0].getCanvas()._canvas;
      expect(resizedCanvas.width).toBe(view.stage.getLayers()[0].getCanvas().getPixelRatio() * 360);
      expect(resizedCanvas.height).toBe(view.stage.getLayers()[0].getCanvas().getPixelRatio() * 250);
      expect(initialLayerCanvas.width).toBe(resizedCanvas.width);
    } finally {
      view.unmount();
    }
  });
});
