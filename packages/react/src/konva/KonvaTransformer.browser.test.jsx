import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, act, within } from '@testing-library/react';
import { useState } from 'react';
import { createEditor } from '@stagecraft/core/editor';
import { createDocument, documentPlugin, presentationPlugin, validateDocument } from '@stagecraft/core/document';
import { buildCanonicalScene } from '@stagecraft/renderer/canonical';
import { nativeObjectAppearanceInput, nativeSlideAppearanceInput } from '@stagecraft/core/lib/nativeAppearance.js';
import { EditorProvider } from '../EditorProvider.jsx';
import { PresentationEditor } from '../PresentationEditor.jsx';
import { expectedStageLayout, getStageForContainer, revealPoint, waitForKonvaCanvas } from '../../test/browserTestUtils.js';

const PT = 12700;
const PX = 9525;
let nextSyntheticPointerId = 1000;

function makeDoc(objects, { slides } = {}) {
  return createDocument({
    slides: slides ?? [{
      id: 's1',
      objects,
      extensions: { stagecraftAuthored: true },
    }],
  });
}

function makeRect(id, xPt = 100, yPt = 100, wPt = 200, hPt = 100, rotation = 0) {
  return {
    id,
    type: 'shape',
    shape: 'rect',
    fill: '#2563eb',
    geometry: { x: xPt * PT, y: yPt * PT, width: wPt * PT, height: hPt * PT, rotation },
    extensions: { stagecraftAuthored: true },
  };
}

function makeEditor(objects, opts) {
  return createEditor({
    document: makeDoc(objects, opts),
    validateDocument,
    plugins: [documentPlugin, presentationPlugin],
  });
}

function sceneForEditor(editor) {
  const document = editor.getSnapshot().document;
  return buildCanonicalScene(document, document.slides[0].id).scene;
}

async function assertReducedSliceZOrder(cacheLarger) {
  const { default: Konva } = await import('konva/lib/Core.js');
  const previousRatio = Konva.pixelRatio;
  const previousInnerW = window.innerWidth;
  const previousInnerH = window.innerHeight;
  Konva.pixelRatio = 2;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
  try {
    const below = makeRect('below', 180, 100, 70, 70);
    below.fill = '#ef4444';
    const active = makeRect('active', 100, 100, 100, 70);
    active.fill = '#22c55e';
    const above = makeRect('above', 240, 100, 60, 70);
    above.fill = '#3b82f6';
    const belowExtra = makeRect('below-extra', 500, 300, 40, 40);
    belowExtra.fill = '#ef4444';
    const aboveExtra = makeRect('above-extra', 600, 300, 40, 40);
    aboveExtra.fill = '#3b82f6';
    const objects = [
      ...(cacheLarger === 'below' ? [below, belowExtra] : [below]),
      active,
      ...(cacheLarger === 'above' ? [above, aboveExtra] : [above]),
    ];
    const { default: KonvaStage } = await import('./KonvaStage.jsx');
    const { buildCanonicalScene } = await import('@stagecraft/renderer/canonical');
    const scene = buildCanonicalScene(makeDoc(objects), 's1').scene;
    const ownerKey = {}, policyKey = {};
    let dragStarted = false;
    const { container, unmount } = render(
      <div className="stagecraft-konva-paper" style={{ position: 'fixed', top: 0, left: 0 }}>
        <KonvaStage
          scene={scene}
          revision={0}
          ownerKey={ownerKey}
          policyKey={policyKey}
          selectionId="active"
          zoom={167}
          canMove={() => true}
          canRotate={() => true}
          onSelect={() => {}}
          onMove={() => true}
        />
      </div>,
    );
    try {
      const canvas = await waitForKonvaCanvas(container, scene);
      const stage = getStageForContainer(Konva, container);
      const activeNode = stage.findOne('.active');
      const rect = canvas.getBoundingClientRect();
      stage.draw();
      const start = activeNode.getAbsolutePosition();
      const moveX = (100 * PT / PX) * stage.scaleX();
      act(() => {
        canvas.dispatchEvent(new MouseEvent('mousedown', {
          bubbles: true, cancelable: true, button: 0, buttons: 1,
          clientX: rect.left + start.x, clientY: rect.top + start.y,
        }));
        window.dispatchEvent(new MouseEvent('mousemove', {
          bubbles: true, cancelable: true, buttons: 1,
          clientX: rect.left + start.x + moveX, clientY: rect.top + start.y,
        }));
      });
      dragStarted = true;
      expect(stage.find('.__konva-static-cache')).toHaveLength(1);
      stage.draw();

      const layerCanvas = activeNode.getLayer().getCanvas();
      const backing = layerCanvas._canvas;
      const context = backing.getContext('2d');
      const ratio = layerCanvas.getPixelRatio();
      const pixelAt = (xPt, yPt) => {
        const x = Math.round((xPt * PT / PX) * stage.scaleX() * ratio);
        const y = Math.round((yPt * PT / PX) * stage.scaleY() * ratio);
        return [...context.getImageData(x, y, 1, 1).data];
      };
      expect(pixelAt(220, 120)).toEqual([34, 197, 94, 255]); // active over below
      expect(pixelAt(270, 120)).toEqual([59, 130, 246, 255]); // above over active
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
      });
      dragStarted = false;
    } finally {
      if (dragStarted) {
        act(() => {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
          window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
        });
      }
      unmount();
    }
  } finally {
    Konva.pixelRatio = previousRatio;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: previousInnerW });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: previousInnerH });
  }
}

async function mountPointerCacheStage({ selectionId = 'active', canMove = () => true, canRotate = () => true, readOnly = false, onSelect = () => {}, onMove = () => true, children } = {}) {
  const { default: KonvaStage } = await import('./KonvaStage.jsx');
  const { buildCanonicalScene } = await import('@stagecraft/renderer/canonical');
  const objects = [makeRect('active'), makeRect('static', 400, 100, 80, 70)];
  const scene = buildCanonicalScene(makeDoc(objects), 's1').scene;
  const ownerKey = {}, policyKey = {};
  const props = { scene, revision: 0, ownerKey, policyKey, selectionId, zoom: 100, readOnly, canMove, canRotate, onSelect, onMove };
  const result = render(
    <div className="stagecraft-konva-paper" style={{ position: 'fixed', top: 0, left: 0 }}>
      {children ? children(KonvaStage, props) : <KonvaStage {...props} />}
    </div>,
  );
  const canvas = await waitForKonvaCanvas(result.container, props.scene);
  const stage = getStageForContainer((await import('konva/lib/Core.js')).default, result.container);
  const activeNode = stage.findOne('.active');
  const layer = activeNode.getLayer();
  const pixelBytes = () => {
    stage.draw();
    const backing = layer.getCanvas()._canvas;
    return [...backing.getContext('2d').getImageData(0, 0, backing.width, backing.height).data];
  };
  const point = activeNode.getAbsolutePosition();
  await waitFor(() => expect(stage.getIntersection(point)).toBe(activeNode));
  const rect = canvas.getBoundingClientRect();
  const pointerId = nextSyntheticPointerId++;
  const pointer = (type, x = point.x, y = point.y, extra = {}) => new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId,
    pointerType: 'mouse',
    isPrimary: true,
    button: 0,
    buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
    clientX: rect.left + x,
    clientY: rect.top + y,
    ...extra,
  });
  return { ...result, KonvaStage, props, canvas, stage, layer, activeNode, pixelBytes, point, pointer };
}

function makeNativeTextDoc({ autofit = 'none', fit } = {}) {
  const source = { format: 'pptx', part: 'ppt/slides/slide1.xml', path: [0] };
  const resolved = {
    color: '#112233',
    fontFamily: 'Arial',
    fontFamilyEastAsia: 'Arial',
    fontFamilyComplexScript: 'Arial',
    fontSizePt: 18,
    bold: false,
    italic: false,
  };
  const object = {
    id: 'n1',
    type: 'text',
    source,
    geometry: { x: 100 * PT, y: 100 * PT, width: 200 * PT, height: 100 * PT, rotation: 0 },
    extensions: { editableGeometry: true, pptxTextMetrics: { supported: true } },
    ...(autofit !== 'none' ? { bodyLayout: { autofit, ...(fit ? { fit } : {}), anchor: 'top', wrap: 'square' } } : {}),
    text: {
      paragraphs: [{
        id: 'p1',
        source,
        style: {},
        extensions: { pptxEndRunAppearance: { ...resolved } },
        runs: [{
          id: 'r1',
          text: 'Native text sample for resize',
          editable: true,
          source,
          style: { sz: '1800', typeface: 'Arial' },
          extensions: { pptxAppearance: { script: 'Latn', resolved: { ...resolved } } },
        }],
      }],
    },
  };
  object.extensions.stagecraftNativeAppearance = {
    version: 1,
    sourceFormat: 'pptx',
    appearanceResolved: true,
    input: '',
    fill: { kind: 'none' },
    stroke: { kind: 'none' },
    text: {
      paragraphs: [{
        id: 'p1',
        runIds: ['r1'],
        alignment: 'left',
        spaceBeforePt: 0,
        spaceAfterPt: 0,
        lineSpacingPct: 100,
        indentStartEmu: 0,
        indentEndEmu: 0,
        firstLineIndentEmu: 0,
        endRun: { ...resolved },
      }],
    },
  };
  const doc = createDocument({
    slides: [{
      id: 's1',
      source,
      objects: [object],
      extensions: {
        stagecraftSlideAppearance: {
          version: 1,
          appearanceResolved: true,
          input: '',
          background: { kind: 'solid', color: '#FFFFFF' },
          inheritedArtworkCount: 0,
        },
      },
    }],
  });
  const docObject = doc.slides[0].objects[0];
  docObject.extensions.stagecraftNativeAppearance.input = nativeObjectAppearanceInput(docObject, {
    theme: undefined, colorMap: undefined, document: doc, slide: doc.slides[0],
  });
  doc.slides[0].extensions.stagecraftSlideAppearance.input = nativeSlideAppearanceInput(doc.slides[0], doc);
  return doc;
}

function selectObject(container, id) {
  const button = container.querySelector(`button[aria-label="Select object ${id}"]`);
  expect(button).toBeTruthy();
  act(() => {
    button.click();
  });
}

async function expectCanvasPixelsMatch(canvas, dataUrl) {
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  expect([canvas.width, canvas.height]).toEqual([image.naturalWidth, image.naturalHeight]);
  const baseline = document.createElement('canvas');
  baseline.width = image.naturalWidth;
  baseline.height = image.naturalHeight;
  const baselineContext = baseline.getContext('2d');
  baselineContext.drawImage(image, 0, 0);
  const baselinePixels = baselineContext.getImageData(0, 0, baseline.width, baseline.height).data;
  const currentPixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  expect(Array.from(currentPixels)).toEqual(Array.from(baselinePixels));
}

// Painted width of a selection frame's left edge on the overlay layer, in device px: scans
// one row at 25% height (clear of the anchors) and keeps the solid (alpha >= 128) pixels.
// #2563eb, within anti-aliasing (one shade per channel seen in Chromium).
const isSelectionBlue = rgb => [37, 99, 235].every((c, i) => Math.abs(rgb[i] - c) <= 2);

function paintedLeftEdge(layer, frameNode) {
  layer.draw();
  const ratio = layer.getCanvas().getPixelRatio();
  const box = frameNode.getClientRect({ skipStroke: true });
  const row = layer.getCanvas()._canvas.getContext('2d').getImageData(
    Math.round((box.x - 8) * ratio), Math.round((box.y + box.height / 4) * ratio), Math.round(16 * ratio), 1,
  ).data;
  const solid = [];
  for (let i = 0; i < row.length; i += 4) {
    if (row[i + 3] >= 128) solid.push([row[i], row[i + 1], row[i + 2]]);
  }
  return { ratio, solid };
}

async function dragAnchor(canvas, transformer, anchorName, dx, dy, { shiftKey = false, altKey = false } = {}) {
  const stage = transformer.getStage();
  const anchor = transformer.findOne(`.${anchorName}`);
  let pos = await revealPoint(canvas, () => anchor.getAbsolutePosition());
  await waitFor(() => {
    if (!anchor) throw new Error(`Anchor ${anchorName} not found`);
    pos = anchor.getAbsolutePosition();
    const hit = stage.getIntersection(pos);
    if (hit !== anchor) throw new Error(`Hit=${hit?.className}:${hit?.name()} expected=${anchorName} at ${pos.x},${pos.y}`);
  }, { timeout: 5000 });
  const rect = canvas.getBoundingClientRect();
  const startX = rect.left + pos.x;
  const startY = rect.top + pos.y;
  act(() => {
    canvas.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: startX, clientY: startY, shiftKey, altKey,
    }));
  });
  act(() => {
    window.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true, cancelable: true, buttons: 1, clientX: startX + dx, clientY: startY + dy, shiftKey, altKey,
    }));
  });
  act(() => {
    window.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: startX + dx, clientY: startY + dy, shiftKey, altKey,
    }));
  });
}

function cornerSlidePoints(geometry) {
  const cx = geometry.x + geometry.width / 2;
  const cy = geometry.y + geometry.height / 2;
  const rad = ((geometry.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = geometry.width / 2;
  const hh = geometry.height / 2;
  const rotate = (lx, ly) => ({ x: cx + lx * cos - ly * sin, y: cy + lx * sin + ly * cos });
  return {
    tl: rotate(-hw, -hh),
    tr: rotate(hw, -hh),
    br: rotate(hw, hh),
    bl: rotate(-hw, hh),
  };
}

describe('KONVA-4 Transformer resize, rotate, and cancellation', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('attaches Transformer only for one eligible selected object and hides on readOnly or null selection', async () => {
    const editor = makeEditor([makeRect('r1', 100, 100, 200, 100)]);
    const { container, rerender } = render(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" />
      </EditorProvider>,
    );
    await waitForKonvaCanvas(container, sceneForEditor(editor));
    const { default: Konva } = await import('konva/lib/Core.js');
    const stage = getStageForContainer(Konva, container);
    expect(stage.getLayers().length).toBe(2);

    let tr = stage.findOne('Transformer');
    expect(tr).toBeTruthy();
    expect(tr.nodes()).toEqual([]);

    selectObject(container, 'r1');
    await waitFor(() => {
      tr = stage.findOne('Transformer');
      expect(tr.nodes().length).toBe(1);
      expect(tr.nodes()[0].name()).toBe('r1');
    });

    rerender(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" readOnly />
      </EditorProvider>,
    );
    await waitFor(() => {
      expect(stage.findOne('Transformer').nodes()).toEqual([]);
    });

    rerender(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" />
      </EditorProvider>,
    );
    // Click background rect on canvas to clear selection
    const bgRect = stage.findOne('Rect');
    act(() => {
      bgRect.fire('click', { evt: new MouseEvent('click') });
    });
    await waitFor(() => {
      expect(stage.findOne('Transformer').nodes()).toEqual([]);
    });
  });

  it('resizes unrotated object from corner and edge handles, preserves opposite anchor, clamps >= 1pt, and supports undo/redo', async () => {
    const baseEditor = makeEditor([makeRect('r1', 100, 100, 200, 100)]);
    const dispatchCalls = [];
    const editor = {
      ...baseEditor,
      dispatch: (...args) => { dispatchCalls.push(args); return baseEditor.dispatch(...args); },
    };
    const { container } = render(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" />
      </EditorProvider>,
    );
    const canvas = await waitForKonvaCanvas(container, sceneForEditor(editor));
    const { default: Konva } = await import('konva/lib/Core.js');
    const stage = getStageForContainer(Konva, container);

    selectObject(container, 'r1');
    await waitFor(() => expect(stage.findOne('Transformer').nodes().length).toBe(1));
    const tr = stage.findOne('Transformer');
    const startGeom = structuredClone(editor.getSnapshot().document.slides[0].objects[0].geometry);

    // Non-2:1 bottom-right drag (+30px, +25px) keeps top-left fixed, proves no default aspect lock, and dispatches full payload
    await dragAnchor(canvas, tr, 'bottom-right', 30, 25);
    await waitFor(() => {
      expect(editor.getSnapshot().revision).toBe(1);
    });
    const afterCorner = editor.getSnapshot().document.slides[0].objects[0].geometry;
    expect(afterCorner.x).toBe(startGeom.x);
    expect(afterCorner.y).toBe(startGeom.y);
    expect(afterCorner.width).toBeGreaterThan(startGeom.width);
    expect(afterCorner.height).toBeGreaterThan(startGeom.height);
    expect(Math.abs(afterCorner.width / startGeom.width - afterCorner.height / startGeom.height)).toBeGreaterThan(0.05);
    expect(dispatchCalls[0]).toEqual([
      'presentation.setGeometry',
      { slideId: 's1', objectId: 'r1', geometry: afterCorner },
      { expectedRevision: 0, origin: 'react' },
    ]);
    expect(stage.findOne('.r1').scaleX()).toBe(1);
    expect(stage.findOne('.r1').scaleY()).toBe(1);

    // Dragging past top-left anchor clamps at exact 12700 EMU (1pt) with x/y unchanged
    await dragAnchor(canvas, tr, 'bottom-right', -1000, -1000);
    await waitFor(() => {
      expect(editor.getSnapshot().revision).toBe(2);
    });
    const afterClamp = editor.getSnapshot().document.slides[0].objects[0].geometry;
    expect(afterClamp.x).toBe(startGeom.x);
    expect(afterClamp.y).toBe(startGeom.y);
    expect(afterClamp.width).toBe(12700);
    expect(afterClamp.height).toBe(12700);

    // Undo restores previous geometry cleanly in one step
    act(() => {
      editor.undo();
    });
    expect(editor.getSnapshot().document.slides[0].objects[0].geometry).toEqual(afterCorner);
    act(() => {
      editor.undo();
    });
    expect(editor.getSnapshot().document.slides[0].objects[0].geometry).toEqual(startGeom);
    act(() => {
      editor.redo();
    });
    expect(editor.getSnapshot().document.slides[0].objects[0].geometry).toEqual(afterCorner);
  });

  it.each([
    { anchor: 'top-left', dx: -30, dy: -20, fixedRight: true, fixedBottom: true },
    { anchor: 'top-center', dx: 0, dy: -24, fixedBottom: true, fixedWidth: true },
    { anchor: 'top-right', dx: 30, dy: -20, fixedLeft: true, fixedBottom: true },
    { anchor: 'middle-right', dx: 36, dy: 0, fixedLeft: true, fixedHeight: true },
    { anchor: 'bottom-right', dx: 30, dy: 25, fixedLeft: true, fixedTop: true },
    { anchor: 'bottom-center', dx: 0, dy: 24, fixedTop: true, fixedWidth: true },
    { anchor: 'bottom-left', dx: -30, dy: 20, fixedRight: true, fixedTop: true },
    { anchor: 'middle-left', dx: -36, dy: 0, fixedRight: true, fixedHeight: true },
  ])('preserves opposite anchor/edge in EMU for $anchor handle', async ({ anchor, dx, dy, fixedLeft, fixedTop, fixedRight, fixedBottom, fixedWidth, fixedHeight }) => {
    const editor = makeEditor([makeRect('r1', 150, 150, 200, 100)]);
    const { container } = render(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" />
      </EditorProvider>,
    );
    const canvas = await waitForKonvaCanvas(container, sceneForEditor(editor));
    const { default: Konva } = await import('konva/lib/Core.js');
    const stage = getStageForContainer(Konva, container);
    selectObject(container, 'r1');
    await waitFor(() => expect(stage.findOne('Transformer').nodes().length).toBe(1));
    const tr = stage.findOne('Transformer');
    const startGeom = structuredClone(editor.getSnapshot().document.slides[0].objects[0].geometry);

    await dragAnchor(canvas, tr, anchor, dx, dy);
    await waitFor(() => expect(editor.getSnapshot().revision).toBe(1));
    const after = editor.getSnapshot().document.slides[0].objects[0].geometry;
    if (fixedLeft) expect(after.x).toBe(startGeom.x);
    if (fixedTop) expect(after.y).toBe(startGeom.y);
    if (fixedRight) expect(after.x + after.width).toBe(startGeom.x + startGeom.width);
    if (fixedBottom) expect(after.y + after.height).toBe(startGeom.y + startGeom.height);
    if (fixedWidth) expect(after.width).toBe(startGeom.width);
    if (fixedHeight) expect(after.height).toBe(startGeom.height);
  });

  it.each([30, 90])('resizes %s-degree rotated objects along local axes while preserving the opposite anchor in slide coordinates', async angle => {
    const editor = makeEditor([makeRect('r1', 150, 150, 200, 100, angle)]);
    const { container } = render(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" />
      </EditorProvider>,
    );
    const canvas = await waitForKonvaCanvas(container, sceneForEditor(editor));
    const { default: Konva } = await import('konva/lib/Core.js');
    const stage = getStageForContainer(Konva, container);

    selectObject(container, 'r1');
    await waitFor(() => expect(stage.findOne('Transformer').nodes().length).toBe(1));
    const tr = stage.findOne('Transformer');
    const before = structuredClone(editor.getSnapshot().document.slides[0].objects[0].geometry);
    const beforeCorners = cornerSlidePoints(before);

    await dragAnchor(canvas, tr, 'bottom-right', 45, 25);
    await waitFor(() => {
      expect(editor.getSnapshot().revision).toBe(1);
    });
    const after = editor.getSnapshot().document.slides[0].objects[0].geometry;
    const afterCorners = cornerSlidePoints(after);
    expect(after.rotation).toBe(angle);
    // Opposite anchor (top-left) stays fixed within 1 EMU rounding
    expect(Math.abs(afterCorners.tl.x - beforeCorners.tl.x)).toBeLessThanOrEqual(PX);
    expect(Math.abs(afterCorners.tl.y - beforeCorners.tl.y)).toBeLessThanOrEqual(PX);
  });

  it('locks aspect ratio on Shift+corner only (not edge), and cancels Alt+corner resize cleanly', async () => {
    const editor = makeEditor([makeRect('r1', 100, 100, 200, 100)]);
    const { container } = render(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" />
      </EditorProvider>,
    );
    const canvas = await waitForKonvaCanvas(container, sceneForEditor(editor));
    const { default: Konva } = await import('konva/lib/Core.js');
    const stage = getStageForContainer(Konva, container);

    selectObject(container, 'r1');
    await waitFor(() => expect(stage.findOne('Transformer').nodes().length).toBe(1));
    const tr = stage.findOne('Transformer');
    const startGeom = structuredClone(editor.getSnapshot().document.slides[0].objects[0].geometry);

    // Alt + corner drag must cancel cleanly (0 commands, centeredScaling neutralized)
    await dragAnchor(canvas, tr, 'bottom-right', 40, 20, { altKey: true });
    expect(editor.getSnapshot().revision).toBe(0);
    expect(editor.getSnapshot().document.slides[0].objects[0].geometry).toEqual(startGeom);

    // Shift + corner keeps 2:1 aspect ratio
    await dragAnchor(canvas, tr, 'bottom-right', 60, 5, { shiftKey: true });
    await waitFor(() => {
      expect(editor.getSnapshot().revision).toBe(1);
    });
    const afterShiftCorner = editor.getSnapshot().document.slides[0].objects[0].geometry;
    expect(afterShiftCorner.width / afterShiftCorner.height).toBeCloseTo(2, 2);

    // Shift + edge does not lock aspect
    const beforeEdge = structuredClone(afterShiftCorner);
    await dragAnchor(canvas, tr, 'middle-right', 40, 0, { shiftKey: true });
    await waitFor(() => {
      expect(editor.getSnapshot().revision).toBe(2);
    });
    const afterShiftEdge = editor.getSnapshot().document.slides[0].objects[0].geometry;
    expect(afterShiftEdge.width).toBeGreaterThan(beforeEdge.width);
    expect(afterShiftEdge.height).toBe(beforeEdge.height);
  });

  it('rotates about center with [0, 360) normalization, Shift 15-degree snap, and disables rotater on ODP', async () => {
    const editor = makeEditor([makeRect('r1', 150, 150, 200, 100, 0)]);
    const { container, unmount } = render(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" />
      </EditorProvider>,
    );
    const canvas = await waitForKonvaCanvas(container, sceneForEditor(editor));
    const { default: Konva } = await import('konva/lib/Core.js');
    const stage = getStageForContainer(Konva, container);

    selectObject(container, 'r1');
    await waitFor(() => expect(stage.findOne('Transformer').nodes().length).toBe(1));
    const tr = stage.findOne('Transformer');
    const startGeom = structuredClone(editor.getSnapshot().document.slides[0].objects[0].geometry);

    // Hold Shift and drag rotater ~18 degrees -> snaps to 15
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true, bubbles: true }));
    });
    await dragAnchor(canvas, tr, 'rotater', 38, 10, { shiftKey: true });
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', shiftKey: false, bubbles: true }));
    });
    await waitFor(() => {
      expect(editor.getSnapshot().revision).toBe(1);
    });
    const afterSnap = editor.getSnapshot().document.slides[0].objects[0].geometry;
    expect(afterSnap.rotation % 15).toBe(0);
    expect(afterSnap.rotation).toBeGreaterThanOrEqual(0);
    expect(afterSnap.rotation).toBeLessThan(360);
    expect(afterSnap.width).toBe(startGeom.width);
    expect(afterSnap.height).toBe(startGeom.height);
    // Rotation preserves center (x + width/2, y + height/2)
    expect(Math.abs((afterSnap.x + afterSnap.width / 2) - (startGeom.x + startGeom.width / 2))).toBeLessThanOrEqual(1);
    expect(Math.abs((afterSnap.y + afterSnap.height / 2) - (startGeom.y + startGeom.height / 2))).toBeLessThanOrEqual(1);

    // Free rotation (without Shift) rounds to 0.01 degrees and normalizes to [0, 360)
    await dragAnchor(canvas, tr, 'rotater', 20, 12, { shiftKey: false });
    await waitFor(() => {
      expect(editor.getSnapshot().revision).toBe(2);
    });
    const afterFree = editor.getSnapshot().document.slides[0].objects[0].geometry;
    expect(afterFree.rotation).toBeGreaterThanOrEqual(0);
    expect(afterFree.rotation).toBeLessThan(360);
    expect(Math.round(afterFree.rotation * 100) / 100).toBe(afterFree.rotation);
    expect(Math.abs((afterFree.x + afterFree.width / 2) - (startGeom.x + startGeom.width / 2))).toBeLessThanOrEqual(1);
    expect(Math.abs((afterFree.y + afterFree.height / 2) - (startGeom.y + startGeom.height / 2))).toBeLessThanOrEqual(1);

    // Undo after rotation restores previous rotation cleanly
    act(() => {
      editor.undo();
    });
    expect(editor.getSnapshot().document.slides[0].objects[0].geometry).toEqual(afterSnap);
    act(() => {
      editor.undo();
    });
    expect(editor.getSnapshot().document.slides[0].objects[0].geometry).toEqual(startGeom);
    unmount();

    // Direct KonvaStage respects canRotate={false} (e.g. ODP capability)
    const { default: KonvaStage } = await import('./KonvaStage.jsx');
    const { buildCanonicalScene } = await import('@stagecraft/renderer/canonical');
    const scene = buildCanonicalScene(makeDoc([makeRect('r2', 100, 100, 200, 100, 0)]), 's1').scene;
    const direct = render(
      <KonvaStage
        scene={scene}
        revision={0}
        ownerKey={{}}
        policyKey={{}}
        selectionId="r2"
        canMove={() => true}
        canRotate={() => false}
      />,
    );
    await waitFor(() => {
      const s = getStageForContainer(Konva, direct.container);
      expect(s.findOne('Transformer').rotateEnabled()).toBe(false);
    });
  });

  it('cancels on Escape with tr.stopTransform() and ignores Arrow/undo during active transform', async () => {
    const baseEditor = makeEditor([makeRect('r1', 100, 100, 200, 100)]);
    let dispatchCount = 0;
    const editor = {
      ...baseEditor,
      dispatch: (...args) => { dispatchCount += 1; return baseEditor.dispatch(...args); },
    };
    const { container } = render(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" />
      </EditorProvider>,
    );
    const canvas = await waitForKonvaCanvas(container, sceneForEditor(editor));
    const { default: Konva } = await import('konva/lib/Core.js');
    const stage = getStageForContainer(Konva, container);

    selectObject(container, 'r1');
    await waitFor(() => expect(stage.findOne('Transformer').nodes().length).toBe(1));
    const tr = stage.findOne('Transformer');
    const anchor = tr.findOne('.bottom-right');
    let pos = await revealPoint(canvas, () => anchor.getAbsolutePosition());
    await waitFor(() => {
      if (!anchor) throw new Error('bottom-right not found');
      pos = anchor.getAbsolutePosition();
      if (stage.getIntersection(pos) !== anchor) throw new Error('hit not ready');
    });
    const rect = canvas.getBoundingClientRect();
    const startX = rect.left + pos.x;
    const startY = rect.top + pos.y;

    act(() => {
      canvas.dispatchEvent(new MouseEvent('mousedown', {
        bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: startX, clientY: startY,
      }));
    });
    act(() => {
      window.dispatchEvent(new MouseEvent('mousemove', {
        bubbles: true, cancelable: true, buttons: 1, clientX: startX + 40, clientY: startY + 20,
      }));
    });
    expect(tr.isTransforming()).toBe(true);

    // Arrow key and Ctrl+Z during active transform are ignored (neither dispatch nor cancel)
    act(() => {
      canvas.closest('[aria-label="Slide canvas"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      canvas.closest('[aria-label="Slide canvas"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
    });
    expect(dispatchCount).toBe(0);
    expect(tr.isTransforming()).toBe(true);

    // Escape stops Transformer and restores start geometry; late mouseup is inert
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    expect(tr.isTransforming()).toBe(false);
    act(() => {
      window.dispatchEvent(new MouseEvent('mouseup', {
        bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: startX + 40, clientY: startY + 20,
      }));
    });
    expect(dispatchCount).toBe(0);
    expect(stage.findOne('.r1').scaleX()).toBe(1);
    expect(stage.findOne('.r1').scaleY()).toBe(1);
  });

  it('falls back to SVG on K3c fit-bound resize, keeps non-fit native text and rotation on Konva, and preserves SVG rotated guard', async () => {
    // 1. K3c fit-bound resize -> falls back to SVG with unresolved-appearance
    const fitEditor = createEditor({
      document: makeNativeTextDoc({ autofit: 'shrink', fit: { fontScale: 85000, lnSpcReduction: 0 } }),
      validateDocument,
      plugins: [documentPlugin, presentationPlugin],
    });
    const onSurfaceChange = vi.fn();
    const fitView = render(
      <EditorProvider editor={fitEditor}>
        <PresentationEditor surface="konva" onSurfaceChange={onSurfaceChange} />
      </EditorProvider>,
    );
    const fitCanvas = await waitForKonvaCanvas(fitView.container, sceneForEditor(fitEditor));
    const { default: Konva } = await import('konva/lib/Core.js');
    const fitStage = getStageForContainer(Konva, fitView.container);
    selectObject(fitView.container, 'n1');
    await waitFor(() => expect(fitStage.findOne('Transformer').nodes().length).toBe(1));
    await dragAnchor(fitCanvas, fitStage.findOne('Transformer'), 'middle-right', 40, 0);
    await waitFor(() => {
      expect(onSurfaceChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ active: 'svg', status: 'fallback', reason: 'unresolved-appearance' }),
      );
    });
    const fallbackNotice = fitView.container.querySelector('.stagecraft-konva-fallback-bar p[role="status"]');
    expect(fallbackNotice).toBeTruthy();
    const fallbackSection = fitView.container.querySelector('.stagecraft-presentation-canvas').getBoundingClientRect();
    const fallbackBounds = fallbackNotice.getBoundingClientRect();
    expect(fallbackBounds.top).toBeGreaterThanOrEqual(fallbackSection.top);
    expect(fallbackBounds.bottom).toBeLessThanOrEqual(fallbackSection.bottom);
    fitView.unmount();

    // 1b. K3c fit-bound rotation-only -> stays on Konva
    const rotEditor = createEditor({
      document: makeNativeTextDoc({ autofit: 'shrink', fit: { fontScale: 85000, lnSpcReduction: 0 } }),
      validateDocument,
      plugins: [documentPlugin, presentationPlugin],
    });
    const onRotSurface = vi.fn();
    const rotView = render(
      <EditorProvider editor={rotEditor}>
        <PresentationEditor surface="konva" onSurfaceChange={onRotSurface} />
      </EditorProvider>,
    );
    const rotCanvas = await waitForKonvaCanvas(rotView.container, sceneForEditor(rotEditor));
    const rotStage = getStageForContainer(Konva, rotView.container);
    selectObject(rotView.container, 'n1');
    await waitFor(() => expect(rotStage.findOne('Transformer').nodes().length).toBe(1));
    await dragAnchor(rotCanvas, rotStage.findOne('Transformer'), 'rotater', 38, 10, { shiftKey: true });
    await waitFor(() => expect(rotEditor.getSnapshot().revision).toBe(1));
    expect(onRotSurface).toHaveBeenLastCalledWith(expect.objectContaining({ active: 'konva', status: 'ready' }));
    rotView.unmount();

    // 2. K3a non-fit native text resize -> stays on Konva
    const nonFitEditor = createEditor({
      document: makeNativeTextDoc({ autofit: 'none' }),
      validateDocument,
      plugins: [documentPlugin, presentationPlugin],
    });
    const onNonFitSurface = vi.fn();
    const nonFitView = render(
      <EditorProvider editor={nonFitEditor}>
        <PresentationEditor surface="konva" onSurfaceChange={onNonFitSurface} />
      </EditorProvider>,
    );
    const nonFitCanvas = await waitForKonvaCanvas(nonFitView.container, sceneForEditor(nonFitEditor));
    const nonFitStage = getStageForContainer(Konva, nonFitView.container);
    selectObject(nonFitView.container, 'n1');
    await waitFor(() => expect(nonFitStage.findOne('Transformer').nodes().length).toBe(1));
    await dragAnchor(nonFitCanvas, nonFitStage.findOne('Transformer'), 'middle-right', 40, 0);
    await waitFor(() => expect(nonFitEditor.getSnapshot().revision).toBe(1));
    expect(onNonFitSurface).toHaveBeenLastCalledWith(expect.objectContaining({ active: 'konva', status: 'ready' }));
    nonFitView.unmount();

    // 3. SVG guard preserved for rotated objects (select rotated object -> no Resize object handle; 0-deg control -> present)
    const svgEditor = makeEditor([makeRect('r1', 100, 100, 200, 100, 25)]);
    const svgView = render(
      <EditorProvider editor={svgEditor}>
        <PresentationEditor surface="svg" />
      </EditorProvider>,
    );
    fireEvent.click(within(svgView.container).getByRole('button', { name: 'Select object r1' }));
    expect(within(svgView.container).queryByLabelText('Resize object')).toBeNull();
    svgView.unmount();

    const svgControlEditor = makeEditor([makeRect('r0', 100, 100, 200, 100, 0)]);
    const svgControlView = render(
      <EditorProvider editor={svgControlEditor}>
        <PresentationEditor surface="svg" />
      </EditorProvider>,
    );
    fireEvent.click(within(svgControlView.container).getByRole('button', { name: 'Select object r0' }));
    expect(within(svgControlView.container).getByLabelText('Resize object')).toBeTruthy();
    svgControlView.unmount();
  });

  it('produces zoom-independent EMU edits across 50/100/200 (including fractional CSS travel and zoom 50 clamp) and isolates two mounted stages', async () => {
    const setEditorZoom = async (container, stage, zoom) => {
      if (zoom === 100) return;
      fireEvent.click(within(container).getByRole('tab', { name: 'View' }));
      const zoomInput = within(container).getByLabelText(/Zoom/i);
      fireEvent.change(zoomInput, { target: { value: String(zoom) } });
      fireEvent.blur(zoomInput);
      const viewport = container.querySelector('.stagecraft-konva-scroll-viewport');
      const stageViewport = container.querySelector('.stagecraft-konva-stage-viewport');
      await waitFor(() => expect(Math.round(stage.width())).toBe(Math.round(Math.min(stageViewport.clientWidth, 960 * zoom / 100))));
    };

    const runAtZoom = async (zoom, dx, dy) => {
      const editor = makeEditor([makeRect('z1', 100, 100, 200, 100)]);
      const { container, unmount } = render(
        <EditorProvider editor={editor}>
          <PresentationEditor surface="konva" />
        </EditorProvider>,
      );
      try {
        const canvas = await waitForKonvaCanvas(container, sceneForEditor(editor));
        const { default: Konva } = await import('konva/lib/Core.js');
        const stage = getStageForContainer(Konva, container);
        await setEditorZoom(container, stage, zoom);
        selectObject(container, 'z1');
        await waitFor(() => expect(stage.findOne('Transformer').nodes().length).toBe(1));
        const tr = stage.findOne('Transformer');
        await dragAnchor(canvas, tr, 'bottom-right', dx, dy);
        await waitFor(() => expect(editor.getSnapshot().revision).toBe(1));
        return editor.getSnapshot().document.slides[0].objects[0].geometry;
      } finally {
        unmount();
      }
    };

    // Identical EMU for CSS-normalized drag (20px @ 50%, 40px @ 100%, 80px @ 200%)
    const z50 = await runAtZoom(50, 20, 12);
    const z100 = await runAtZoom(100, 40, 24);
    const z200 = await runAtZoom(200, 80, 48);
    expect(z50).toEqual(z100);
    expect(z200).toEqual(z100);

    // Fractional slide-px travel at zoom 200 (odd CSS px 41 -> 20.5 slide px -> non-multiple of 19050 EMU, still safe integer)
    const frac200 = await runAtZoom(200, 41, 21);
    expect(Number.isSafeInteger(frac200.width)).toBe(true);
    expect(Number.isSafeInteger(frac200.height)).toBe(true);
    expect(frac200.width).toBe(200 * PT + 41 * PX);
    expect(frac200.height).toBe(100 * PT + 21 * PX);

    // Min-clamp at zoom 50 exercises MIN_OBJECT_SIZE_PX * scale in boundBoxFunc
    const clamp50 = await runAtZoom(50, -1000, -1000);
    expect(clamp50.x).toBe(100 * PT);
    expect(clamp50.y).toBe(100 * PT);
    expect(clamp50.width).toBe(12700);
    expect(clamp50.height).toBe(12700);

    // Two mounted stages stay isolated
    const editorA = makeEditor([makeRect('a1', 100, 100, 200, 100)]);
    const editorB = makeEditor([makeRect('b1', 100, 100, 200, 100)]);
    const { container } = render(
      <>
        <div data-testid="stage-a">
          <EditorProvider editor={editorA}>
            <PresentationEditor surface="konva" zoom={200} />
          </EditorProvider>
        </div>
        <div data-testid="stage-b">
          <EditorProvider editor={editorB}>
            <PresentationEditor surface="konva" zoom={50} />
          </EditorProvider>
        </div>
      </>,
    );
    const containerA = container.querySelector('[data-testid="stage-a"]');
    const containerB = container.querySelector('[data-testid="stage-b"]');
    const canvasA = await waitForKonvaCanvas(containerA, sceneForEditor(editorA));
    await waitForKonvaCanvas(containerB, sceneForEditor(editorB));
    const { default: Konva } = await import('konva/lib/Core.js');
    const stageA = getStageForContainer(Konva, containerA);
    const stageB = getStageForContainer(Konva, containerB);

    selectObject(containerA, 'a1');
    selectObject(containerB, 'b1');
    await waitFor(() => {
      expect(stageA.findOne('Transformer').nodes().length).toBe(1);
      expect(stageB.findOne('Transformer').nodes().length).toBe(1);
    });
    await dragAnchor(canvasA, stageA.findOne('Transformer'), 'middle-right', 40, 0);
    await waitFor(() => expect(editorA.getSnapshot().revision).toBe(1));
    expect(editorB.getSnapshot().revision).toBe(0);
  });

  it('cancels mid-transform on blur, pointercancel, stale snapshot, selection change, and dispatches nothing on no-op', async () => {
    const baseEditor = makeEditor([makeRect('r1', 100, 100, 200, 100), makeRect('r2', 400, 100, 120, 80)]);
    let dispatchCount = 0;
    const editor = {
      ...baseEditor,
      dispatch: (...args) => { dispatchCount += 1; return baseEditor.dispatch(...args); },
    };
    const { container } = render(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" />
      </EditorProvider>,
    );
    const canvas = await waitForKonvaCanvas(container, sceneForEditor(editor));
    const { default: Konva } = await import('konva/lib/Core.js');
    const stage = getStageForContainer(Konva, container);
    selectObject(container, 'r1');
    await waitFor(() => expect(stage.findOne('Transformer').nodes().length).toBe(1));
    const tr = stage.findOne('Transformer');

    // No-op transform (dx=0, dy=0) dispatches 0 commands
    await dragAnchor(canvas, tr, 'bottom-right', 0, 0);
    expect(dispatchCount).toBe(0);

    // Blur cancels active transform and makes late mouseup inert
    const anchor = tr.findOne('.bottom-right');
    let pos = await revealPoint(canvas, () => anchor.getAbsolutePosition());
    await waitFor(() => {
      pos = anchor.getAbsolutePosition();
      if (stage.getIntersection(pos) !== anchor) throw new Error('hit not ready');
    });
    const rect = canvas.getBoundingClientRect();
    const startX = rect.left + pos.x;
    const startY = rect.top + pos.y;
    act(() => {
      canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: startX, clientY: startY }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: startX + 30, clientY: startY + 20 }));
    });
    expect(tr.isTransforming()).toBe(true);
    act(() => { window.dispatchEvent(new Event('blur')); });
    expect(tr.isTransforming()).toBe(false);
    act(() => { window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: startX + 30, clientY: startY + 20 })); });
    expect(dispatchCount).toBe(0);

    // pointercancel on stage content cancels active transform
    pos = await revealPoint(canvas, () => tr.findOne('.bottom-right').getAbsolutePosition());
    await waitFor(() => {
      pos = tr.findOne('.bottom-right').getAbsolutePosition();
      if (stage.getIntersection(pos) !== tr.findOne('.bottom-right')) throw new Error('hit not ready');
    });
    act(() => {
      canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: rect.left + pos.x, clientY: rect.top + pos.y }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: rect.left + pos.x + 25, clientY: rect.top + pos.y + 15 }));
    });
    expect(tr.isTransforming()).toBe(true);
    act(() => { stage.content.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, clientX: rect.left + pos.x + 25, clientY: rect.top + pos.y + 15 })); });
    expect(tr.isTransforming()).toBe(false);
    act(() => { window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: rect.left + pos.x + 25, clientY: rect.top + pos.y + 15 })); });
    expect(dispatchCount).toBe(0);

    // Selection change mid-transform cancels active transform
    pos = await revealPoint(canvas, () => tr.findOne('.bottom-right').getAbsolutePosition());
    await waitFor(() => {
      pos = tr.findOne('.bottom-right').getAbsolutePosition();
      if (stage.getIntersection(pos) !== tr.findOne('.bottom-right')) throw new Error('hit not ready');
    });
    act(() => {
      canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: rect.left + pos.x, clientY: rect.top + pos.y }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: rect.left + pos.x + 25, clientY: rect.top + pos.y + 15 }));
    });
    expect(tr.isTransforming()).toBe(true);
    selectObject(container, 'r2');
    await waitFor(() => expect(tr.nodes()[0]?.name()).toBe('r2'));
    expect(tr.isTransforming()).toBe(false);
    expect(dispatchCount).toBe(0);
    expect(screen.queryAllByRole('alert')).toEqual([]);
    expect(stage.findOne('.r1').width()).toBeCloseTo(200 * PT / 9525, 2);
    expect(stage.findOne('.r1').height()).toBeCloseTo(100 * PT / 9525, 2);

    // Stale snapshot mutation mid-transform cancels and reports error
    pos = await revealPoint(canvas, () => tr.findOne('.bottom-right').getAbsolutePosition());
    await waitFor(() => {
      pos = tr.findOne('.bottom-right').getAbsolutePosition();
      if (stage.getIntersection(pos) !== tr.findOne('.bottom-right')) throw new Error('hit not ready');
    });
    act(() => {
      canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: rect.left + pos.x, clientY: rect.top + pos.y }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: rect.left + pos.x + 25, clientY: rect.top + pos.y + 15 }));
    });
    act(() => {
      baseEditor.dispatch('presentation.setGeometry', {
        slideId: 's1', objectId: 'r2', geometry: { x: 420 * PT, y: 100 * PT, width: 120 * PT, height: 80 * PT, rotation: 0 },
      });
    });
    expect(tr.isTransforming()).toBe(false);
    expect(screen.getAllByRole('alert').map(el => el.textContent)).toEqual(['Transform could not be applied.']);
  });

  it('produces identical integer EMU geometry at DPR 2 as at DPR 1', async () => {
    const { default: Konva } = await import('konva/lib/Core.js');
    const runAtDpr = async (dpr) => {
      const prevPixelRatio = Konva.pixelRatio;
      const originalDescriptor = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
      Konva.pixelRatio = dpr;
      Object.defineProperty(window, 'devicePixelRatio', {
        configurable: true,
        value: dpr,
      });
      try {
        const editor = makeEditor([makeRect('r1', 100, 100, 200, 100)]);
        const { container, unmount } = render(
          <EditorProvider editor={editor}>
            <PresentationEditor surface="konva" />
          </EditorProvider>,
        );
        try {
          const canvas = await waitForKonvaCanvas(container, sceneForEditor(editor));
          const stage = getStageForContainer(Konva, container);
          const backingWidth = canvas.width;
          const cssWidth = canvas.getBoundingClientRect().width;
          expect(backingWidth).toBe(Math.round(cssWidth * dpr));
          selectObject(container, 'r1');
          await waitFor(() => expect(stage.findOne('Transformer').nodes().length).toBe(1));
          const tr = stage.findOne('Transformer');
          await dragAnchor(canvas, tr, 'bottom-right', 48, 24);
          await waitFor(() => expect(editor.getSnapshot().revision).toBe(1));
          const geom = editor.getSnapshot().document.slides[0].objects[0].geometry;
          expect(Object.values(geom).every(Number.isSafeInteger)).toBe(true);
          return { geom, backingWidth, cssWidth };
        } finally {
          unmount();
        }
      } finally {
        Konva.pixelRatio = prevPixelRatio;
        if (originalDescriptor) {
          Object.defineProperty(window, 'devicePixelRatio', originalDescriptor);
        } else {
          delete window.devicePixelRatio;
        }
      }
    };

    const dpr1 = await runAtDpr(1);
    const dpr2 = await runAtDpr(2);
    expect(dpr2.backingWidth).toBe(dpr1.backingWidth * 2);
    expect(dpr2.geom).toEqual(dpr1.geom);
    expect(dpr2.geom.width).toBeGreaterThan(200 * PT);
    expect(dpr2.geom.height).toBeGreaterThan(100 * PT);
  });

  it('cancels active transform on any embedding CSS transform change (including supported scale-to-scale)', async () => {
    const baseEditor = makeEditor([makeRect('r1', 100, 100, 200, 100)]);
    let dispatchCount = 0;
    const editor = {
      ...baseEditor,
      dispatch: (...args) => { dispatchCount += 1; return baseEditor.dispatch(...args); },
    };
    const { container, rerender } = render(
      <div style={{ transform: 'scale(1)' }}>
        <EditorProvider editor={editor}>
          <PresentationEditor surface="konva" />
        </EditorProvider>
      </div>,
    );
    const canvas = await waitForKonvaCanvas(container, sceneForEditor(editor));
    const { default: Konva } = await import('konva/lib/Core.js');
    const stage = getStageForContainer(Konva, container);
    selectObject(container, 'r1');
    await waitFor(() => expect(stage.findOne('Transformer').nodes().length).toBe(1));
    const tr = stage.findOne('Transformer');

    let pos = await revealPoint(canvas, () => tr.findOne('.bottom-right').getAbsolutePosition());
    await waitFor(() => {
      const anchor = tr.findOne('.bottom-right');
      pos = anchor.getAbsolutePosition();
      if (stage.getIntersection(pos) !== anchor) throw new Error('hit not ready');
    });
    const rect = canvas.getBoundingClientRect();
    act(() => {
      canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: rect.left + pos.x, clientY: rect.top + pos.y }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: rect.left + pos.x + 30, clientY: rect.top + pos.y + 20 }));
    });
    expect(tr.isTransforming()).toBe(true);

    rerender(
      <div style={{ transform: 'scale(1.25)' }}>
        <EditorProvider editor={editor}>
          <PresentationEditor surface="konva" />
        </EditorProvider>
      </div>,
    );
    await waitFor(() => expect(tr.isTransforming()).toBe(false));
    act(() => {
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: rect.left + pos.x + 30, clientY: rect.top + pos.y + 20 }));
    });
    expect(dispatchCount).toBe(0);
  });

  it('resets Konva node rotation to 0 (not 360) when committing an absent-rotation resize', async () => {
    const rectWithoutRotation = makeRect('r1', 100, 100, 200, 100);
    delete rectWithoutRotation.geometry.rotation;
    const editor = makeEditor([rectWithoutRotation]);
    const { container } = render(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" />
      </EditorProvider>,
    );
    const canvas = await waitForKonvaCanvas(container, sceneForEditor(editor));
    const { default: Konva } = await import('konva/lib/Core.js');
    const stage = getStageForContainer(Konva, container);
    selectObject(container, 'r1');
    await waitFor(() => expect(stage.findOne('Transformer').nodes().length).toBe(1));
    const tr = stage.findOne('Transformer');
    const node = stage.findOne('.r1');

    let pos = await revealPoint(canvas, () => tr.findOne('.bottom-right').getAbsolutePosition());
    await waitFor(() => {
      const anchor = tr.findOne('.bottom-right');
      pos = anchor.getAbsolutePosition();
      if (stage.getIntersection(pos) !== anchor) throw new Error('hit not ready');
    });
    const rect = canvas.getBoundingClientRect();
    act(() => {
      canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: rect.left + pos.x, clientY: rect.top + pos.y }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: rect.left + pos.x + 30, clientY: rect.top + pos.y + 20 }));
      node.rotation(360);
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: rect.left + pos.x + 30, clientY: rect.top + pos.y + 20 }));
    });
    await waitFor(() => expect(editor.getSnapshot().revision).toBe(1));
    expect('rotation' in editor.getSnapshot().document.slides[0].objects[0].geometry).toBe(false);
    expect(node.rotation()).toBe(0);
  });

  it('preserves exact 33.3333deg rotation on handle click (0 commands) and resize, refuses concurrent drag+transform, and ignores Delete during transform', async () => {
    const baseEditor = makeEditor([makeRect('r1', 100, 100, 200, 100, 33.3333)]);
    let dispatchCount = 0;
    const editor = {
      ...baseEditor,
      dispatch: (...args) => { dispatchCount += 1; return baseEditor.dispatch(...args); },
    };
    const { container } = render(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" />
      </EditorProvider>,
    );
    const canvas = await waitForKonvaCanvas(container, sceneForEditor(editor));
    const { default: Konva } = await import('konva/lib/Core.js');
    const stage = getStageForContainer(Konva, container);
    selectObject(container, 'r1');
    await waitFor(() => expect(stage.findOne('Transformer').nodes().length).toBe(1));
    const tr = stage.findOne('Transformer');
    const node = stage.findOne('.r1');

    // 1. Handle press+release (no movement) on 33.3333deg object dispatches 0 commands
    await dragAnchor(canvas, tr, 'bottom-right', 0, 0);
    expect(dispatchCount).toBe(0);
    expect(editor.getSnapshot().document.slides[0].objects[0].geometry.rotation).toBe(33.3333);

    // 2. Resize on 33.3333deg object preserves exact 33.3333 rotation
    await dragAnchor(canvas, tr, 'bottom-right', 30, 15);
    await waitFor(() => expect(editor.getSnapshot().revision).toBe(1));
    expect(editor.getSnapshot().document.slides[0].objects[0].geometry.rotation).toBe(33.3333);

    // 3. Delete / Backspace ignored during active transform
    let pos = await revealPoint(canvas, () => tr.findOne('.bottom-right').getAbsolutePosition());
    await waitFor(() => {
      pos = tr.findOne('.bottom-right').getAbsolutePosition();
      if (stage.getIntersection(pos) !== tr.findOne('.bottom-right')) throw new Error('hit not ready');
    });
    const rect = canvas.getBoundingClientRect();
    act(() => {
      canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: rect.left + pos.x, clientY: rect.top + pos.y }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: rect.left + pos.x + 20, clientY: rect.top + pos.y + 10 }));
    });
    expect(tr.isTransforming()).toBe(true);
    const editorRoot = container.querySelector('section');
    act(() => {
      editorRoot.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
      editorRoot.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
    });
    expect(editor.getSnapshot().document.slides[0].objects).toHaveLength(1);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: rect.left + pos.x + 20, clientY: rect.top + pos.y + 10 }));
    });
    expect(tr.isTransforming()).toBe(false);

    // 4. Concurrent drag + transform: real anchor mousedown while dragging runs re-entrant stopTransform and must NOT discard the drag
    const nodePos = node.getAbsolutePosition();
    const startX = editor.getSnapshot().document.slides[0].objects[0].geometry.x;
    const revBeforeDrag = editor.getSnapshot().revision;
    act(() => {
      canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: rect.left + nodePos.x, clientY: rect.top + nodePos.y }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: rect.left + nodePos.x + 40, clientY: rect.top + nodePos.y }));
    });
    expect(node.isDragging()).toBe(true);
    const anchor = tr.findOne('.bottom-right');
    act(() => {
      anchor.fire('mousedown', {
        evt: new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: rect.left + anchor.getAbsolutePosition().x, clientY: rect.top + anchor.getAbsolutePosition().y }),
      });
    });
    expect(tr.isTransforming()).toBe(false);
    act(() => {
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: rect.left + nodePos.x + 40, clientY: rect.top + nodePos.y }));
    });
    await waitFor(() => expect(editor.getSnapshot().revision).toBe(revBeforeDrag + 1));
    expect(editor.getSnapshot().document.slides[0].objects[0].geometry.x).toBeGreaterThan(startX);
    expect(screen.queryAllByRole('alert')).toEqual([]);
  });

  it('preserves sub-1pt (10000 EMU) height on handle click, rotation, and width-only resize', async () => {
    const sub1ptRect = makeRect('r1', 100, 100, 200, 1, 0);
    sub1ptRect.geometry.height = 10000;
    const baseEditor = makeEditor([sub1ptRect]);
    let dispatchCount = 0;
    const editor = {
      ...baseEditor,
      dispatch: (...args) => { dispatchCount += 1; return baseEditor.dispatch(...args); },
    };
    const { container } = render(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" />
      </EditorProvider>,
    );
    const canvas = await waitForKonvaCanvas(container, sceneForEditor(editor));
    const { default: Konva } = await import('konva/lib/Core.js');
    const stage = getStageForContainer(Konva, container);
    fireEvent.click(within(container).getByRole('tab', { name: 'View' }));
    const zoomInput = within(container).getByLabelText(/Zoom/i);
    fireEvent.change(zoomInput, { target: { value: '200' } });
    fireEvent.blur(zoomInput);
    const expectedLayout = expectedStageLayout(container, { width: 16, height: 9 }, 200, true);
    await waitFor(() => expect(Math.round(stage.width())).toBe(expectedLayout.stageWidth));

    selectObject(container, 'r1');
    await waitFor(() => expect(stage.findOne('Transformer').nodes().length).toBe(1));
    const tr = stage.findOne('Transformer');
    const startY = editor.getSnapshot().document.slides[0].objects[0].geometry.y;

    // 1. Handle press+release -> 0 commands
    await dragAnchor(canvas, tr, 'bottom-right', 0, 0);
    expect(dispatchCount).toBe(0);
    expect(editor.getSnapshot().document.slides[0].objects[0].geometry.height).toBe(10000);

    // 2. Rotate -> rotation-only commit with height=10000 and y unchanged
    await dragAnchor(canvas, tr, 'rotater', 38, 10);
    await waitFor(() => expect(editor.getSnapshot().revision).toBe(1));
    const afterRotate = editor.getSnapshot().document.slides[0].objects[0].geometry;
    expect(afterRotate.height).toBe(10000);
    expect(afterRotate.y).toBe(startY);
    expect(afterRotate.rotation).not.toBe(0);

    // 3. Undo rotation back to 0deg, then width-only resize keeps height=10000
    act(() => {
      editor.undo();
    });
    await waitFor(() => expect(editor.getSnapshot().document.slides[0].objects[0].geometry.rotation).toBe(0));
    await dragAnchor(canvas, tr, 'bottom-right', 40, 0);
    await waitFor(() => expect(editor.getSnapshot().revision).toBe(3));
    const afterWidth = editor.getSnapshot().document.slides[0].objects[0].geometry;
    expect(afterWidth.height).toBe(10000);
    expect(afterWidth.width).toBeGreaterThan(200 * PT);
  });

  it('ignores keyboard shortcuts during plain move drag, supports click-and-drag on unselected object, and preserves rest pixel parity', async () => {
    const editor = makeEditor([makeRect('r1', 100, 100, 160, 80), makeRect('r2', 350, 100, 160, 80)]);
    const { container } = render(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" />
      </EditorProvider>,
    );
    const canvas = await waitForKonvaCanvas(container, sceneForEditor(editor));
    const { default: Konva } = await import('konva/lib/Core.js');
    const stage = getStageForContainer(Konva, container);
    const r1Node = stage.findOne('.r1');
    const r2Node = stage.findOne('.r2');
    const rect = canvas.getBoundingClientRect();

    // 1. Click-and-drag an UNSELECTED object (r2) in a single gesture
    const r2StartX = editor.getSnapshot().document.slides[0].objects[1].geometry.x;
    let r2Pos;
    await revealPoint(canvas, () => r2Node.getAbsolutePosition());
    stage.draw();
    const beforePixels = canvas.toDataURL();
    await waitFor(() => {
      r2Pos = r2Node.getAbsolutePosition();
      if (stage.getIntersection(r2Pos) !== r2Node) throw new Error('r2 hit not ready');
    });
    act(() => {
      canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: rect.left + r2Pos.x, clientY: rect.top + r2Pos.y }));
    });
    await waitFor(() => expect(stage.findOne('Transformer').nodes()[0]?.name()).toBe('r2'));
    act(() => {
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: rect.left + r2Pos.x + 30, clientY: rect.top + r2Pos.y }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: rect.left + r2Pos.x + 30, clientY: rect.top + r2Pos.y }));
    });
    await waitFor(() => expect(editor.getSnapshot().revision).toBe(1));
    expect(editor.getSnapshot().document.slides[0].objects[1].geometry.x).toBeGreaterThan(r2StartX);

    // Undo back to rest and check pixel parity
    act(() => {
      editor.undo();
    });
    await waitFor(() => expect(editor.getSnapshot().revision).toBe(2));
    expect(editor.getSnapshot().document.slides[0].objects[1].geometry.x).toBe(r2StartX);
    stage.draw();
    await expectCanvasPixelsMatch(canvas, beforePixels);
    expect(stage.getLayers().length).toBe(2);

    // 2. Plain move drag on r1 ignores ArrowRight, Delete, Backspace, Ctrl+Z
    selectObject(container, 'r1');
    await waitFor(() => expect(stage.findOne('Transformer').nodes().length).toBe(1));
    await revealPoint(canvas, () => r1Node.getAbsolutePosition());
    stage.draw();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const selectedPixels = canvas.toDataURL();
    const r1StartX = editor.getSnapshot().document.slides[0].objects[0].geometry.x;
    const r1Pos = r1Node.getAbsolutePosition();
    act(() => {
      canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: rect.left + r1Pos.x, clientY: rect.top + r1Pos.y }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: rect.left + r1Pos.x + 25, clientY: rect.top + r1Pos.y }));
    });
    expect(r1Node.isDragging()).toBe(true);
    const canvasSection = container.querySelector('.stagecraft-presentation-canvas');
    fireEvent.keyDown(canvasSection, { key: 'ArrowRight' });
    fireEvent.keyDown(canvasSection, { key: 'Delete' });
    fireEvent.keyDown(canvasSection, { key: 'Backspace' });
    fireEvent.keyDown(canvasSection, { key: 'z', ctrlKey: true });
    expect(editor.getSnapshot().document.slides[0].objects).toHaveLength(2);
    expect(editor.getSnapshot().revision).toBe(2);

    // Escape cancels move drag cleanly and restores exact rest pixels
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: rect.left + r1Pos.x + 25, clientY: rect.top + r1Pos.y }));
    });
    expect(r1Node.isDragging()).toBe(false);
    expect(editor.getSnapshot().revision).toBe(2);
    expect(editor.getSnapshot().document.slides[0].objects[0].geometry.x).toBe(r1StartX);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await expectCanvasPixelsMatch(canvas, selectedPixels);
  });

  it('keeps the canvas viewport height stable when the responsive inspector expands after selection', async () => {
    const editor = makeEditor([makeRect('r1'), makeRect('r2', 350, 100, 160, 80)]);
    const { container } = render(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" />
      </EditorProvider>,
    );
    await waitForKonvaCanvas(container, sceneForEditor(editor));
    const workspace = container.querySelector('.stagecraft-presentation-workspace');
    const viewport = container.querySelector('.stagecraft-konva-scroll-viewport');
    const attributes = container.querySelector('.stagecraft-presentation-attributes');
    expect(window.matchMedia('(max-width:800px)').matches).toBe(true);
    expect(getComputedStyle(workspace).flexWrap).toBe('wrap');
    const initialViewportHeight = viewport.clientHeight;
    const initialInspectorHeight = attributes.getBoundingClientRect().height;

    selectObject(container, 'r2');
    await waitFor(() => expect(container.querySelector('button[aria-label="Select object r2"]')).toHaveAttribute('aria-pressed', 'true'));
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

    expect(attributes.getBoundingClientRect().height).toBeGreaterThan(initialInspectorHeight);
    expect(viewport.clientHeight).toBe(initialViewportHeight);
  });

  it('does not leave a stale selection frame ghost at the start position during drag', async () => {
    const editor = makeEditor([], {
      slides: [{
        id: 's1',
        background: { type: 'solid', color: '#ffffff' },
        objects: [{ ...makeRect('ghost-target', 100, 100, 150, 100), fill: '#ffffff' }],
        extensions: { stagecraftAuthored: true },
      }],
    });
    const { container } = render(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" />
      </EditorProvider>,
    );
    const canvas = await waitForKonvaCanvas(container, sceneForEditor(editor));
    const { default: Konva } = await import('konva/lib/Core.js');
    const stage = getStageForContainer(Konva, container);
    const shapeNode = stage.findOne('.ghost-target');
    const rect = canvas.getBoundingClientRect();

    selectObject(container, 'ghost-target');
    await waitFor(() => expect(stage.findOne('Transformer').nodes().length).toBe(1));

    let pos = await revealPoint(canvas, () => shapeNode.getAbsolutePosition());
    await waitFor(() => {
      pos = shapeNode.getAbsolutePosition();
      if (stage.getIntersection(pos) !== shapeNode) throw new Error('ghost-target hit not ready');
    });

    // Overlay (Layer 1) points on the start frame's perimeter, at 25%/75% of each edge to
    // stay clear of the corner and mid-edge anchors. The drag moves the frame off them.
    const scale = stage.scaleX();
    const ratio = stage.getLayers()[0].getCanvas().getPixelRatio();
    const x0 = 100 * PT / PX;
    const y0 = 100 * PT / PX;
    const w = 150 * PT / PX;
    const h = 100 * PT / PX;

    const samplePoints = [
      { x: x0 + w * 0.25, y: y0 },        // top edge, quarter
      { x: x0 + w * 0.75, y: y0 },        // top edge, three-quarters
      { x: x0 + w * 0.25, y: y0 + h },     // bottom edge, quarter
      { x: x0 + w * 0.75, y: y0 + h },     // bottom edge, three-quarters
      { x: x0, y: y0 + h * 0.25 },        // left edge, quarter
      { x: x0, y: y0 + h * 0.75 },        // left edge, three-quarters
      { x: x0 + w, y: y0 + h * 0.25 },    // right edge, quarter
      { x: x0 + w, y: y0 + h * 0.75 },    // right edge, three-quarters
    ];

    act(() => {
      canvas.dispatchEvent(new MouseEvent('mousedown', {
        bubbles: true, cancelable: true, button: 0, buttons: 1,
        clientX: rect.left + pos.x, clientY: rect.top + pos.y,
      }));
      window.dispatchEvent(new MouseEvent('mousemove', {
        bubbles: true, cancelable: true, buttons: 1,
        clientX: rect.left + pos.x + 80, clientY: rect.top + pos.y + 40,
      }));
    });
    expect(shapeNode.isDragging()).toBe(true);

    stage.draw();
    const layer1Canvas = stage.getLayers()[1].getCanvas()._canvas;
    const ctx1 = layer1Canvas.getContext('2d');
    for (const pt of samplePoints) {
      const px = Math.round(pt.x * scale * ratio);
      const py = Math.round(pt.y * scale * ratio);
      const pixel = [...ctx1.getImageData(px, py, 1, 1).data];
      expect(pixel[3]).toBe(0);
    }

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
    });
  });

  it('renders blue outline at rest only when selection is read-only or non-movable, and exactly one Transformer border when movable', async () => {
    // 1. Movable selection: Layer 1 has Transformer border, but no static Rect
    const movableEditor = makeEditor([makeRect('m1', 100, 100, 150, 100)]);
    const { container: c1, unmount: u1 } = render(
      <EditorProvider editor={movableEditor}>
        <PresentationEditor surface="konva" />
      </EditorProvider>,
    );
    try {
      await waitForKonvaCanvas(c1, sceneForEditor(movableEditor));
      const { default: Konva } = await import('konva/lib/Core.js');
      const stage1 = getStageForContainer(Konva, c1);
      selectObject(c1, 'm1');
      await waitFor(() => expect(stage1.findOne('Transformer').nodes().length).toBe(1));
      const tr = stage1.findOne('Transformer');
      expect(stage1.scaleX()).not.toBe(1);
      const layer1 = stage1.getLayers()[1];
      // Transformer is in Layer 1; standalone static selection Rect is NOT rendered
      const staticOutline = layer1.findOne('.selection-outline');
      expect(staticOutline).toBeFalsy();
      expect(tr.nodes()).toHaveLength(1);

      // The Transformer draws in absolute (CSS px) coordinates: 2 CSS px at any zoom.
      const edge = paintedLeftEdge(layer1, tr.findOne('.back'));
      expect(edge.solid).toHaveLength(2 * edge.ratio);
      expect(edge.solid.every(isSelectionBlue)).toBe(true);
    } finally {
      u1();
    }

    // 2. Read-only selection: Transformer is not attached, but static selection Rect IS rendered
    const readOnlyEditor = makeEditor([makeRect('ro1', 100, 100, 150, 100)]);
    const { container: c2, unmount: u2 } = render(
      <EditorProvider editor={readOnlyEditor}>
        <PresentationEditor surface="konva" readOnly />
      </EditorProvider>,
    );
    try {
      await waitForKonvaCanvas(c2, sceneForEditor(readOnlyEditor));
      const { default: Konva } = await import('konva/lib/Core.js');
      const stage2 = getStageForContainer(Konva, c2);
      selectObject(c2, 'ro1');
      await waitFor(() => {
        const layer1 = stage2.getLayers()[1];
        const staticOutline = layer1.findOne('.selection-outline');
        expect(staticOutline).toBeTruthy();
        expect(staticOutline.stroke()).toBe('#2563eb');
      });
      expect(stage2.findOne('Transformer').nodes()).toHaveLength(0);
      // The outline sits in the scaled layer, so it divides by the stage scale to stay 2 CSS px.
      const layer1 = stage2.getLayers()[1];
      const edge = paintedLeftEdge(layer1, layer1.findOne('.selection-outline'));
      expect(edge.solid).toHaveLength(2 * edge.ratio);
      expect(edge.solid.every(isSelectionBlue)).toBe(true);
    } finally {
      u2();
    }
  });

  it('preserves overflowing static text ink outside frame bounds during a drag of another object', async () => {
    const overflowingText = {
      id: 't1',
      type: 'text',
      geometry: { x: 100 * PT, y: 100 * PT, width: 120 * PT, height: 14 * PT, rotation: 0 },
      bodyLayout: { anchor: 'top', wrap: 'square' },
      extensions: { stagecraftAuthored: true },
      text: {
        paragraphs: [{
          id: 'p1',
          style: { alignment: 'left' },
          runs: [
            { id: 'run1', text: 'Overflow line 1\nOverflow line 2\nOverflow line 3', editable: true, style: { typeface: 'Arial', sz: '2400', color: '#dc2626' }, extensions: { stagecraftAuthored: true } },
          ],
        }],
      },
    };
    const editor = makeEditor([overflowingText, makeRect('r2', 400, 100, 140, 80)]);
    const { container } = render(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" />
      </EditorProvider>,
    );
    const canvas = await waitForKonvaCanvas(container, sceneForEditor(editor));
    const viewport = canvas.closest('.stagecraft-konva-scroll-viewport');
    Object.assign(viewport.style, { position: 'fixed', top: '0', left: '0', width: '700px', height: '300px', flex: 'none' });
    await waitFor(() => {
      const stageViewport = container.querySelector('.stagecraft-konva-stage-viewport');
      if (Math.abs(canvas.getBoundingClientRect().width - stageViewport.clientWidth) > 1) throw new Error('Waiting for text overflow test viewport');
    });
    const { default: Konva } = await import('konva/lib/Core.js');
    const stage = getStageForContainer(Konva, container);
    const r2Node = stage.findOne('.r2');
    const rect = canvas.getBoundingClientRect();

    stage.draw();
    const ctx = canvas.getContext('2d');
    // Sample below t1's 14pt frame (y = 100..114pt -> 66.7..76px; sample y = 85..115px)
    const countRedPixelsBelowFrame = () => {
      const img = ctx.getImageData(60, 85, 120, 35).data;
      let count = 0;
      for (let i = 0; i < img.length; i += 4) {
        if (img[i] > 180 && img[i + 1] < 100 && img[i + 2] < 100) count += 1;
      }
      return count;
    };
    expect(countRedPixelsBelowFrame()).toBeGreaterThan(0);

    let r2Pos;
    await revealPoint(canvas, () => r2Node.getAbsolutePosition());
    await waitFor(() => {
      r2Pos = r2Node.getAbsolutePosition();
      if (stage.getIntersection(r2Pos) !== r2Node) throw new Error('r2 hit not ready');
    });
    act(() => {
      canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: rect.left + r2Pos.x, clientY: rect.top + r2Pos.y }));
    });
    await waitFor(() => expect(stage.findOne('Transformer').nodes()[0]?.name()).toBe('r2'));
    act(() => {
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: rect.left + r2Pos.x + 25, clientY: rect.top + r2Pos.y }));
    });
    expect(stage.find('.__konva-static-cache').length).toBeGreaterThan(0);
    stage.draw();
    expect(countRedPixelsBelowFrame()).toBeGreaterThan(0);

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: rect.left + r2Pos.x + 25, clientY: rect.top + r2Pos.y }));
    });
  });

  it('clips static cache to scroll viewport + margin and enforces the 30 MB byte cap at high zoom', async () => {
    const { default: KonvaStage } = await import('./KonvaStage.jsx');
    const { buildCanonicalScene } = await import('@stagecraft/renderer/canonical');
    const { default: Konva } = await import('konva/lib/Core.js');
    const scene = buildCanonicalScene(makeDoc([makeRect('r1', 60, 60, 120, 80), makeRect('r2', 120, 120, 100, 60)]), 's1').scene;
    const onMove = vi.fn(() => true);
    const { container, unmount } = render(
      <div style={{ width: '400px', height: '300px', overflow: 'auto' }}>
        <div className="stagecraft-konva-paper">
          <KonvaStage
            scene={scene}
            revision={0}
            ownerKey={{}}
            policyKey={{}}
            selectionId="r2"
            zoom={400}
            canMove={() => true}
            canRotate={() => true}
            onSelect={() => {}}
            onMove={onMove}
          />
        </div>
      </div>,
    );
    const canvas = await waitForKonvaCanvas(container, scene);
    const stage = getStageForContainer(Konva, container);
    const r2Node = stage.findOne('.r2');
    const rect = canvas.getBoundingClientRect();

    stage.draw();
    let r2Pos;
    await waitFor(() => {
      r2Pos = r2Node.getAbsolutePosition();
      if (stage.getIntersection(r2Pos) !== r2Node) throw new Error('r2 hit not ready');
    });

    act(() => {
      canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: rect.left + r2Pos.x, clientY: rect.top + r2Pos.y }));
    });
    expect(stage.find('.__konva-static-cache')).toHaveLength(0);
    act(() => {
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: rect.left + r2Pos.x + 20, clientY: rect.top + r2Pos.y + 10 }));
    });

    const cacheImgs = stage.find('.__konva-static-cache');
    const totalCacheBytes = cacheImgs.reduce((sum, img) => sum + img.image().width * img.image().height * 4, 0);
    expect(totalCacheBytes).toBeLessThanOrEqual(30 * 1024 * 1024);
    expect(cacheImgs.length).toBeGreaterThan(0);
    expect(cacheImgs[0].image().width).toBeLessThan(3840);
    expect(cacheImgs[0].image().height).toBeLessThan(2160);

    act(() => {
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: rect.left + r2Pos.x + 20, clientY: rect.top + r2Pos.y + 10 }));
    });
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(stage.find('.__konva-static-cache')).toHaveLength(0);
    unmount();

    // Even when slices exceed 30 MB at DPR 1, caching is skipped and drag still commits.
    const prevInnerW = window.innerWidth;
    const prevInnerH = window.innerHeight;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
    const bigScene = buildCanonicalScene(makeDoc([makeRect('r1', 100, 80, 120, 80), makeRect('r2', 110, 85, 100, 60), makeRect('r3', 300, 300, 80, 60)]), 's1').scene;
    const bigMove = vi.fn(() => true);
    const bigRender = render(
      <div className="big-scroll" style={{ position: 'fixed', top: 0, left: 0, width: '1600px', height: '900px', overflow: 'auto' }}>
        <div className="stagecraft-konva-paper">
          <KonvaStage
            scene={bigScene}
            revision={0}
            ownerKey={{}}
            policyKey={{}}
            selectionId="r2"
            zoom={800}
            canMove={() => true}
            canRotate={() => true}
            onSelect={() => {}}
            onMove={bigMove}
          />
        </div>
      </div>,
    );
    try {
      const bigCanvas = await waitForKonvaCanvas(bigRender.container, bigScene);
      const bigScroll = bigRender.container.querySelector('.big-scroll');
      bigScroll.scrollLeft = 900;
      bigScroll.scrollTop = 700;
      const bigStage = getStageForContainer(Konva, bigRender.container);
      const bigR2 = bigStage.findOne('.r2');
      const bigRect = bigCanvas.getBoundingClientRect();
      bigStage.draw();
      let bigPos;
      await waitFor(() => {
        bigPos = bigR2.getAbsolutePosition();
        if (bigStage.getIntersection(bigPos) !== bigR2) throw new Error('big r2 hit not ready');
      });
      act(() => {
        bigCanvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: bigRect.left + bigPos.x, clientY: bigRect.top + bigPos.y }));
        window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: bigRect.left + bigPos.x + 16, clientY: bigRect.top + bigPos.y + 8 }));
      });
      const bigCacheImgs = bigStage.find('.__konva-static-cache');
      expect(bigCacheImgs).toHaveLength(0);
      act(() => {
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: bigRect.left + bigPos.x + 16, clientY: bigRect.top + bigPos.y + 8 }));
      });
      expect(bigMove).toHaveBeenCalledTimes(1);
    } finally {
      bigRender.unmount();
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: prevInnerW });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: prevInnerH });
    }
  });

  it('clears static cache and restores shape visibility when scrolling past capture rect mid-gesture', async () => {
    const { default: KonvaStage } = await import('./KonvaStage.jsx');
    const { buildCanonicalScene } = await import('@stagecraft/renderer/canonical');
    const { default: Konva } = await import('konva/lib/Core.js');
    const scene = buildCanonicalScene(makeDoc([makeRect('r1', 40, 40, 120, 80), makeRect('r2', 80, 60, 100, 60)]), 's1').scene;
    const onMove = vi.fn(() => true);
    const { container } = render(
      <div className="scroll-wrap" style={{ width: '400px', height: '300px', overflow: 'auto' }}>
        <div className="stagecraft-konva-paper">
          <KonvaStage
            scene={scene}
            revision={0}
            ownerKey={{}}
            policyKey={{}}
            selectionId="r2"
            zoom={400}
            canMove={() => true}
            canRotate={() => true}
            onSelect={() => {}}
            onMove={onMove}
          />
        </div>
      </div>,
    );
    const canvas = await waitForKonvaCanvas(container, scene);
    const stage = getStageForContainer(Konva, container);
    const r1Node = stage.findOne('.r1');
    const r2Node = stage.findOne('.r2');
    const rect = canvas.getBoundingClientRect();
    stage.draw();
    let r2Pos;
    await waitFor(() => {
      r2Pos = r2Node.getAbsolutePosition();
      if (stage.getIntersection(r2Pos) !== r2Node) throw new Error('r2 hit not ready');
    });

    act(() => {
      canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: rect.left + r2Pos.x, clientY: rect.top + r2Pos.y }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: rect.left + r2Pos.x + 20, clientY: rect.top + r2Pos.y + 10 }));
    });
    expect(stage.find('.__konva-static-cache').length).toBeGreaterThan(0);
    expect(r1Node.visible()).toBe(false);

    const scrollWrap = container.querySelector('.scroll-wrap');
    act(() => {
      scrollWrap.scrollLeft = 2000;
      scrollWrap.dispatchEvent(new Event('scroll'));
    });
    expect(stage.find('.__konva-static-cache')).toHaveLength(0);
    expect(r1Node.visible()).toBe(true);

    act(() => {
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: rect.left + r2Pos.x + 20, clientY: rect.top + r2Pos.y + 10 }));
    });
    expect(onMove).toHaveBeenCalledTimes(1);
  });

  it('falls back to uncached gesture cleanly when cache capture or layer.add throws', async () => {
    const { default: KonvaStage } = await import('./KonvaStage.jsx');
    const { buildCanonicalScene } = await import('@stagecraft/renderer/canonical');
    const { default: Konva } = await import('konva/lib/Core.js');
    const scene = buildCanonicalScene(makeDoc([makeRect('r1', 60, 60, 120, 80), makeRect('r2', 200, 100, 100, 60), makeRect('r3', 350, 200, 80, 60)]), 's1').scene;
    const onMove = vi.fn(() => true);
    const { container } = render(
      <div className="stagecraft-konva-paper">
        <KonvaStage
          scene={scene}
          revision={0}
          ownerKey={{}}
          policyKey={{}}
          selectionId="r2"
          canMove={() => true}
          canRotate={() => true}
          onSelect={() => {}}
          onMove={onMove}
        />
      </div>,
    );
    const canvas = await waitForKonvaCanvas(container, scene);
    const stage = getStageForContainer(Konva, container);
    const r1Node = stage.findOne('.r1');
    const r2Node = stage.findOne('.r2');
    const r3Node = stage.findOne('.r3');
    const layer = r1Node.getLayer();
    const toCanvasSpy = vi.spyOn(layer, 'toCanvas').mockImplementation(() => {
      throw new Error('synthetic canvas allocation failure');
    });
    const rect = canvas.getBoundingClientRect();
    stage.draw();
    let r2Pos;
    await waitFor(() => {
      r2Pos = r2Node.getAbsolutePosition();
      if (stage.getIntersection(r2Pos) !== r2Node) throw new Error('r2 hit not ready');
    });

    try {
      act(() => {
        canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: rect.left + r2Pos.x, clientY: rect.top + r2Pos.y }));
        window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: rect.left + r2Pos.x + 20, clientY: rect.top + r2Pos.y + 10 }));
      });
      expect(toCanvasSpy).toHaveBeenCalled();
      expect(stage.find('.__konva-static-cache')).toHaveLength(0);
      expect(r1Node.visible()).toBe(true);
      expect(r3Node.visible()).toBe(true);
      act(() => {
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: rect.left + r2Pos.x + 20, clientY: rect.top + r2Pos.y + 10 }));
      });
      expect(onMove).toHaveBeenCalledTimes(1);
    } finally {
      toCanvasSpy.mockRestore();
    }

    // Now let toCanvas succeed (hiding r1 & r3) and make layer.add throw
    const addSpy = vi.spyOn(layer, 'add').mockImplementation(() => {
      throw new Error('synthetic layer.add failure');
    });
    try {
      await waitFor(() => {
        r2Pos = r2Node.getAbsolutePosition();
        if (stage.getIntersection(r2Pos) !== r2Node) throw new Error('r2 hit not ready after first drag');
      });
      act(() => {
        canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: rect.left + r2Pos.x, clientY: rect.top + r2Pos.y }));
        window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: rect.left + r2Pos.x + 20, clientY: rect.top + r2Pos.y + 10 }));
      });
      expect(addSpy).toHaveBeenCalled();
      expect(stage.find('.__konva-static-cache')).toHaveLength(0);
      expect(r1Node.visible()).toBe(true);
      expect(r3Node.visible()).toBe(true);
      act(() => {
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: rect.left + r2Pos.x + 20, clientY: rect.top + r2Pos.y + 10 }));
      });
      expect(onMove).toHaveBeenCalledTimes(2);
    } finally {
      addSpy.mockRestore();
    }
  });

  it('does not end an active transform gesture when a rejected drag fires dragend on another shape', async () => {
    const editor = makeEditor([makeRect('r1', 60, 60, 120, 80), makeRect('r2', 260, 100, 120, 80)]);
    const { container } = render(
      <EditorProvider editor={editor}>
        <PresentationEditor surface="konva" />
      </EditorProvider>,
    );
    const canvas = await waitForKonvaCanvas(container, sceneForEditor(editor));
    selectObject(container, 'r2');
    const { default: Konva } = await import('konva/lib/Core.js');
    const stage = getStageForContainer(Konva, container);
    const tr = stage.findOne('Transformer');
    await waitFor(() => expect(tr.nodes()[0]?.name()).toBe('r2'));
    const br = tr.findOne('.bottom-right');
    const r1Node = stage.findOne('.r1');
    await revealPoint(canvas, () => br.getAbsolutePosition());
    const rect = canvas.getBoundingClientRect();
    stage.draw();
    const brPos = br.getAbsolutePosition();

    act(() => {
      canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: rect.left + brPos.x, clientY: rect.top + brPos.y }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: rect.left + brPos.x + 30, clientY: rect.top + brPos.y + 20 }));
    });
    expect(stage.find('.__konva-static-cache').length).toBeGreaterThan(0);

    // Simulate a concurrent dragstart on r1 that is rejected via stopDrag() -> synchronous dragend
    act(() => {
      r1Node.fire('dragstart', { evt: { buttons: 1 } });
      r1Node.fire('dragend', { evt: { buttons: 1 } });
    });
    expect(stage.find('.__konva-static-cache').length).toBeGreaterThan(0);

    // Keyboard guard must still be active for the ongoing transform
    const xBefore = editor.getSnapshot().document.slides[0].objects[1].geometry.x;
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    });
    expect(editor.getSnapshot().document.slides[0].objects[1].geometry.x).toBe(xBefore);

    act(() => {
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: rect.left + brPos.x + 30, clientY: rect.top + brPos.y + 20 }));
    });
    expect(editor.getSnapshot().document.slides[0].objects[1].geometry.width).toBeGreaterThan(120 * PT);
  });

  it('snaps fractional DPR (1.5) cache placement cleanly even for odd capture rects', async () => {
    const { default: Konva } = await import('konva/lib/Core.js');
    const prevKonvaRatio = Konva.pixelRatio;
    Konva.pixelRatio = 1.5;
    try {
      const { default: KonvaStage } = await import('./KonvaStage.jsx');
      const { buildCanonicalScene } = await import('@stagecraft/renderer/canonical');
      const scene = buildCanonicalScene(makeDoc([makeRect('r1', 60, 60, 120, 80), makeRect('r2', 120, 100, 100, 60)]), 's1').scene;
      const onMove = vi.fn(() => true);
      // 101x81 viewport scrolled to (150, 120) -> rawX=49, rawY=39, rawWidth=303, rawHeight=243 (all odd -> *1.5 non-integer without snap)
      const { container } = render(
        <div className="odd-scroll" style={{ position: 'fixed', top: 0, left: 0, width: '101px', height: '81px', overflow: 'auto' }}>
          <div className="stagecraft-konva-paper">
            <KonvaStage
              scene={scene}
              revision={0}
              ownerKey={{}}
              policyKey={{}}
              selectionId="r2"
              canMove={() => true}
              canRotate={() => true}
              onSelect={() => {}}
              onMove={onMove}
            />
          </div>
        </div>,
      );
      const canvas = await waitForKonvaCanvas(container, scene);
      const oddScroll = container.querySelector('.odd-scroll');
      oddScroll.scrollLeft = 150;
      oddScroll.scrollTop = 120;
      const stage = getStageForContainer(Konva, container);
      const r2Node = stage.findOne('.r2');
      const rect = canvas.getBoundingClientRect();
      stage.draw();
      let r2Pos;
      await waitFor(() => {
        r2Pos = r2Node.getAbsolutePosition();
        if (stage.getIntersection(r2Pos) !== r2Node) throw new Error('r2 hit not ready');
      });
      act(() => {
        canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: rect.left + r2Pos.x, clientY: rect.top + r2Pos.y }));
        window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: rect.left + r2Pos.x + 20, clientY: rect.top + r2Pos.y + 10 }));
      });
      const cacheImgs = stage.find('.__konva-static-cache');
      expect(cacheImgs.length).toBeGreaterThan(0);
      const imgCanvas = cacheImgs[0].image();
      expect(Number.isInteger(imgCanvas.width)).toBe(true);
      expect(Number.isInteger(imgCanvas.height)).toBe(true);
      const devX = cacheImgs[0].x() * stage.scaleX() * 1.5;
      const devY = cacheImgs[0].y() * stage.scaleY() * 1.5;
      expect(Math.abs(devX - Math.round(devX))).toBeLessThan(1e-6);
      expect(Math.abs(devY - Math.round(devY))).toBeLessThan(1e-6);
      expect(cacheImgs[0].width() * stage.scaleX()).toBeCloseTo(imgCanvas.width / 1.5, 5);
      expect(cacheImgs[0].height() * stage.scaleY()).toBeCloseTo(imgCanvas.height / 1.5, 5);
      act(() => {
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: rect.left + r2Pos.x + 20, clientY: rect.top + r2Pos.y + 10 }));
      });
      expect(onMove).toHaveBeenCalledTimes(1);
    } finally {
      Konva.pixelRatio = prevKonvaRatio;
    }
  });

  it('keeps z-order when the above slice is larger and the active node overlaps both slices', async () => {
    await assertReducedSliceZOrder('above');
  });

  it('keeps z-order when the below slice is larger and the active node overlaps both slices', async () => {
    await assertReducedSliceZOrder('below');
  });

  it('prewarms the static cache on primary pointerdown and discards it on a click without drag', async () => {
    const view = await mountPointerCacheStage();
    try {
      const before = view.pixelBytes();
      act(() => { view.canvas.dispatchEvent(view.pointer('pointerdown')); });
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(1);
      expect(view.pixelBytes()).toEqual(before);
      expect(view.activeNode.visible()).toBe(true);

      act(() => { window.dispatchEvent(view.pointer('pointerup')); });
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(0);
      expect(view.activeNode.visible()).toBe(true);
      expect(view.pixelBytes()).toEqual(before);
    } finally {
      view.unmount();
    }
  });

  it('re-arms a repeated prewarm for the new pointerId and restores hit targets', async () => {
    const view = await mountPointerCacheStage();
    try {
      act(() => { view.canvas.dispatchEvent(view.pointer('pointerdown', undefined, undefined, { pointerId: 1 })); });
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(1);
      act(() => { view.canvas.dispatchEvent(view.pointer('pointerdown', undefined, undefined, { pointerId: 2 })); });
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(1);
      act(() => { window.dispatchEvent(view.pointer('pointerup', undefined, undefined, { pointerId: 2 })); });
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(0);
      expect(view.stage.findOne('.static').visible()).toBe(true);
      const staticNode = view.stage.findOne('.static');
      expect(view.stage.getIntersection(staticNode.getAbsolutePosition())).toBe(staticNode);
    } finally {
      view.unmount();
    }
  });

  it('discards a prewarm when selection changes to another node without changing the scene pixels', async () => {
    const view = await mountPointerCacheStage();
    try {
      const before = view.pixelBytes();
      act(() => { view.canvas.dispatchEvent(view.pointer('pointerdown')); });
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(1);
      view.rerender(
        <div className="stagecraft-konva-paper">
          <view.KonvaStage {...view.props} selectionId="static" />
        </div>,
      );
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(0);
      expect(view.activeNode.visible()).toBe(true);
      expect(view.pixelBytes()).toEqual(before);
    } finally {
      view.unmount();
    }
  });

  it('does not prewarm a read-only stage or call toCanvas', async () => {
    const view = await mountPointerCacheStage({ readOnly: true });
    const toCanvas = vi.spyOn(view.layer, 'toCanvas');
    try {
      act(() => { view.canvas.dispatchEvent(view.pointer('pointerdown')); });
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(0);
      expect(toCanvas).not.toHaveBeenCalled();
    } finally {
      view.unmount();
    }
  });

  it('prewarms from a selected Transformer anchor pointerdown', async () => {
    const view = await mountPointerCacheStage();
    try {
      const transformer = view.stage.findOne('Transformer');
      await waitFor(() => expect(transformer.findOne('.top-left')).toBeTruthy());
      const anchor = transformer.findOne('.top-left');
      const position = anchor.getAbsolutePosition();
      await waitFor(() => expect(view.stage.getIntersection(position)).toBe(anchor));
      act(() => { view.canvas.dispatchEvent(view.pointer('pointerdown', position.x, position.y)); });
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(1);
      act(() => { window.dispatchEvent(view.pointer('pointerup', position.x, position.y)); });
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(0);
    } finally {
      view.unmount();
    }
  });

  it('prewarms from the rotater anchor only when isRotatable and skips when canRotate is false', async () => {
    const view = await mountPointerCacheStage({ canRotate: () => false });
    try {
      const transformer = view.stage.findOne('Transformer');
      expect(transformer.rotateEnabled()).toBe(false);
      const rotater = transformer.findOne('.rotater');
      expect(rotater).toBeTruthy();
      act(() => {
        view.stage.fire('pointerdown', {
          evt: { button: 0, buttons: 1, isPrimary: true, pointerId: 444 },
          target: rotater,
        });
      });
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(0);
    } finally {
      view.unmount();
    }

    const rotatable = await mountPointerCacheStage({ canRotate: () => true });
    try {
      const transformer = rotatable.stage.findOne('Transformer');
      expect(transformer.rotateEnabled()).toBe(true);
      act(() => {
        rotatable.stage.fire('pointerdown', {
          evt: { button: 0, buttons: 1, isPrimary: true, pointerId: 445 },
          target: transformer.findOne('.rotater'),
        });
      });
      expect(rotatable.stage.find('.__konva-static-cache')).toHaveLength(1);
    } finally {
      rotatable.unmount();
    }
  });

  it('promotes a prewarm when pointerup reaches an already-started gesture before dragmove', async () => {
    const view = await mountPointerCacheStage();
    try {
      act(() => { view.canvas.dispatchEvent(view.pointer('pointerdown')); });
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(1);
      act(() => { view.activeNode.fire('dragstart', { evt: { button: 0, buttons: 1 } }); });
      act(() => { window.dispatchEvent(view.pointer('pointerup')); });
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(1);
      act(() => { window.dispatchEvent(view.pointer('pointercancel')); });
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(1);
      act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(0);
    } finally {
      view.unmount();
    }
  });

  it('still selects an unselected node on a click without starting a drag', async () => {
    const onSelect = vi.fn();
    const view = await mountPointerCacheStage({ selectionId: null, onSelect });
    try {
      const rect = view.canvas.getBoundingClientRect();
      const point = view.activeNode.getAbsolutePosition();
      act(() => {
        view.canvas.dispatchEvent(view.pointer('pointerdown'));
        view.canvas.dispatchEvent(new MouseEvent('mousedown', {
          bubbles: true, cancelable: true, button: 0, buttons: 1,
          clientX: rect.left + point.x, clientY: rect.top + point.y,
        }));
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
        window.dispatchEvent(view.pointer('pointerup'));
      });
      expect(onSelect).toHaveBeenCalledWith('active');
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(0);
    } finally {
      view.unmount();
    }
  });

  it('keeps the press snapshot for an already-selected node and does not recapture on the first move', async () => {
    const onMove = vi.fn(() => true);
    const view = await mountPointerCacheStage({ selectionId: 'active', onMove });
    const toCanvas = vi.spyOn(view.layer, 'toCanvas');
    try {
      const rect = view.canvas.getBoundingClientRect();
      const point = view.activeNode.getAbsolutePosition();
      act(() => { view.canvas.dispatchEvent(view.pointer('pointerdown')); });
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(1);
      const pressCaptures = toCanvas.mock.calls.length;
      expect(pressCaptures).toBeGreaterThan(0);
      act(() => {
        view.canvas.dispatchEvent(new MouseEvent('mousedown', {
          bubbles: true, cancelable: true, button: 0, buttons: 1,
          clientX: rect.left + point.x, clientY: rect.top + point.y,
        }));
        window.dispatchEvent(new MouseEvent('mousemove', {
          bubbles: true, cancelable: true, buttons: 1,
          clientX: rect.left + point.x + 32, clientY: rect.top + point.y,
        }));
      });
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(1);
      expect(toCanvas).toHaveBeenCalledTimes(pressCaptures);
      act(() => {
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
        window.dispatchEvent(view.pointer('pointerup'));
      });
      expect(onMove).toHaveBeenCalledTimes(1);
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(0);
    } finally {
      view.unmount();
    }
  });

  it('does not snapshot a press that changes selection, and still selects the pressed node', async () => {
    const onSelect = vi.fn();
    let selectedId = 'active';
    let view;
    view = await mountPointerCacheStage({
      selectionId: selectedId,
      onSelect: id => { selectedId = id; onSelect(id); },
      children: (KonvaStage, props) => <KonvaStage {...props} selectionId={selectedId} onSelect={id => {
        selectedId = id;
        onSelect(id);
        view?.rerender(<div className="stagecraft-konva-paper"><KonvaStage {...props} selectionId={selectedId} onSelect={id2 => { selectedId = id2; onSelect(id2); }} /></div>);
      }} />,
    });
    const toCanvas = vi.spyOn(view.layer, 'toCanvas');
    try {
      const rect = view.canvas.getBoundingClientRect();
      const staticNode = view.stage.findOne('.static');
      let pressed;
      await waitFor(() => {
        pressed = staticNode.getAbsolutePosition();
        if (view.stage.getIntersection(pressed) !== staticNode) throw new Error('static hit not ready');
      });
      act(() => {
        view.canvas.dispatchEvent(view.pointer('pointerdown', pressed.x, pressed.y));
        view.canvas.dispatchEvent(new MouseEvent('mousedown', {
          bubbles: true, cancelable: true, button: 0, buttons: 1,
          clientX: rect.left + pressed.x, clientY: rect.top + pressed.y,
        }));
      });
      // The press moves the selection, so the capture is deferred to the first move.
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(0);
      expect(toCanvas).not.toHaveBeenCalled();
      expect(onSelect).toHaveBeenCalledWith('static');
      await waitFor(() => expect(view.stage.findOne('Transformer').nodes()).toHaveLength(1));
      expect(view.stage.findOne('Transformer').nodes()[0]).toBe(staticNode);
      expect(staticNode.visible()).toBe(true);
    } finally {
      view.unmount();
    }
  });

  it('does not drop a live gesture snapshot when a second primary pointer presses another node', async () => {
    const { default: Konva } = await import('konva/lib/Core.js');
    const { default: KonvaStage } = await import('./KonvaStage.jsx');
    const { buildCanonicalScene } = await import('@stagecraft/renderer/canonical');
    // Pin DPR too: a leaked ratio from another test would push one slice past the cap and skip
    // caching entirely instead of taking the reduced-slice path.
    const prevRatio = Konva.pixelRatio;
    Konva.pixelRatio = 1;
    // At zoom 400 the two native slices exceed the 30 MB cap, so only the larger (above) slice is
    // cached and the below slice's objects stay live and hit-testable mid-gesture — the only place
    // a second primary pointer (a pen is primary for its own pointer type) can press another node.
    const scene = buildCanonicalScene(makeDoc([
      makeRect('live', 100, 100, 120, 80),
      makeRect('active', 320, 100, 200, 100),
      makeRect('b', 640, 100, 80, 60),
      makeRect('far', 1750, 950, 60, 40),
    ]), 's1').scene;
    // Pin the viewport so the capture rect (viewport + one viewport of margin) is 3200x1800 px:
    // two such slices exceed the 30 MB cap while one fits, which is the reduced-slice path.
    const prevInnerW = window.innerWidth;
    const prevInnerH = window.innerHeight;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
    const onMove = vi.fn(() => true);
    const { container, unmount } = render(
      <div className="stagecraft-konva-paper" style={{ position: 'fixed', top: 0, left: 0 }}>
        <KonvaStage
          scene={scene}
          revision={0}
          ownerKey={{}}
          policyKey={{}}
          selectionId="active"
          zoom={400}
          canMove={() => true}
          canRotate={() => true}
          onSelect={() => {}}
          onMove={onMove}
        />
      </div>,
    );
    try {
      const canvas = await waitForKonvaCanvas(container, scene);
      const stage = getStageForContainer(Konva, container);
      const activeNode = stage.findOne('.active');
      const toCanvas = vi.spyOn(activeNode.getLayer(), 'toCanvas');
      const rect = canvas.getBoundingClientRect();
      const start = activeNode.getAbsolutePosition();
      act(() => {
        canvas.dispatchEvent(new PointerEvent('pointerdown', {
          bubbles: true, cancelable: true, pointerId: 77, pointerType: 'mouse', isPrimary: true,
          button: 0, buttons: 1, clientX: rect.left + start.x, clientY: rect.top + start.y,
        }));
        canvas.dispatchEvent(new MouseEvent('mousedown', {
          bubbles: true, cancelable: true, button: 0, buttons: 1,
          clientX: rect.left + start.x, clientY: rect.top + start.y,
        }));
        window.dispatchEvent(new MouseEvent('mousemove', {
          bubbles: true, cancelable: true, buttons: 1,
          clientX: rect.left + start.x + 32, clientY: rect.top + start.y,
        }));
      });

      // Identify the gesture's cache image, so a clear-and-recapture cannot look like survival.
      let cacheImage = null;
      // The capture at zoom 400 is a large canvas, so allow the first drag frame room to land.
      await waitFor(() => {
        const images = stage.find('.__konva-static-cache');
        expect(images).toHaveLength(1);
        cacheImage = images[0];
      }, { timeout: 5000 });
      const capturesBeforePen = toCanvas.mock.calls.length;

      // The reduced slice leaves this node live, which is what a real pen press could hit; the press
      // itself is dispatched with an explicit target so the test never depends on hit-graph timing.
      const liveNode = stage.findOne('.live');
      expect(liveNode.visible()).toBe(true);

      // Nothing draws or moves between this press and the assertions, so no recapture can hide a clear.
      act(() => {
        stage.fire('pointerdown', {
          evt: { button: 0, buttons: 1, isPrimary: true, pointerId: 4242, pointerType: 'pen' },
          target: liveNode,
        });
      });

      const afterPen = stage.find('.__konva-static-cache');
      expect(afterPen).toHaveLength(1);
      expect(afterPen[0]).toBe(cacheImage);
      expect(cacheImage.getStage()).toBe(stage);
      expect(toCanvas).toHaveBeenCalledTimes(capturesBeforePen);

      act(() => {
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
        window.dispatchEvent(new PointerEvent('pointerup', {
          bubbles: true, cancelable: true, pointerId: 77, pointerType: 'mouse', isPrimary: true,
          button: 0, buttons: 0, clientX: rect.left + start.x + 32, clientY: rect.top + start.y,
        }));
      });
      expect(onMove).toHaveBeenCalledTimes(1);
      expect(stage.find('.__konva-static-cache')).toHaveLength(0);
    } finally {
      unmount();
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: prevInnerW });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: prevInnerH });
      Konva.pixelRatio = prevRatio;
    }
  });

  it('captures lazily on the first move after a selection-changing press, once per gesture', async () => {
    const onMove = vi.fn(() => true);
    const onSelect = vi.fn();
    let selectedId = 'active';
    let view;
    view = await mountPointerCacheStage({
      selectionId: selectedId,
      onSelect: id => { selectedId = id; onSelect(id); },
      onMove,
      children: (KonvaStage, props) => <KonvaStage {...props} selectionId={selectedId} onSelect={id => {
        selectedId = id;
        onSelect(id);
        view?.rerender(<div className="stagecraft-konva-paper"><KonvaStage {...props} selectionId={selectedId} onSelect={id2 => { selectedId = id2; onSelect(id2); }} /></div>);
      }} />,
    });
    const toCanvas = vi.spyOn(view.layer, 'toCanvas');
    try {
      const rect = view.canvas.getBoundingClientRect();
      const staticNode = view.stage.findOne('.static');
      let pressed;
      await waitFor(() => {
        pressed = staticNode.getAbsolutePosition();
        if (view.stage.getIntersection(pressed) !== staticNode) throw new Error('static hit not ready');
      });
      act(() => {
        view.canvas.dispatchEvent(view.pointer('pointerdown', pressed.x, pressed.y));
        view.canvas.dispatchEvent(new MouseEvent('mousedown', {
          bubbles: true, cancelable: true, button: 0, buttons: 1,
          clientX: rect.left + pressed.x, clientY: rect.top + pressed.y,
        }));
      });
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(0);
      expect(toCanvas).not.toHaveBeenCalled();

      act(() => {
        window.dispatchEvent(new MouseEvent('mousemove', {
          bubbles: true, cancelable: true, buttons: 1,
          clientX: rect.left + pressed.x + 32, clientY: rect.top + pressed.y,
        }));
      });
      expect(view.stage.find('.__konva-static-cache').length).toBeGreaterThan(0);
      const moveCaptures = toCanvas.mock.calls.length;
      expect(moveCaptures).toBeGreaterThan(0);

      // A second move must reuse the gesture cache, not capture again.
      act(() => {
        window.dispatchEvent(new MouseEvent('mousemove', {
          bubbles: true, cancelable: true, buttons: 1,
          clientX: rect.left + pressed.x + 48, clientY: rect.top + pressed.y,
        }));
      });
      expect(toCanvas).toHaveBeenCalledTimes(moveCaptures);

      act(() => {
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
        window.dispatchEvent(view.pointer('pointerup'));
      });
      expect(onMove).toHaveBeenCalledTimes(1);
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(0);
    } finally {
      view.unmount();
    }
  });

  it.each(['pointercancel', 'lostpointercapture', 'Escape'])('clears a pointerdown prewarm on %s', async eventType => {
    const view = await mountPointerCacheStage();
    try {
      act(() => { view.canvas.dispatchEvent(view.pointer('pointerdown')); });
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(1);
      act(() => {
        if (eventType === 'Escape') {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        } else {
          window.dispatchEvent(view.pointer(eventType));
        }
      });
      expect(view.stage.find('.__konva-static-cache')).toHaveLength(0);
      expect(view.activeNode.visible()).toBe(true);
    } finally {
      view.unmount();
    }
  });

  it('does not prewarm for non-primary pointers or objects rejected by movement policy', async () => {
    const rightClick = await mountPointerCacheStage();
    try {
      act(() => { rightClick.canvas.dispatchEvent(rightClick.pointer('pointerdown', undefined, undefined, { button: 2, buttons: 2 })); });
      expect(rightClick.stage.find('.__konva-static-cache')).toHaveLength(0);
    } finally {
      rightClick.unmount();
    }
    const nonPrimary = await mountPointerCacheStage();
    try {
      act(() => { nonPrimary.canvas.dispatchEvent(nonPrimary.pointer('pointerdown', undefined, undefined, { isPrimary: false })); });
      expect(nonPrimary.stage.find('.__konva-static-cache')).toHaveLength(0);
    } finally {
      nonPrimary.unmount();
    }
    const locked = await mountPointerCacheStage({ canMove: () => false });
    try {
      act(() => { locked.canvas.dispatchEvent(locked.pointer('pointerdown')); });
      expect(locked.stage.find('.__konva-static-cache')).toHaveLength(0);
    } finally {
      locked.unmount();
    }
  });

  it('caches only the larger slice at native DPR 2 when two native slices exceed 30 MB', async () => {
    const { default: Konva } = await import('konva/lib/Core.js');
    const prevKonvaRatio = Konva.pixelRatio;
    const prevInnerW = window.innerWidth;
    const prevInnerH = window.innerHeight;
    Konva.pixelRatio = 2;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
    try {
      const { default: KonvaStage } = await import('./KonvaStage.jsx');
      const { buildCanonicalScene } = await import('@stagecraft/renderer/canonical');
      const scene = buildCanonicalScene(
        makeDoc([
          makeRect('r1', 40, 40, 80, 60),
          makeRect('r2', 40, 120, 80, 60),
          makeRect('r3', 260, 120, 100, 60),
          makeRect('r4', 440, 120, 80, 60),
        ]),
        's1',
      ).scene;
      const { container } = render(
        <div className="stagecraft-konva-paper" style={{ position: 'fixed', top: 0, left: 0 }}>
          <KonvaStage
            scene={scene}
            revision={0}
            ownerKey={{}}
            policyKey={{}}
            selectionId="r3"
            zoom={167}
            canMove={() => true}
            canRotate={() => true}
            onSelect={() => {}}
            onMove={() => true}
          />
        </div>,
      );
      const canvas = await waitForKonvaCanvas(container, scene);
      const stage = getStageForContainer(Konva, container);
      const r1Node = stage.findOne('.r1');
      const r2Node = stage.findOne('.r2');
      const r3Node = stage.findOne('.r3');
      const r4Node = stage.findOne('.r4');
      const rect = canvas.getBoundingClientRect();
      stage.draw();
      let r3Pos;
      await waitFor(() => {
        r3Pos = r3Node.getAbsolutePosition();
        if (stage.getIntersection(r3Pos) !== r3Node) throw new Error('r3 hit not ready');
      });
      act(() => {
        canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: rect.left + r3Pos.x, clientY: rect.top + r3Pos.y }));
        window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: rect.left + r3Pos.x + 20, clientY: rect.top + r3Pos.y + 10 }));
      });
      const cacheImgs = stage.find('.__konva-static-cache');
      // 2 native DPR 2 slices = 46 MB > 30 MB -> cache only the larger slice (below: r1, r2) at native DPR 2; r4 stays live!
      expect(cacheImgs).toHaveLength(1);
      expect(cacheImgs[0].image().width).toBe(Math.round(cacheImgs[0].width() * stage.scaleX() * 2));
      expect(r1Node.visible()).toBe(false);
      expect(r2Node.visible()).toBe(false);
      expect(r4Node.visible()).toBe(true);
      act(() => {
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: rect.left + r3Pos.x + 20, clientY: rect.top + r3Pos.y + 10 }));
      });
    } finally {
      Konva.pixelRatio = prevKonvaRatio;
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: prevInnerW });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: prevInnerH });
    }
  });

  async function mountInvalidationHarness() {
    const { default: KonvaStage } = await import('./KonvaStage.jsx');
    const { buildCanonicalScene } = await import('@stagecraft/renderer/canonical');
    const { default: Konva } = await import('konva/lib/Core.js');
    const scene1 = buildCanonicalScene(makeDoc([makeRect('r1', 60, 60, 120, 80), makeRect('r2', 240, 100, 100, 60)]), 's1').scene;
    const scene2 = buildCanonicalScene(makeDoc([makeRect('r1', 70, 60, 120, 80), makeRect('r2', 240, 100, 100, 60)]), 's1').scene;
    const ownerKey = {}, policyKey = {}, gestureActive = { current: false };
    const renderProps = (scene, fontEpochBump) => (
      <div className="stagecraft-konva-paper">
        <KonvaStage
          scene={scene}
          revision={0}
          ownerKey={ownerKey}
          policyKey={policyKey}
          selectionId="r2"
          fontEpochBump={fontEpochBump}
          isGestureActiveRef={gestureActive}
          canMove={() => true}
          canRotate={() => true}
          onSelect={() => {}}
          onMove={() => true}
        />
      </div>
    );
    const { container, rerender } = render(renderProps(scene1, 0));
    const canvas = await waitForKonvaCanvas(container, scene1);
    const stage = getStageForContainer(Konva, container);
    const r1Node = stage.findOne('.r1');
    const r2Node = stage.findOne('.r2');
    const rect = canvas.getBoundingClientRect();
    const startDrag = async () => {
      stage.draw();
      let pos = await revealPoint(canvas, () => r2Node.getAbsolutePosition());
      await waitFor(() => {
        pos = r2Node.getAbsolutePosition();
        if (stage.getIntersection(pos) !== r2Node) throw new Error('r2 hit not ready');
      });
      act(() => {
        canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: rect.left + pos.x, clientY: rect.top + pos.y }));
        window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: rect.left + pos.x + 12, clientY: rect.top + pos.y }));
      });
      await waitFor(() => expect(stage.find('.__konva-static-cache').length).toBeGreaterThan(0));
      expect(r1Node.visible()).toBe(false);
      expect(gestureActive.current).toBe(true);
      return pos;
    };
    const endDrag = pos => {
      act(() => {
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: rect.left + pos.x + 12, clientY: rect.top + pos.y }));
      });
      expect(gestureActive.current).toBe(false);
    };
    return { Konva, scene1, scene2, renderProps, rerender, stage, r1Node, gestureActive, startDrag, endDrag };
  }

  it('clears the static cache on fontEpochBump without cancelling the active gesture', async () => {
    const harness = await mountInvalidationHarness();
    const pos = await harness.startDrag();
    expect(harness.gestureActive.current).toBe(true);
    harness.rerender(harness.renderProps(harness.scene1, 1));
    expect(harness.stage.find('.__konva-static-cache')).toHaveLength(0);
    expect(harness.r1Node.visible()).toBe(true);
    expect(harness.gestureActive.current).toBe(true);
    harness.endDrag(pos);
  });

  it('clears the static cache on scene change without cancelling the active gesture', async () => {
    const harness = await mountInvalidationHarness();
    const pos = await harness.startDrag();
    expect(harness.gestureActive.current).toBe(true);
    harness.rerender(harness.renderProps(harness.scene2, 0));
    expect(harness.stage.find('.__konva-static-cache')).toHaveLength(0);
    expect(harness.r1Node.visible()).toBe(true);
    expect(harness.gestureActive.current).toBe(true);
    harness.endDrag(pos);
  });

  it('subscribes to the exact fractional-DPR media query and clears the cache without cancelling the gesture', async () => {
    const { default: Konva } = await import('konva/lib/Core.js');
    const previousRatio = Konva.pixelRatio;
    const previousMatchMedia = window.matchMedia;
    const previousDpr = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    const listeners = new Set();
    window.matchMedia = vi.fn(query => ({
      matches: true,
      media: query,
      addEventListener: (_event, fn) => { listeners.add(fn); },
      removeEventListener: (_event, fn) => { listeners.delete(fn); },
    }));
    // The display density is what the shared hook observes (Konva's layer ratio mirrors it in a
    // real browser), so pin both and move them together to model a window moved to another display.
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1 });
    Konva.pixelRatio = 1;
    try {
      const harness = await mountInvalidationHarness();
      const pos = await harness.startDrag();
      expect(window.matchMedia).toHaveBeenCalledWith('(resolution: 1dppx)');
      expect(harness.gestureActive.current).toBe(true);
      expect(listeners.size).toBeGreaterThan(0);
      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1.5 });
      act(() => { for (const listener of [...listeners]) listener(); });
      await waitFor(() => expect(harness.stage.find('.__konva-static-cache')).toHaveLength(0));
      expect(harness.r1Node.visible()).toBe(true);
      expect(harness.gestureActive.current).toBe(true);
      harness.endDrag(pos);
    } finally {
      window.matchMedia = previousMatchMedia;
      Konva.pixelRatio = previousRatio;
      if (previousDpr) Object.defineProperty(window, 'devicePixelRatio', previousDpr);
      else delete window.devicePixelRatio;
    }
  });
});
