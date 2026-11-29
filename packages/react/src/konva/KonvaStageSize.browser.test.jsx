import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor, act } from '@testing-library/react';
import { createDocument, documentPlugin, presentationPlugin, validateDocument } from '@stagecraft/core/document';
import { createEditor } from '@stagecraft/core/editor';
import { buildCanonicalScene } from '@stagecraft/renderer/canonical';
import Konva from 'konva/lib/Core.js';
import { EditorProvider } from '../EditorProvider.jsx';
import { PresentationEditor } from '../PresentationEditor.jsx';
import '../PresentationEditor.css';
import KonvaSurfaceShell from './KonvaSurfaceShell.jsx';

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

async function mountShell({ zoom = 100, width = 480, height = 320, onMove = () => true, inlineEdit = null, onRender = () => {} } = {}) {
  const scene = testScene();
  const ownerKey = {};
  const policyKey = {};
  const shellProps = {
    scene, revision: 0, ownerKey, policyKey, selectionId: 'target', zoom, inlineEdit,
    canMove: () => true, canRotate: () => true, onSelect: () => {}, onMove,
    onInlineDraftChange: () => {}, onInlineCommit: () => {}, onInlineCancel: () => {},
  };
  function CountedShell(props) {
    onRender();
    return <KonvaSurfaceShell {...props} />;
  }
  const result = render(
    <div data-testid="host" style={{ width, height, position: 'relative' }}>
      <CountedShell {...shellProps} />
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
      await waitFor(() => {
        expect(view.stage.x()).toBe(-view.viewport.scrollLeft);
        expect(view.stage.y()).toBe(-view.viewport.scrollTop);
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

  it('centres a slide smaller than its viewport at fit zoom', async () => {
    const view = await mountShell({ zoom: 25, width: 640, height: 420 });
    try {
      const content = view.canvas.parentElement;
      const viewportRect = view.viewport.getBoundingClientRect();
      const stageRect = content.getBoundingClientRect();
      expect(view.stage.width()).toBe(240);
      expect(view.stage.height()).toBe(135);
      expect(stageRect.left + stageRect.width / 2).toBeCloseTo(viewportRect.left + viewportRect.width / 2, 0);
      expect(stageRect.top + stageRect.height / 2).toBeCloseTo(viewportRect.top + viewportRect.height / 2, 0);
    } finally {
      view.unmount();
    }
  });

  it.each([100, 400])('keeps the inline text editor and ruler ticks aligned after scroll at %i%% zoom', async zoom => {
    window.localStorage.removeItem('stagecraft.general');
    const view = await mountShell({ zoom, inlineEdit: { objectId: 'target', runId: 'r1', draft: 'Text' } });
    try {
      const left = zoom === 100 ? 50 : 500;
      const top = zoom === 100 ? 40 : 250;
      view.viewport.scrollLeft = left;
      view.viewport.scrollTop = top;
      act(() => view.viewport.dispatchEvent(new Event('scroll')));
      await waitFor(() => expect(view.stage.x()).toBe(-left));

      const frame = view.scene.nodes.find(node => node.id === 'target').frame;
      const input = view.getByLabelText('Edit run text');
      const horizontalTick = view.container.querySelector('[data-ruler-x="400"]');
      const verticalTick = view.container.querySelector('[data-ruler-y="200"]');
      const horizontalLabel = horizontalTick.firstElementChild;
      const verticalLabel = verticalTick.firstElementChild;
      const viewportRect = view.viewport.getBoundingClientRect();
      const scale = (960 * zoom / 100) / view.scene.width;
      const centerX = (view.viewport.clientWidth - view.stage.width()) / 2;
      const centerY = (view.viewport.clientHeight - view.stage.height()) / 2;
      const expectedLeft = viewportRect.left + centerX - left + frame.x * scale;
      const expectedTop = viewportRect.top + centerY - top + frame.y * scale;
      await waitFor(() => {
        expect(input.getBoundingClientRect().left).toBeCloseTo(expectedLeft, 0);
        expect(input.getBoundingClientRect().top).toBeCloseTo(expectedTop, 0);
        expect(horizontalTick.getBoundingClientRect().left).toBeCloseTo(expectedLeft, 0);
        expect(verticalTick.getBoundingClientRect().top).toBeCloseTo(expectedTop, 0);
      });
      expect(input.getBoundingClientRect().width).toBeCloseTo(frame.width * scale, 0);
      expect(input.getBoundingClientRect().height).toBeCloseTo(frame.height * scale, 0);
      expect(horizontalLabel.getBoundingClientRect().width).toBeGreaterThan(6);
      expect(horizontalLabel.getBoundingClientRect().width).toBeLessThan(20);
      expect(verticalLabel.getBoundingClientRect().height).toBeGreaterThan(6);
      expect(verticalLabel.getBoundingClientRect().height).toBeLessThan(20);
    } finally {
      view.unmount();
      window.localStorage.removeItem('stagecraft.general');
    }
  });

  it('opens, commits, and nudges text through the scrolled 400% PresentationEditor surface', async () => {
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
      const stage = Konva.stages.find(candidate => candidate.container().contains(canvas));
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
      act(() => target.fire('dblclick', { evt: new MouseEvent('dblclick', { bubbles: true }) }));
      const input = await view.findByLabelText('Edit run text');
      expect(input.getBoundingClientRect().left).toBeCloseTo(canvas.getBoundingClientRect().left + target.getAbsolutePosition().x - 160, 0);
      fireEvent.change(input, { target: { value: 'Edited on canvas' } });
      fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
      await waitFor(() => expect(editor.getSnapshot().document.slides[0].objects[1].text.paragraphs[0].runs[0].text).toBe('Edited on canvas'));

      const beforeNudge = editor.getSnapshot().document.slides[0].objects[1].geometry.x;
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
      await waitFor(() => expect(view.stage.x()).toBe(-400));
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

  it('coalesces repeated scroll offsets into one layer draw per frame', async () => {
    const onRender = vi.fn();
    const view = await mountShell({ zoom: 200, onRender });
    try {
      await waitFor(() => expect(view.stage.width()).toBe(view.viewport.clientWidth));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const rendersBeforeScroll = onRender.mock.calls.length;
      const batchDraw = vi.spyOn(view.stage, 'batchDraw');
      const draws = view.stage.getLayers().map(layer => vi.spyOn(layer, 'draw'));
      view.viewport.scrollLeft = 20;
      view.viewport.dispatchEvent(new Event('scroll'));
      view.viewport.scrollLeft = 40;
      view.viewport.dispatchEvent(new Event('scroll'));
      view.viewport.scrollLeft = 80;
      view.viewport.dispatchEvent(new Event('scroll'));
      expect(view.stage.x()).toBeCloseTo(0);
      expect(view.stage.y()).toBeCloseTo(0);
      expect(onRender).toHaveBeenCalledTimes(rendersBeforeScroll);
      draws.forEach(draw => expect(draw).not.toHaveBeenCalled());
      await new Promise(resolve => requestAnimationFrame(() => resolve()));
      expect(view.stage.x()).toBe(-80);
      expect(view.stage.y()).toBeCloseTo(0);
      expect(batchDraw).toHaveBeenCalledTimes(1);
      await new Promise(resolve => requestAnimationFrame(() => resolve()));
      draws.forEach(draw => expect(draw).toHaveBeenCalledTimes(1));
    } finally {
      view.unmount();
    }
  });

  it('resizes stage and backing canvases when the viewport is resized', async () => {
    const view = await mountShell({ zoom: 200 });
    try {
      await waitFor(() => {
        expect(view.stage.width()).toBe(view.viewport.clientWidth);
        expect(view.stage.height()).toBe(view.viewport.clientHeight);
      });
      const initialLayerCanvas = view.stage.getLayers()[0].getCanvas()._canvas;
      const initialBackingWidth = initialLayerCanvas.width;
      const initialBackingHeight = initialLayerCanvas.height;
      expect(view.stage.width()).toBe(view.viewport.clientWidth);
      expect(view.stage.height()).toBe(view.viewport.clientHeight);
      expect(initialLayerCanvas.width).toBeGreaterThan(0);

      view.host.style.width = '360px';
      view.host.style.height = '250px';
      await waitFor(() => {
        expect(view.stage.width()).toBe(view.viewport.clientWidth);
        expect(view.stage.height()).toBe(view.viewport.clientHeight);
        expect(view.stage.width()).toBe(360);
        expect(view.stage.height()).toBe(view.viewport.clientHeight);
      });
      const resizedCanvas = view.stage.getLayers()[0].getCanvas()._canvas;
      expect(resizedCanvas.width).toBe(view.stage.getLayers()[0].getCanvas().getPixelRatio() * 360);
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
