import { afterEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createEditor } from '@stagecraft/core/editor';
import { createDocument, documentPlugin, presentationPlugin, validateDocument } from '@stagecraft/core/document';
import { nativeObjectAppearanceInput, nativeSlideAppearanceInput } from '@stagecraft/core/lib/nativeAppearance.js';
import { EditorProvider } from '../EditorProvider.jsx';
import { PresentationEditor, PresentationToolbar, usePresentationEditor } from '../PresentationEditor.jsx';
import { buildCanonicalScene, canonicalInlineTextMetrics, layoutCanonicalTextBody, resolveCanonicalTextFamily } from '@stagecraft/renderer/canonical';
import { canvasFont } from '@stagecraft/renderer/canvas/paint.js';
import { INLINE_TEXT_CONFLICT_MESSAGE, INLINE_TEXT_ACKNOWLEDGE_MESSAGE, INLINE_TEXT_CONFIRM_MESSAGE } from '../inlineEditState.js';
import { expectedStageLayout, getStageForContainer, stageOriginMatchesPaper, waitForKonvaCanvas } from '../../test/browserTestUtils.js';
import KonvaSurfaceShell from './KonvaSurfaceShell.jsx';
import '../PresentationEditor.css';

const stageRenderProbe = vi.hoisted(() => ({ renders: 0 }));
vi.mock('./KonvaStage.jsx', async importOriginal => {
  const actual = await importOriginal();
  const React = await import('react');
  function CountedKonvaStage(props) {
    stageRenderProbe.renders++;
    return React.createElement(actual.default, props);
  }
  return { ...actual, default: React.memo(CountedKonvaStage) };
});

const PT = 12700;
const readCanvasInkBox = node => {
  const layer = node.getLayer();
  const canvas = layer.getCanvas()._canvas;
  const ratio = layer.getCanvas().getPixelRatio();
  const width = canvas.width;
  const height = canvas.height;
  const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  let count = 0;
  let firstX = Infinity;
  let firstY = Infinity;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      if (pixels[offset + 3] > 100 && pixels[offset] < 100 && pixels[offset + 1] < 100 && pixels[offset + 2] < 100) {
        count++;
        firstX = Math.min(firstX, x);
        firstY = Math.min(firstY, y);
      }
    }
  }
  const canvasRect = canvas.getBoundingClientRect();
  return {
    count,
    left: canvasRect.left + firstX / ratio,
    top: canvasRect.top + firstY / ratio,
    ratio,
  };
};
async function readElementScreenshotInkBox(element) {
  const elementRect = element.getBoundingClientRect();
  const base64 = await page.screenshot({ save: false });
  const image = new Image();
  image.src = `data:image/png;base64,${base64}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  const ratio = canvas.width / window.innerWidth;
  const cropLeft = Math.max(0, Math.floor(elementRect.left * ratio));
  const cropTop = Math.max(0, Math.floor(elementRect.top * ratio));
  const cropWidth = Math.min(canvas.width - cropLeft, Math.ceil(elementRect.width * ratio));
  const cropHeight = Math.min(canvas.height - cropTop, Math.ceil(elementRect.height * ratio));
  const pixels = context.getImageData(cropLeft, cropTop, cropWidth, cropHeight).data;
  let left = Infinity;
  let top = Infinity;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < cropHeight; y++) {
    for (let x = 0; x < cropWidth; x++) {
      const i = (y * cropWidth + x) * 4;
      if (pixels[i + 3] > 100 && pixels[i] < 100 && pixels[i + 1] < 100 && pixels[i + 2] < 100) {
        left = Math.min(left, x); top = Math.min(top, y);
        right = Math.max(right, x); bottom = Math.max(bottom, y);
      }
    }
  }
  return { left, top, right, bottom, width: cropWidth, height: cropHeight, ratio };
}
const luminance = hex => {
  const rgb = hex.match(/[\da-f]{2}/gi).map(value => parseInt(value, 16) / 255);
  const linear = rgb.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
};

function makeEditor({ readOnly = false, type = 'text', twoSlides = false, twoObjects = false, objectCount = 1, multiRun = false, multiParagraph = false, rotation = 0, authorize, fontSizePt = 18, objectFrameHeightPt = 90, typeface = 'Arial', eastAsianTypeface, complexScriptTypeface, text = 'Canvas text', color, bold, italic, alignment, paragraphStyle, bodyLayout, size, themeFonts, position = { x: 100, y: 80 }, allowUnsupported = false, unformatted = false } = {}) {
  const object = {
    id: 'text-1',
    type,
    ...(type === 'shape' ? { shape: 'rect', fill: '#ffffff' } : {}),
    geometry: { x: position.x * PT, y: position.y * PT, width: 240 * PT, height: objectFrameHeightPt * PT, ...(rotation ? { rotation } : {}) },
    extensions: { stagecraftAuthored: true },
    ...(bodyLayout ? { bodyLayout } : {}),
    text: { paragraphs: [{ id: 'p1', ...(alignment || paragraphStyle ? { style: { ...(paragraphStyle ?? {}), ...(alignment ? { alignment } : {}) } } : {}), runs: [
      { id: 'r1', text, editable: true, style: unformatted ? {} : { typeface, ...(eastAsianTypeface ? { eastAsian: eastAsianTypeface } : {}), ...(complexScriptTypeface ? { complexScript: complexScriptTypeface } : {}), sz: String(fontSizePt * 100), ...(color ? { color } : {}), ...(bold === undefined ? {} : { b: bold ? '1' : '0' }), ...(italic === undefined ? {} : { i: italic ? '1' : '0' }) }, extensions: { stagecraftAuthored: true } },
      ...(multiRun ? [{ id: 'r2', text: ' sibling', editable: true, style: { typeface: 'Arial', sz: '1800' }, extensions: { stagecraftAuthored: true } }] : []),
    ] }, ...(multiParagraph ? [{ id: 'p2', runs: [{ id: 'r3', text: 'Second paragraph', editable: true, style: { typeface: 'Arial', sz: '1800' }, extensions: { stagecraftAuthored: true } }] }] : [])] },
  };
  const objects = [object];
  if (twoObjects) {
    const second = structuredClone(object);
    second.id = 'text-2';
    second.geometry.x = 420 * PT;
    second.text.paragraphs[0].id = 'p2';
    second.text.paragraphs[0].runs[0].id = 'r2';
    objects.push(second);
  }
  for (let index = objects.length; index < objectCount; index++) {
    const extra = structuredClone(object);
    extra.id = `text-${index + 1}`;
    extra.geometry.x = (100 + (index % 8) * 70) * PT;
    extra.text.paragraphs[0].id = `p${index + 1}`;
    extra.text.paragraphs[0].runs[0].id = `r${index + 1}`;
    objects.push(extra);
  }
  const firstSlide = { id: 'slide-1', objects, extensions: { stagecraftAuthored: true } };
  const document = createDocument({
    ...(size ? { size } : {}),
    ...(themeFonts ? {
      layouts: [{ id: 'layout-1', masterId: 'master-1' }],
      masters: [{ id: 'master-1', themeId: 'theme-1' }],
      themes: [{ id: 'theme-1', extensions: { pptxFontScheme: themeFonts } }],
    } : {}),
    slides: [firstSlide, ...(twoSlides ? [{ id: 'slide-2', objects: [], extensions: { stagecraftAuthored: true } }] : [])]
  });
  const scene = buildCanonicalScene(document, 'slide-1');
  if (!allowUnsupported) expect(scene.status, JSON.stringify(scene.diagnostics)).toBe('ready');
  return createEditor({ document, validateDocument, plugins: [documentPlugin, presentationPlugin], readOnly, authorize });
}

function makeNativeEditor({ twoObjects = false, filled = false } = {}) {
  const source = { format: 'pptx', part: 'ppt/slides/slide1.xml', path: [0] };
  const resolved = {
    color: '#112233', fontFamily: 'Arial', fontFamilyEastAsia: 'Arial',
    fontFamilyComplexScript: 'Arial', fontSizePt: 18, bold: false, italic: false,
  };
  const makeNativeObject = (id, runId, x) => ({
    id,
    type: 'text',
    source,
    geometry: { x: x * PT, y: 80 * PT, width: 240 * PT, height: 90 * PT },
    extensions: { editableGeometry: true, pptxTextMetrics: { supported: true } },
    bodyLayout: { autofit: 'shrink', fit: { fontScale: 100000, lnSpcReduction: 0 }, anchor: 'top', wrap: 'square' },
    text: { paragraphs: [{
      id: `p-${id}`,
      source,
      style: {},
      extensions: { pptxEndRunAppearance: { ...resolved } },
      runs: [{
      id: runId,
      text: 'Native text',
      editable: true,
      source,
      style: { sz: '1800', typeface: 'Arial' },
      extensions: { pptxAppearance: { script: 'Latn', resolved: { ...resolved } } },
    }] }] },
  });
  const first = makeNativeObject('text-1', 'r1', 100);
  const objects = [first];
  if (twoObjects) objects.push(makeNativeObject('text-2', 'r2', 420));
  const document = createDocument({
    extensions: { sourceFormat: 'pptx' },
    slides: [{
      id: 'slide-1',
      source,
      objects,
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
  for (const object of document.slides[0].objects) {
    object.extensions.stagecraftNativeAppearance = {
      version: 1,
      sourceFormat: 'pptx',
      appearanceResolved: true,
      input: '',
      fill: filled ? { kind: 'solid', color: '#E53935' } : { kind: 'none' },
      stroke: { kind: 'none' },
      text: { paragraphs: [{
        id: object.text.paragraphs[0].id,
        runIds: [object.text.paragraphs[0].runs[0].id],
        alignment: 'left',
        spaceBeforePt: 0,
        spaceAfterPt: 0,
        lineSpacingPct: 100,
        indentStartEmu: 0,
        indentEndEmu: 0,
        firstLineIndentEmu: 0,
        endRun: { ...resolved },
      }] },
    };
    object.extensions.stagecraftNativeAppearance.input = nativeObjectAppearanceInput(object, {
      theme: undefined, colorMap: undefined, document, slide: document.slides[0],
    });
  }
  document.slides[0].extensions.stagecraftSlideAppearance.input = nativeSlideAppearanceInput(document.slides[0], document);
  const scene = buildCanonicalScene(document, 'slide-1');
  expect(scene.status, JSON.stringify(scene.diagnostics)).toBe('ready');
  return createEditor({ document, validateDocument, plugins: [documentPlugin, presentationPlugin] });
}

async function mount(options) {
  return mountEditor(makeEditor(options), options);
}

async function mountEditor(editor, options = {}) {
  function SelectionHarness() {
    const ui = usePresentationEditor();
    const target = options?.selectionObjectId ?? 'text-2';
    return <><button type="button" aria-label="Inspector select text-2" onClick={() => ui.selectObject(target)}>Select from inspector</button><output data-testid="selected-object-id">{ui.selectedObject?.id ?? ''}</output></>;
  }
  const renderToolbar = options?.selectionHarness
    ? () => <><PresentationToolbar /><SelectionHarness /></>
    : undefined;
  const surface = options?.surface ?? 'konva';
  const result = render(<EditorProvider editor={editor}><PresentationEditor source={options?.source} readOnly={options?.readOnly} surface={surface} showToolbar renderToolbar={renderToolbar} showSlideList={options?.twoSlides ?? false} showAttributePanel={options?.showAttributePanel ?? false} showNotesPanel={false} style={{ width: 1000, height: 760 }} /></EditorProvider>);
  const canvas = surface === 'konva' ? await waitForKonvaCanvas(result.container, { width: 960, height: 540 }) : result.container.querySelector('svg');
  return { ...result, editor, canvas };
}

afterEach(() => {
  cleanup();
  hostStyle.remove();
});

const hostStyle = document.createElement('style');
hostStyle.textContent = '.stagecraft-presentation-workspace { height: 700px !important; } .stagecraft-presentation-canvas { height: 700px !important; }';
document.head.append(hostStyle);

describe('Konva inline text editing', () => {
  it.each([
    ['bullet', { level: 1, bullet: { type: 'char', char: '•' } }],
    ['indent', { indentStart: 457200, firstLineIndent: -228600 }],
  ])('preserves a single-run %s paragraph when editing in SVG view', async (_kind, paragraphStyle) => {
    const view = await mount({ paragraphStyle, allowUnsupported: true, surface: 'svg' });
    try {
      fireEvent.doubleClick(view.container.querySelector('[data-run-id="r1"]'));
      const editor = await screen.findByRole('textbox', { name: 'Edit run text' });
      fireEvent.change(editor, { target: { value: 'Updated bullet text' } });
      fireEvent.keyDown(editor, { key: 'Enter', ctrlKey: true });
      const paragraph = view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0];
      expect(paragraph.style).toEqual(paragraphStyle);
      expect(paragraph.runs[0].text).toBe('Updated bullet text');
      if (paragraphStyle.bullet) expect(view.container.querySelector('.stagecraft-presentation-bullet')).toHaveTextContent('•');
      else expect(view.container.querySelector('p')).toHaveStyle({ textIndent: '-12px' });
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('keeps indented text on the Konva inspector fallback when the scene is ready', async () => {
    const paragraphStyle = { indentStart: 457200, firstLineIndent: -228600 };
    const editor = makeEditor({ paragraphStyle, allowUnsupported: true });
    const view = render(<EditorProvider editor={editor}><PresentationEditor surface="konva" showToolbar /></EditorProvider>);
    try {
      const document = editor.getSnapshot().document;
      const sceneResult = buildCanonicalScene(document, document.slides[0].id);
      expect(sceneResult.status).toBe('ready');
      await waitForKonvaCanvas(view.container, sceneResult.scene);
      expect(view.container.querySelector('[data-konva-rulers]')).toBeTruthy();
      const Konva = (await import('konva/lib/Core.js')).default;
      const objectNode = getStageForContainer(Konva, view.container).findOne('.text-1');
      await waitFor(() => expect(readCanvasInkBox(objectNode).count).toBeGreaterThan(0));
      act(() => objectNode.fire('dblclick', { evt: new MouseEvent('dblclick') }));
      const revision = editor.getSnapshot().revision;
      expect(await screen.findByText('Text editing is available in the inspector or the standard view.')).toBeVisible();
      expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull();
      expect(screen.queryByRole('textbox', { name: 'Edit run text' })).toBeNull();
      expect(editor.getSnapshot().revision).toBe(revision);
      expect(readCanvasInkBox(objectNode).count).toBeGreaterThan(0);
    } finally { act(() => editor.dispose()); view.unmount(); }
  });

  it('keeps non-wrapping text on the Konva inspector fallback without changing canvas ink', async () => {
    const editor = makeEditor({
      text: 'MMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMM',
      bodyLayout: { wrap: 'none' },
      allowUnsupported: true,
    });
    const document = editor.getSnapshot().document;
    const sceneResult = buildCanonicalScene(document, document.slides[0].id);
    expect(sceneResult.status).toBe('ready');
    const view = render(<EditorProvider editor={editor}><PresentationEditor surface="konva" showToolbar /></EditorProvider>);
    try {
      await waitForKonvaCanvas(view.container, sceneResult.scene);
      expect(view.container.querySelector('[data-konva-rulers]')).toBeTruthy();
      const Konva = (await import('konva/lib/Core.js')).default;
      const stage = getStageForContainer(Konva, view.container);
      const objectNode = stage.findOne('.text-1');
      let before;
      await waitFor(() => {
        before = readCanvasInkBox(objectNode);
        expect(before.count).toBeGreaterThan(0);
      });
      const revision = editor.getSnapshot().revision;
      act(() => objectNode.fire('dblclick', { evt: new MouseEvent('dblclick') }));

      expect(await screen.findByText('Text editing is available in the inspector or the standard view.')).toBeVisible();
      expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull();
      expect(screen.queryByRole('textbox', { name: 'Edit run text' })).toBeNull();
      expect(editor.getSnapshot().revision).toBe(revision);
      expect(readCanvasInkBox(objectNode).count).toBe(before.count);
    } finally { act(() => editor.dispose()); view.unmount(); }
  });

  it.each([{ zoomValue: 100 }, { zoomValue: 400 }])('routes a mixed-script run to the Konva inspector at $zoomValue% zoom', async ({ zoomValue }) => {
    const editor = makeEditor({
      text: 'A漢العربية',
      typeface: 'Stagecraft Latin Face',
      eastAsianTypeface: 'Stagecraft East Asian Face',
      complexScriptTypeface: 'Stagecraft Complex Script Face',
    });
    const document = editor.getSnapshot().document;
    const sceneResult = buildCanonicalScene(document, document.slides[0].id);
    expect(sceneResult.status).toBe('ready');
    const view = render(<EditorProvider editor={editor}><PresentationEditor surface="konva" showToolbar /></EditorProvider>);
    try {
      await waitForKonvaCanvas(view.container, sceneResult.scene);
      const Konva = (await import('konva/lib/Core.js')).default;
      const stage = getStageForContainer(Konva, view.container);
      const initialScale = stage.scaleX();
      if (zoomValue !== 100) {
        fireEvent.click(screen.getByRole('tab', { name: 'View' }));
        const zoom = screen.getByRole('spinbutton', { name: 'Zoom' });
        fireEvent.change(zoom, { target: { value: String(zoomValue) } });
        fireEvent.keyDown(zoom, { key: 'Enter' });
        await waitFor(() => expect(stage.scaleX()).toBeCloseTo(initialScale * zoomValue / 100));
      }
      const revision = editor.getSnapshot().revision;
      act(() => stage.findOne('.text-1').fire('dblclick', { evt: new MouseEvent('dblclick') }));

      expect(await screen.findByText('Text editing is available in the inspector or the standard view.')).toBeVisible();
      expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull();
      expect(screen.queryByRole('textbox', { name: 'Edit run text' })).toBeNull();
      expect(editor.getSnapshot().revision).toBe(revision);
      expect(stage.findOne('.text-1').visible()).toBe(true);
    } finally { act(() => editor.dispose()); view.unmount(); }
  });

  it.each([{ zoomValue: 100 }, { zoomValue: 400 }])('keeps a pure CJK run inline with its East Asian face at $zoomValue% zoom', async ({ zoomValue }) => {
    const view = await mount({
      text: '漢字', typeface: 'Stagecraft Latin Face', eastAsianTypeface: 'Stagecraft East Asian Face',
      complexScriptTypeface: 'Stagecraft Complex Script Face',
    });
    try {
      if (zoomValue !== 100) {
        fireEvent.click(screen.getByRole('tab', { name: 'View' }));
        const zoom = screen.getByRole('spinbutton', { name: 'Zoom' });
        fireEvent.change(zoom, { target: { value: String(zoomValue) } });
        fireEvent.keyDown(zoom, { key: 'Enter' });
      }
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      expect(getComputedStyle(editor).fontFamily).toContain('Stagecraft East Asian Face');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('reflows a bottom-anchored inline draft after the live object width narrows', async () => {
    const view = await mount({
      text: 'Short', fontSizePt: 18, objectFrameHeightPt: 30, bodyLayout: { anchor: 'bottom' },
    });
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      const draft = 'one two three four five six seven eight nine ten eleven twelve';
      fireEvent.change(editor, { target: { value: draft } });

      const object = view.editor.getSnapshot().document.slides[0].objects[0];
      act(() => view.editor.dispatch('presentation.setGeometry', {
        slideId: 'slide-1', objectId: object.id,
        geometry: { ...object.geometry, width: 80 * PT },
      }));

      const Konva = (await import('konva/lib/Core.js')).default;
      const stage = getStageForContainer(Konva, view.container);
      const currentScene = buildCanonicalScene(view.editor.getSnapshot().document, 'slide-1').scene;
      const node = currentScene.nodes[0];
      const context = document.createElement('canvas').getContext('2d');
      const draftBody = {
        ...node.paint.text.body,
        paragraphs: node.paint.text.body.paragraphs.map((paragraph, paragraphIndex) => ({
          ...paragraph,
          runs: paragraph.runs.map((run, runIndex) => paragraphIndex === 0 && runIndex === 0 ? { ...run, text: draft } : run),
        })),
      };
      const layout = layoutCanonicalTextBody(context, draftBody, node.frame.width, node.frame.height, node.paint.text.theme);
      expect(layout.lines.length).toBeGreaterThan(1);
      const frame = editor.closest('.stagecraft-konva-inline-frame');
      await waitFor(() => {
        const editorRect = editor.getBoundingClientRect();
        const frameRect = frame.getBoundingClientRect();
        expect(editor.scrollHeight).toBeLessThanOrEqual(editor.clientHeight);
        expect(editorRect.top).toBeLessThan(frameRect.top);
        expect(frameRect.width).toBeCloseTo(node.frame.width * stage.scaleX(), 0);
        expect(editorRect.width).toBeCloseTo(frameRect.width, 0);
      });
      expect(editor).toHaveValue(draft);
      expect(view.editor.getSnapshot().document.slides[0].objects[0].geometry.width).toBe(80 * PT);
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it.each([
    { name: 'single-face East Asian draft', draft: '漢字', expected: ['Yu Gothic'], absent: ['Georgia'] },
    { name: 'mixed-script draft', draft: 'A漢العربية', expected: ['Georgia', 'Yu Gothic', 'Amiri', 'Inter'], absent: [] },
  ])('updates the overlay font from the canonical painter for a $name', async ({ draft, expected, absent }) => {
    const view = await mount({
      text: 'A', typeface: 'Georgia', eastAsianTypeface: 'Yu Gothic', complexScriptTypeface: 'Amiri',
    });
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      stageRenderProbe.renders = 0;
      fireEvent.change(editor, { target: { value: draft } });
      await waitFor(() => {
        const family = getComputedStyle(editor).fontFamily;
        for (const face of expected) expect(family.toLowerCase()).toContain(face.toLowerCase());
        for (const face of absent) expect(family.toLowerCase()).not.toContain(face.toLowerCase());
        for (let index = 1; index < expected.length; index++) {
          expect(family.toLowerCase().indexOf(expected[index - 1].toLowerCase()))
            .toBeLessThan(family.toLowerCase().indexOf(expected[index].toLowerCase()));
        }
      });
      expect(editor).toHaveValue(draft);
      expect(stageRenderProbe.renders).toBe(0);
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('reopens inline editing after deleting the whole run and committing', async () => {
    const view = await mount({ text: 'Delete me' });
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const firstEditor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(firstEditor, { target: { value: '' } });
      fireEvent.keyDown(firstEditor, { key: 'Enter' });
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull());
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('');

      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const reopened = await screen.findByRole('textbox', { name: 'Edit text' });
      expect(reopened).toHaveValue('');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('updates inline overlay typography when the live run is reformatted during a draft', async () => {
    const view = await mount({ text: 'Format during draft', fontSizePt: 18, typeface: 'Arial' });
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Local draft stays' } });

      await act(async () => view.editor.dispatch('document.setRunFormat', {
        runId: 'r1', format: { fontSize: 36, color: '#cc0000' },
      }));
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].style.sz).toBe('3600');
      const { buildCanonicalScene } = await import('@stagecraft/renderer/canonical');
      expect(buildCanonicalScene(view.editor.getSnapshot().document, 'slide-1').scene.nodes[0].paint.text.body.paragraphs[0].runs[0].fontSizePt).toBe(36);

      await waitFor(() => {
        const liveEditor = screen.getByRole('textbox', { name: 'Edit text' });
        expect(liveEditor.style.fontSize).toBe('24px');
        expect(getComputedStyle(liveEditor).color).toBe('rgb(204, 0, 0)');
        expect(liveEditor).toHaveValue('Local draft stays');
      });
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('focuses the inspector run field when Enter routes mixed-script text out of Konva editing', async () => {
    const view = await mount({
      text: 'A漢العربية', typeface: 'Stagecraft Latin Face',
      eastAsianTypeface: 'Stagecraft East Asian Face',
      complexScriptTypeface: 'Stagecraft Complex Script Face',
      showAttributePanel: true,
    });
    try {
      const item = screen.getByRole('button', { name: 'Select object text-1' });
      fireEvent.keyDown(item, { key: 'Enter' });

      expect(await screen.findByText('Text editing is available in the inspector or the standard view.')).toBeVisible();
      const runField = await screen.findByRole('textbox', { name: 'Text run 1' });
      await waitFor(() => expect(document.activeElement).toBe(runField));
      expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull();
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it.each([
    { anchor: 'middle', zoomValue: 100 }, { anchor: 'middle', zoomValue: 400 },
    { anchor: 'bottom', zoomValue: 100 }, { anchor: 'bottom', zoomValue: 400 },
  ])('recomputes the $anchor-anchored inline baseline from the draft at $zoomValue% zoom', async ({ anchor, zoomValue }) => {
    const view = await mount({ text: 'Short', bodyLayout: { anchor } });
    try {
      if (zoomValue !== 100) {
        fireEvent.click(screen.getByRole('tab', { name: 'View' }));
        const zoom = screen.getByRole('spinbutton', { name: 'Zoom' });
        fireEvent.change(zoom, { target: { value: String(zoomValue) } });
        fireEvent.keyDown(zoom, { key: 'Enter' });
      }
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      const beforePadding = Number.parseFloat(getComputedStyle(editor).paddingTop);
      const docSnapshot = view.editor.getSnapshot().document;
      const scene = buildCanonicalScene(docSnapshot, docSnapshot.slides[0].id).scene;
      const node = scene.nodes[0];
      const paintText = node.paint.text;
      const draftText = 'This longer draft wraps onto a second line in this text frame';
      const metricsFor = value => {
        const body = {
          ...paintText.body,
          paragraphs: paintText.body.paragraphs.map(paragraph => ({
            ...paragraph,
            runs: paragraph.runs.map((run, index) => index === 0 ? { ...run, text: value } : run),
          })),
        };
        return canonicalInlineTextMetrics(globalThis.document.createElement('canvas').getContext('2d'), body, node.frame.width, node.frame.height, paintText.theme);
      };
      const beforeMetrics = metricsFor('Short');
      const afterMetrics = metricsFor(draftText);
      expect(Math.abs(afterMetrics.baselinePx - beforeMetrics.baselinePx)).toBeGreaterThan(1);

      const Konva = (await import('konva/lib/Core.js')).default;
      const stage = getStageForContainer(Konva, view.container);

      fireEvent.change(editor, { target: { value: draftText } });
      const expectedDelta = (afterMetrics.baselinePx - beforeMetrics.baselinePx) * stage.scaleX();
      await waitFor(() => {
        const afterPadding = Number.parseFloat(getComputedStyle(editor).paddingTop);
        expect(afterPadding - beforePadding, JSON.stringify({ anchor, zoomValue, beforePadding, afterPadding, expectedDelta, beforeMetrics, afterMetrics })).toBeCloseTo(expectedDelta, 1);
      });
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it.each([
    { mode: 'bottom-open', anchor: 'bottom', text: 'First\nSecond\nThird' },
    { mode: 'top-draft', anchor: 'top', text: 'Short', draft: 'First\nSecond\nThird' },
    { mode: 'middle-open', anchor: 'middle', text: 'First\nSecond\nThird\nFourth' },
  ].flatMap(scenario => [100, 400].map(zoomValue => ({ ...scenario, zoomValue }))) )(
    'matches canonical overflow extents for $mode at $zoomValue% zoom', async ({ mode, anchor, text, draft, zoomValue }) => {
      const view = await mount({ text, fontSizePt: 18, objectFrameHeightPt: 30, bodyLayout: { anchor } });
      try {
        if (zoomValue !== 100) {
          fireEvent.click(screen.getByRole('tab', { name: 'View' }));
          const zoom = screen.getByRole('spinbutton', { name: 'Zoom' });
          fireEvent.change(zoom, { target: { value: String(zoomValue) } });
          fireEvent.keyDown(zoom, { key: 'Enter' });
        }
        const Konva = (await import('konva/lib/Core.js')).default;
        const stage = getStageForContainer(Konva, view.container);
        const item = screen.getByRole('button', { name: 'Select object text-1' });
        fireEvent.keyDown(item, { key: 'Enter' });
        const editor = await screen.findByRole('textbox', { name: 'Edit text' });
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        if (draft) fireEvent.change(editor, { target: { value: draft } });
        expect(editor).toHaveValue(draft ?? text);
        editor.setSelectionRange(editor.value.length, editor.value.length);
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

        const docSnapshot = view.editor.getSnapshot().document;
        const node = buildCanonicalScene(docSnapshot, docSnapshot.slides[0].id).scene.nodes[0];
        const body = {
          ...node.paint.text.body,
          paragraphs: node.paint.text.body.paragraphs.map((paragraph, paragraphIndex) => ({
            ...paragraph,
            runs: paragraph.runs.map((run, runIndex) => paragraphIndex === 0 && runIndex === 0 && draft ? { ...run, text: draft } : run),
          })),
        };
        const context = document.createElement('canvas').getContext('2d');
        const layout = layoutCanonicalTextBody(context, body, node.frame.width, node.frame.height, node.paint.text.theme);
        const expectedLayoutTop = Math.min(0, layout.lines[0].y);
        const expectedLayoutBottom = Math.max(node.frame.height, layout.lines.at(-1).y + layout.lines.at(-1).height);
        const frame = view.container.querySelector('.stagecraft-konva-inline-frame');
        const frameRect = frame.getBoundingClientRect();
        const editorRect = editor.getBoundingClientRect();
        const scale = stage.scaleX();
        expect(frameRect.height).toBeCloseTo(node.frame.height * scale, 0);
        const topCorrection = Number.parseFloat(editor.style.top) - expectedLayoutTop * scale;
        const bottomCorrection = Math.max(0, Number.parseFloat(editor.style.paddingTop) || 0) + 4 * scale;
        expect(editorRect.top).toBeCloseTo(frameRect.top + expectedLayoutTop * scale + topCorrection, 0);
        expect(editorRect.bottom).toBeCloseTo(frameRect.top + expectedLayoutBottom * scale + bottomCorrection, 0);
        expect(editor.scrollHeight).toBeLessThanOrEqual(editor.clientHeight);
        expect(getComputedStyle(editor).color).toBe('rgb(23, 32, 51)');
        if (anchor === 'bottom' || anchor === 'middle') expect(editorRect.top).toBeLessThan(frameRect.top);
        if (anchor === 'top' || anchor === 'middle') expect(editorRect.bottom).toBeGreaterThan(frameRect.bottom);
      } finally { act(() => view.editor.dispose()); view.unmount(); }
    },
  );

  it('keeps per-run editing available in the SVG fallback for a canvas-requested bulleted slide', async () => {
    const paragraphStyle = { level: 1, bullet: { type: 'char', char: '•' } };
    const editor = makeEditor({ paragraphStyle, multiRun: true, allowUnsupported: true });
    const view = render(<EditorProvider editor={editor}><PresentationEditor surface="konva" showToolbar /></EditorProvider>);
    try {
      expect(view.container.querySelector('.stagecraft-konva-fallback-bar')).not.toBeNull();
      const artwork = view.container.querySelector('[aria-label="Slide canvas"] svg[aria-label="Slide artwork"]');
      const firstRun = artwork.querySelector('[data-run-id="r1"]');
      expect(firstRun).toBeVisible();
      expect(firstRun.textContent).toBe('Canvas text');
      expect(firstRun.getBoundingClientRect().width).toBeGreaterThan(0);
      expect(getComputedStyle(firstRun).color).not.toBe('rgba(0, 0, 0, 0)');

      fireEvent.doubleClick(firstRun);
      const runEditor = await screen.findByRole('textbox', { name: 'Edit run text' });
      fireEvent.change(runEditor, { target: { value: 'Updated first run' } });
      fireEvent.keyDown(runEditor, { key: 'Enter', ctrlKey: true });

      const paragraph = editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0];
      expect(paragraph.runs.map(run => run.text)).toEqual(['Updated first run', ' sibling']);
      expect(paragraph.style).toEqual(paragraphStyle);
      expect(view.container.querySelector('.stagecraft-presentation-bullet')).toHaveTextContent('•');
    } finally { act(() => editor.dispose()); view.unmount(); }
  });

  it('uses authored SVG text defaults for an unformatted run while editing', async () => {
    const view = await mount({ surface: 'svg', unformatted: true, allowUnsupported: true });
    try {
      const paintedRun = view.container.querySelector('[data-run-id="r1"]');
      const expected = getComputedStyle(paintedRun);
      fireEvent.doubleClick(paintedRun);
      const editor = await screen.findByRole('textbox', { name: 'Edit run text' });
      const actual = getComputedStyle(editor);
      expect(actual.fontSize).toBe(expected.fontSize);
      expect(actual.fontFamily).toBe(expected.fontFamily);
      expect(actual.color).toBe(expected.color);
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('selects nested group children from the active slide in the inspector context', async () => {
    const child = { id: 'nested-child', type: 'text', geometry: { x: 0, y: 0, width: 120 * PT, height: 40 * PT }, extensions: { stagecraftAuthored: true }, text: { paragraphs: [{ id: 'nested-p', runs: [{ id: 'nested-run', text: 'Nested', editable: true, style: { sz: '1800' }, extensions: { stagecraftAuthored: true } }] }] } };
    const document = createDocument({ slides: [{ id: 'slide-1', objects: [{ id: 'group-1', type: 'group', geometry: { x: 0, y: 0, width: 200 * PT, height: 100 * PT }, extensions: { stagecraftAuthored: true }, children: [child] }] }] });
    const editor = createEditor({ document, validateDocument, plugins: [documentPlugin, presentationPlugin] });
    const view = await mountEditor(editor, { selectionHarness: true, selectionObjectId: 'nested-child', surface: 'svg', showAttributePanel: true });
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Inspector select text-2' }));
      await waitFor(() => expect(screen.getByTestId('selected-object-id')).toHaveTextContent('nested-child'));
      expect(screen.getByRole('button', { name: 'Delete object' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Bring forward' })).toBeDisabled();
      expect(screen.getByRole('spinbutton', { name: 'X (pt)' })).toBeDisabled();
      const canvas = view.container.querySelector('[aria-label="Slide canvas"]');
      fireEvent.keyDown(canvas, { key: 'Delete' });
      fireEvent.keyDown(canvas, { key: 'ArrowRight' });
      expect(view.editor.getSnapshot().revision).toBe(0);
      expect(screen.queryByRole('alert')).toBeNull();
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('opens the text box from the object list and aligns the textarea to its frame at 100% and scrolled 400%', async () => {
    const view = await mount();
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Select object text-1' }));
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      expect(editor.value).toBe('Canvas text');

      const getStage = async () => {
        const Konva = (await import('konva/lib/Core.js')).default;
        return getStageForContainer(Konva, view.container);
      };
      const stage = await getStage();
      const viewport = view.container.querySelector('[data-konva-scroll-viewport]');
      const konvaNode = stage.findOne('.text-1');
      const stageCanvas = stage.container();
      const expectedRect = () => {
        const rect = konvaNode.getClientRect();
        const stageRect = stageCanvas.getBoundingClientRect();
        return { x: stageRect.left + rect.x, y: stageRect.top + rect.y, width: rect.width, height: rect.height };
      };
      const overlayRect = () => editor.closest('.stagecraft-konva-inline-frame')?.getBoundingClientRect() ?? editor.getBoundingClientRect();
      const assertAligned = () => {
        const expected = expectedRect();
        const actual = overlayRect();
        expect(Math.abs(actual.left - expected.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(actual.top - expected.y)).toBeLessThanOrEqual(1);
        expect(Math.abs(actual.width - expected.width)).toBeLessThanOrEqual(1);
        expect(Math.abs(actual.height - expected.height)).toBeLessThanOrEqual(1);
      };
      await waitFor(() => assertAligned());
      stage.draw();
      const layer = konvaNode.getLayer().getCanvas()._canvas;
      const darkPixels = () => {
        const pixels = layer.getContext('2d').getImageData(0, 0, layer.width, layer.height).data;
        let count = 0;
        for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 80 && pixels[i + 1] < 80 && pixels[i + 2] < 80 && pixels[i + 3] > 0) count += 1;
        return count;
      };
      expect(darkPixels()).toBe(0);

      fireEvent.keyDown(editor, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull());
      fireEvent.click(screen.getByRole('tab', { name: 'View' }));
      const zoom = screen.getByRole('spinbutton', { name: 'Zoom' });
      fireEvent.change(zoom, { target: { value: '25' } });
      fireEvent.keyDown(zoom, { key: 'Enter' });
      await waitFor(() => expect(stage.scaleX()).toBeCloseTo(0.125));
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const smallEditor = await screen.findByRole('textbox', { name: 'Edit text' });
      await waitFor(() => {
        const expected = expectedRect();
        const actual = smallEditor.closest('.stagecraft-konva-inline-frame')?.getBoundingClientRect() ?? smallEditor.getBoundingClientRect();
        expect(Math.abs(actual.left - expected.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(actual.top - expected.y)).toBeLessThanOrEqual(1);
        expect(Math.abs(actual.width - expected.width)).toBeLessThanOrEqual(1);
        expect(Math.abs(actual.height - expected.height)).toBeLessThanOrEqual(1);
      });
      fireEvent.keyDown(smallEditor, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull());
      fireEvent.click(screen.getByRole('tab', { name: 'View' }));
      fireEvent.change(zoom, { target: { value: '400' } });
      fireEvent.keyDown(zoom, { key: 'Enter' });
      await waitFor(() => expect(stage.scaleX()).toBe(2));
      viewport.scrollLeft = 200;
      viewport.scrollTop = 100;
      fireEvent.scroll(viewport);
      await waitFor(() => expect(stageOriginMatchesPaper(stage, view.container)).toBe(true));
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const scrolledEditor = await screen.findByRole('textbox', { name: 'Edit text' });
      await waitFor(() => {
        const expected = expectedRect();
        const actual = scrolledEditor.closest('.stagecraft-konva-inline-frame')?.getBoundingClientRect() ?? scrolledEditor.getBoundingClientRect();
        expect(Math.abs(actual.left - expected.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(actual.top - expected.y)).toBeLessThanOrEqual(1);
        expect(Math.abs(actual.width - expected.width)).toBeLessThanOrEqual(1);
        expect(Math.abs(actual.height - expected.height)).toBeLessThanOrEqual(1);
      });
    } finally {
      act(() => view.editor.dispose());
      view.unmount();
    }
  });

  it('commits once on Enter or blur, inserts a newline on Shift+Enter, and Escape cancels without a revision', async () => {
    const view = await mount();
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      let editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Updated\nsecond line' } });
      fireEvent.keyDown(editor, { key: 'Enter', shiftKey: true });
      expect(screen.getByRole('textbox', { name: 'Edit text' }).value).toBe('Updated\nsecond line');
      const before = view.editor.getSnapshot().revision;
      fireEvent.keyDown(editor, { key: 'Enter' });
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull());
      expect(view.editor.getSnapshot().revision).toBe(before + 1);
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Updated\nsecond line');
      act(() => view.editor.undo());
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Canvas text');

      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Cancelled' } });
      const cancelRevision = view.editor.getSnapshot().revision;
      fireEvent.keyDown(editor, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull());
      expect(view.editor.getSnapshot().revision).toBe(cancelRevision);

      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Blur commit' } });
      fireEvent.blur(editor);
      await waitFor(() => expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Blur commit'));
    } finally {
      act(() => view.editor.dispose());
      view.unmount();
    }
  });

  it('keeps the inline editor open during a caret-driven viewport scroll at 400%', async () => {
    const view = await mount({ position: { x: 300, y: 80 } });
    try {
      fireEvent.click(screen.getByRole('tab', { name: 'View' }));
      const zoom = screen.getByRole('spinbutton', { name: 'Zoom' });
      fireEvent.change(zoom, { target: { value: '400' } });
      fireEvent.keyDown(zoom, { key: 'Enter' });
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      const viewport = view.container.querySelector('[data-konva-scroll-viewport]');
      const revision = view.editor.getSnapshot().revision;
      fireEvent.change(editor, { target: { value: `${editor.value} more words more words more words more words more words more words more words more words more words more words` } });
      editor.setSelectionRange(editor.value.length, editor.value.length);
      const maximumScrollLeft = viewport.scrollWidth - viewport.clientWidth;
      expect(maximumScrollLeft).toBeGreaterThan(0);
      const scrollDelivered = new Promise(resolve => viewport.addEventListener('scroll', resolve, { once: true }));
      await act(async () => { viewport.scrollLeft = maximumScrollLeft; await scrollDelivered; });
      expect(screen.getByRole('textbox', { name: 'Edit text' })).toBe(editor);
      expect(editor.value).toContain('more words');
      expect(view.editor.getSnapshot().revision).toBe(revision);
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('commits on zoom and slide change, while a focused viewport scroll keeps the draft until blur', async () => {
    const view = await mount({ twoSlides: true });
    try {
      const Konva = (await import('konva/lib/Core.js')).default;
      const stage = getStageForContainer(Konva, view.container);
      const node = stage.findOne('.text-1');
      act(() => node.fire('dblclick', { evt: new MouseEvent('dblclick') }));
      let editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Commit on zoom' } });
      const startRevision = view.editor.getSnapshot().revision;
      fireEvent.click(screen.getByRole('tab', { name: 'View' }));
      const zoom = screen.getByRole('spinbutton', { name: 'Zoom' });
      fireEvent.change(zoom, { target: { value: '200' } });
      fireEvent.keyDown(zoom, { key: 'Enter' });
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull());
      expect(view.editor.getSnapshot().revision).toBe(startRevision + 1);
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Commit on zoom');

      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Commit on scroll' } });
      const viewport = view.container.querySelector('[data-konva-scroll-viewport]');
      const scrollDelivered = new Promise(resolve => viewport.addEventListener('scroll', resolve, { once: true }));
      const previousScrollLeft = viewport.scrollLeft;
      const maxScrollLeft = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
      const targetScrollLeft = previousScrollLeft < maxScrollLeft ? previousScrollLeft + 1 : Math.max(0, previousScrollLeft - 1);
      await act(async () => {
        viewport.scrollLeft = targetScrollLeft;
        await scrollDelivered;
      });
      expect(viewport.scrollLeft).toBe(targetScrollLeft);
      expect(viewport.scrollLeft).not.toBe(previousScrollLeft);
      expect(screen.getByRole('textbox', { name: 'Edit text' })).toBe(editor);
      expect(view.editor.getSnapshot().revision).toBe(startRevision + 1);
      fireEvent.blur(editor);
      await waitFor(() => {
        expect(view.editor.getSnapshot().revision).toBe(startRevision + 2);
        expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull();
      });
      expect(view.editor.getSnapshot().revision).toBe(startRevision + 2);
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Commit on scroll');

      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Commit on slide change' } });
      fireEvent.click(screen.getByRole('button', { name: 'Slide 2' }));
      await waitFor(() => {
        expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull();
        expect(view.editor.getSnapshot().revision).toBe(startRevision + 3);
      });
      expect(view.editor.getSnapshot().revision).toBe(startRevision + 3);
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Commit on slide change');
    } finally {
      act(() => view.editor.dispose());
      view.unmount();
    }
  });

  it('keeps the inline editor focus frame at a constant CSS width through 50% and 400% zoom', async () => {
    const view = await mount();
    try {
      const Konva = (await import('konva/lib/Core.js')).default;
      const stage = getStageForContainer(Konva, view.container);
      const baseScale = stage.scaleX();
      for (const zoomValue of ['50', '400']) {
        fireEvent.click(screen.getByRole('tab', { name: 'View' }));
        const zoom = screen.getByRole('spinbutton', { name: 'Zoom' });
        fireEvent.change(zoom, { target: { value: zoomValue } });
        fireEvent.keyDown(zoom, { key: 'Enter' });
        await waitFor(() => expect(stage.scaleX()).toBeCloseTo(baseScale * Number(zoomValue) / 100));
        fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
        const editor = await screen.findByRole('textbox', { name: 'Edit text' });
        const frame = view.container.querySelector('.stagecraft-konva-inline-frame');
        const outlineDevicePx = Number.parseFloat(getComputedStyle(frame).outlineWidth) * window.devicePixelRatio;
        expect(outlineDevicePx).toBeCloseTo(2 * window.devicePixelRatio, 1);
        if (zoomValue === '400') {
          expect(editor.matches(':focus-visible')).toBe(true);
          const style = getComputedStyle(frame);
          expect(Number.parseFloat(style.outlineOffset)).toBe(-Number.parseFloat(style.outlineWidth));
        }
        fireEvent.keyDown(editor, { key: 'Escape' });
        await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull());
      }
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('keeps the focused inline editor outline on its border in the SVG surface', async () => {
    const { container, unmount } = render(<div className="stagecraft-presentation"><textarea autoFocus className="stagecraft-presentation-inline-editor" /></div>);
    try {
      const editor = container.querySelector('textarea');
      editor.focus();
      await waitFor(() => expect(editor.matches(':focus-visible')).toBe(true));
      const style = getComputedStyle(editor);
      expect(Number.parseFloat(style.outlineOffset)).toBe(-1);
      expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
      expect(style.outlineWidth).toBe('2px');
      expect(style.borderTopWidth).toBe('0px');
      expect(style.overflow).toBe('hidden');
      expect(style.appearance).toBe('none');
    } finally { unmount(); }
  });

  it('styles the SVG inline editor with the selected run and body insets', async () => {
    const view = await mount({
      surface: 'svg', fontSizePt: 32, typeface: 'Georgia', color: '#123456', bold: true, italic: true,
      bodyLayout: { insets: { top: 12700, right: 25400, bottom: 38100, left: 50800 } },
    });
    try {
      const run = view.container.querySelector('[data-run-id="r1"]');
      const body = run.closest('.stagecraft-presentation-object');
      const runStyle = getComputedStyle(run);
      const bodyStyle = getComputedStyle(body);
      fireEvent.doubleClick(run);
      const editor = await screen.findByRole('textbox', { name: 'Edit run text' });
      const style = getComputedStyle(editor);
      expect(style.fontFamily).toBe(runStyle.fontFamily);
      expect(style.fontSize).toBe(runStyle.fontSize);
      expect(style.fontWeight).toBe(runStyle.fontWeight);
      expect(style.fontStyle).toBe(runStyle.fontStyle);
      expect(style.color).toBe(runStyle.color);
      expect(style.paddingTop).toBe(bodyStyle.paddingTop);
      expect(style.paddingRight).toBe(bodyStyle.paddingRight);
      expect(style.paddingBottom).toBe(bodyStyle.paddingBottom);
      expect(style.paddingLeft).toBe(bodyStyle.paddingLeft);
      fireEvent.keyDown(editor, { key: 'Escape' });
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('aligns textarea pixels with canvas pixels with a missing local alias or no alias', async () => {
    const fontFace = document.createElement('style');
    document.head.append(fontFace);
    const Konva = (await import('konva/lib/Core.js')).default;
    const scenarios = [
      { name: 'missing face', typeface: 'Stagecraft Missing Font 918273' },
      { name: 'Calibri theme fallback', typeface: '+mn-lt', themeFonts: {
        major: { latin: 'Stagecraft Missing Major 918273', eastAsian: 'Stagecraft Missing EA 918273', complexScript: 'Stagecraft Missing CS 918273', supplemental: {} },
        minor: { latin: 'Calibri', eastAsian: 'Stagecraft Missing EA 918273', complexScript: 'Stagecraft Missing CS 918273', supplemental: {} },
      } },
    ];
    const aliasCases = [
      { name: 'unavailable local alias', css: '@font-face { font-family: Carlito; src: local("Stagecraft Missing Local Face 918273"); }' },
      { name: 'no local alias', css: '' },
    ];
    const measurements = [];
    try {
      for (const aliasCase of aliasCases) {
        fontFace.textContent = aliasCase.css;
        for (const scenario of scenarios) for (const zoomValue of [50, 100, 200, 400]) {
        const model = makeEditor({
          size: { width: 12192000, height: 6858000 }, fontSizePt: 24, text: 'Text',
          typeface: scenario.typeface, themeFonts: scenario.themeFonts, bodyLayout: { anchor: 'top' }, position: { x: 0, y: 0 },
        });
        const snapshot = model.getSnapshot().document;
        const sceneResult = buildCanonicalScene(snapshot, 'slide-1');
        expect(sceneResult.status, JSON.stringify(sceneResult.diagnostics)).toBe('ready');
        const scene = sceneResult.scene;
        const node = scene.nodes[0];
        const text = node.paint.text;
        const body = text.body;
        const inlineEdit = { objectId: node.id, runId: node.textIds[0].runIds[0], draft: body.paragraphs[0].runs[0].text };
        const shell = props => <div style={{ width: 1000, height: 760 }}><KonvaSurfaceShell
          scene={scene} revision={0} ownerKey="baseline-test" policyKey="baseline-test" selectionId={null}
          zoom={zoomValue} onUseSvg={() => {}} onSelect={() => {}} {...props}
        /></div>;
        const view = render(shell({ inlineEdit: null }));
        try {
          const stage = getStageForContainer(Konva, view.container);
          await waitFor(() => expect(stage.width()).toBeGreaterThan(0));
          const paintNode = stage.findOne(`.${node.id}`);
          stage.draw();
          let canvasInk;
          await waitFor(() => {
            canvasInk = readCanvasInkBox(paintNode);
            expect(canvasInk.count).toBeGreaterThan(0);
          });
          view.rerender(shell({ inlineEdit }));
          const editor = await screen.findByRole('textbox', { name: 'Edit text' });
          await waitFor(() => expect(readCanvasInkBox(paintNode).count).toBe(0));
          editor.setSelectionRange(editor.value.length, editor.value.length);
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const editorRect = editor.getBoundingClientRect();
          const overlayInk = await readElementScreenshotInkBox(editor);
          const overlayTop = editorRect.top + overlayInk.top / overlayInk.ratio;
          const deltaDevicePx = Math.round((overlayTop - canvasInk.top) * window.devicePixelRatio);
          measurements.push({ alias: aliasCase.name, face: scenario.name, zoomValue, scale: stage.scaleX(), deltaDevicePx, overlayInk, canvasInk, editorRect });
        } finally {
          model.dispose();
          view.unmount();
        }
      }
      }
      expect(measurements.filter(item => Math.abs(item.deltaDevicePx) > 1)).toEqual([]);
      expect(measurements).toHaveLength(16);
    } finally { fontFace.remove(); }
  });

  it('hides only edited SVG object text while preserving its fill', async () => {
    const view = await mount({ surface: 'svg', type: 'shape', color: '#172033' });
    try {
      const object = view.container.querySelector('[data-object-id="text-1"]');
      const fill = object.querySelector('rect');
      const run = object.querySelector('[data-run-id="r1"]');
      expect(fill).toHaveAttribute('fill', '#ffffff');
      expect(run).toBeVisible();

      fireEvent.doubleClick(run);
      const editor = await screen.findByRole('textbox', { name: 'Edit run text' });
      await waitFor(() => expect(getComputedStyle(run).visibility).toBe('hidden'));
      expect(fill).toHaveAttribute('fill', '#ffffff');
      expect(editor.value).toBe('Canvas text');
      expect(getComputedStyle(editor).backgroundColor).toBe('rgba(0, 0, 0, 0)');

      fireEvent.keyDown(editor, { key: 'Escape' });
      await waitFor(() => expect(getComputedStyle(run).visibility).toBe('visible'));
      expect(fill).toHaveAttribute('fill', '#ffffff');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('hides the Transformer for the edited object and restores it on commit and cancel', async () => {
    const view = await mount();
    try {
      const Konva = (await import('konva/lib/Core.js')).default;
      const transformer = () => getStageForContainer(Konva, view.container).findOne('Transformer');
      fireEvent.click(screen.getByRole('button', { name: 'Select object text-1' }));
      await waitFor(() => expect(transformer().nodes()).toHaveLength(1));

      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      let editor = await screen.findByRole('textbox', { name: 'Edit text' });
      await waitFor(() => expect(transformer().nodes()).toEqual([]));
      fireEvent.keyDown(editor, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull());
      await waitFor(() => {
        const currentStage = getStageForContainer(Konva, view.container);
        expect(currentStage.findOne('Transformer').nodes()).toEqual([currentStage.findOne('.text-1')]);
      });

      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      editor = await screen.findByRole('textbox', { name: 'Edit text' });
      await waitFor(() => expect(transformer().nodes()).toEqual([]));
      fireEvent.change(editor, { target: { value: 'Committed without handles' } });
      fireEvent.keyDown(editor, { key: 'Enter' });
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull());
      await waitFor(() => {
        const currentStage = getStageForContainer(Konva, view.container);
        expect(currentStage.findOne('Transformer').nodes()).toEqual([currentStage.findOne('.text-1')]);
      });
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('keeps an inline draft visible when an external edit changes the same run', async () => {
    const view = await mountEditor(makeNativeEditor());
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Local draft' } });
      act(() => view.editor.dispatch('document.setRunText', { runId: 'r1', text: 'External same-run edit' }));
      const currentEditor = await screen.findByRole('textbox', { name: /Edit (text|run text)/ });
      expect(currentEditor.value).toBe('Local draft');
      expect(currentEditor).toHaveAttribute('aria-label', 'Edit run text');
      expect(screen.getByRole('status')).toHaveAttribute('data-diagnostic-code', 'native-appearance-proof-missing');
      expect(screen.getByRole('alert').textContent).toBe(INLINE_TEXT_CONFLICT_MESSAGE);
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('External same-run edit');

      const revision = view.editor.getSnapshot().revision;
      fireEvent.keyDown(currentEditor, { key: 'Enter' });
      await waitFor(() => expect(screen.queryByRole('textbox', { name: /Edit (text|run text)/ })).toBeNull());
      expect(view.editor.getSnapshot().revision).toBe(revision + 1);
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Local draft');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('keeps an unrelated-change draft visible and reports the checked commit conflict', async () => {
    const view = await mountEditor(makeNativeEditor({ twoObjects: true }));
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Local draft' } });
      act(() => view.editor.dispatch('document.setRunText', { runId: 'r2', text: 'External other-object edit' }));
      const currentEditor = await screen.findByRole('textbox', { name: /Edit (text|run text)/ });
      expect(currentEditor.value).toBe('Local draft');
      expect(currentEditor).toHaveAttribute('aria-label', 'Edit run text');
      expect(screen.getByRole('status')).toHaveAttribute('data-diagnostic-code', 'native-appearance-proof-missing');
      expect(view.editor.getSnapshot().document.slides[0].objects[1].text.paragraphs[0].runs[0].text).toBe('External other-object edit');

      const revision = view.editor.getSnapshot().revision;
      fireEvent.keyDown(currentEditor, { key: 'Enter', ctrlKey: true });
      await waitFor(() => expect(screen.queryByRole('textbox', { name: /Edit (text|run text)/ })).toBeNull());
      expect(view.editor.getSnapshot().revision).toBe(revision + 1);
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Local draft');
      expect(view.editor.getSnapshot().document.slides[0].objects[1].text.paragraphs[0].runs[0].text).toBe('External other-object edit');
      expect(screen.queryByRole('alert')).toBeNull();
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('matches a rotated text node centre, angle and rotated bounding box', async () => {
    const view = await mount({ rotation: 30 });
    try {
      const Konva = (await import('konva/lib/Core.js')).default;
      const stage = getStageForContainer(Konva, view.container);
      const node = stage.findOne('.text-1');
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      await waitFor(() => {
        const actual = editor.closest('.stagecraft-konva-inline-frame')?.getBoundingClientRect() ?? editor.getBoundingClientRect();
        const nodeRect = node.getClientRect();
        const stageRect = stage.container().getBoundingClientRect();
        expect(Math.abs((actual.left + actual.width / 2) - (stageRect.left + nodeRect.x + nodeRect.width / 2)), JSON.stringify({ actual: [actual.left, actual.top, actual.width, actual.height], node: [nodeRect.x, nodeRect.y, nodeRect.width, nodeRect.height], stage: [stageRect.left, stageRect.top, stageRect.width, stageRect.height], scale: [stage.scaleX(), stage.scaleY()], overlay: [editor.style.left, editor.style.top, editor.style.width, editor.style.height] })).toBeLessThanOrEqual(1.5);
        expect(Math.abs((actual.top + actual.height / 2) - (stageRect.top + nodeRect.y + nodeRect.height / 2))).toBeLessThanOrEqual(1.5);
        expect(Math.abs(actual.width - nodeRect.width)).toBeLessThanOrEqual(1.5);
        expect(Math.abs(actual.height - nodeRect.height)).toBeLessThanOrEqual(1.5);
      });
      const transform = getComputedStyle(editor.closest('.stagecraft-konva-inline-frame')).transform.match(/matrix\(([^)]+)\)/)?.[1].split(',').map(Number);
      expect(transform).toBeTruthy();
      expect(Math.atan2(transform[1], transform[0]) * 180 / Math.PI).toBeCloseTo(30, 1);
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('replaces an external same-run edit when the conflicted draft is committed with Enter', async () => {
    const view = await mountEditor(makeNativeEditor());
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'My local draft' } });
      act(() => view.editor.dispatch('document.setRunText', { runId: 'r1', text: 'External latest text' }));
      const currentEditor = await screen.findByRole('textbox', { name: /Edit (text|run text)/ });
      await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/changed elsewhere/i));
      expect(screen.getByRole('alert').textContent).toBe(INLINE_TEXT_CONFLICT_MESSAGE);
      const revision = view.editor.getSnapshot().revision;

      fireEvent.keyDown(currentEditor, { key: 'Enter' });
      await waitFor(() => expect(screen.queryByRole('textbox', { name: /Edit (text|run text)/ })).toBeNull());
      expect(view.editor.getSnapshot().revision).toBe(revision + 1);
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('My local draft');
      expect(screen.queryByRole('alert')).toBeNull();
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('shows a distinct confirmation alert after the external text changes again', async () => {
    const view = await mountEditor(makeNativeEditor());
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'My local draft' } });
      act(() => view.editor.dispatch('document.setRunText', { runId: 'r1', text: 'External first text' }));
      const currentEditor = await screen.findByRole('textbox', { name: /Edit (text|run text)/ });
      const initialAlert = (await screen.findByRole('alert')).textContent;
      expect(initialAlert).toBe(INLINE_TEXT_CONFLICT_MESSAGE);

      act(() => view.editor.dispatch('document.setRunText', { runId: 'r1', text: 'External newer text' }));
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(INLINE_TEXT_ACKNOWLEDGE_MESSAGE));

      const revision = view.editor.getSnapshot().revision;
      fireEvent.keyDown(currentEditor, { key: 'Enter' });
      await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
      expect(screen.getByRole('alert').textContent).toBe(INLINE_TEXT_CONFIRM_MESSAGE);
      expect(screen.getByRole('alert').textContent).not.toBe(initialAlert);
      expect(view.editor.getSnapshot().revision).toBe(revision);
      fireEvent.keyDown(currentEditor, { key: 'Enter' });
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull());
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('My local draft');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('keeps the external same-run edit when a conflicted draft is cancelled with Escape', async () => {
    const view = await mountEditor(makeNativeEditor());
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Discard this draft' } });
      act(() => view.editor.dispatch('document.setRunText', { runId: 'r1', text: 'External wins on cancel' }));
      const currentEditor = await screen.findByRole('textbox', { name: /Edit (text|run text)/ });
      await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/changed elsewhere/i));
      const revision = view.editor.getSnapshot().revision;

      fireEvent.keyDown(currentEditor, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('textbox', { name: /Edit (text|run text)/ })).toBeNull());
      expect(view.editor.getSnapshot().revision).toBe(revision);
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('External wins on cancel');
      expect(screen.queryByRole('alert')).toBeNull();
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('keeps the external same-run edit and draft open when a conflicted draft blurs', async () => {
    const view = await mountEditor(makeNativeEditor());
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Blurred local draft' } });
      act(() => view.editor.dispatch('document.setRunText', { runId: 'r1', text: 'External latest text' }));
      const currentEditor = await screen.findByRole('textbox', { name: /Edit (text|run text)/ });
      await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/changed elsewhere/i));
      const revision = view.editor.getSnapshot().revision;

      fireEvent.blur(currentEditor);
      expect(screen.getByRole('textbox', { name: /Edit (text|run text)/ }).value).toBe('Blurred local draft');
      expect(screen.getByRole('alert').textContent).toBe(INLINE_TEXT_CONFLICT_MESSAGE);
      expect(view.editor.getSnapshot().revision).toBe(revision);
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('External latest text');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('keeps the Konva editor mounted and commits after an authored other-object edit', async () => {
    const view = await mount({ twoObjects: true });
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Konva draft' } });
      act(() => view.editor.dispatch('document.setRunText', { runId: 'r2', text: 'Edited second object' }));

      const currentEditor = await screen.findByRole('textbox', { name: 'Edit text' });
      expect(currentEditor).toHaveAttribute('aria-label', 'Edit text');
      expect(view.container.querySelector('.stagecraft-konva-stage-viewport canvas')).not.toBeNull();
      expect(screen.queryByRole('textbox', { name: 'Edit run text' })).toBeNull();
      expect(currentEditor.value).toBe('Konva draft');
      const revision = view.editor.getSnapshot().revision;
      fireEvent.keyDown(currentEditor, { key: 'Enter' });

      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull());
      expect(view.editor.getSnapshot().revision).toBe(revision + 1);
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Konva draft');
      expect(view.editor.getSnapshot().document.slides[0].objects[1].text.paragraphs[0].runs[0].text).toBe('Edited second object');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('cancels a conflicted draft and clears its alert when another object is selected', async () => {
    const view = await mountEditor(makeNativeEditor({ twoObjects: true }));
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Discard on navigation' } });
      act(() => view.editor.dispatch('document.setRunText', { runId: 'r1', text: 'External stays' }));
      await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/changed elsewhere/i));

      fireEvent.click(screen.getByRole('button', { name: 'Select object text-2' }));
      expect(screen.queryByRole('textbox', { name: /Edit (text|run text)/ })).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('External stays');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('cancels a conflicted draft when another inline target starts and focuses the new editor', async () => {
    const view = await mount({ twoObjects: true });
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const firstEditor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(firstEditor, { target: { value: 'Discard first draft' } });
      act(() => view.editor.dispatch('document.setRunText', { runId: 'r1', text: 'External first' }));
      await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/changed elsewhere/i));

      const secondObject = screen.getByRole('button', { name: 'Select object text-2' });
      fireEvent.click(secondObject);
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-2' }), { key: 'Enter' });
      const secondEditor = await screen.findByRole('textbox', { name: 'Edit text' });
      expect(secondEditor).not.toBe(firstEditor);
      expect(secondEditor).toHaveValue('Canvas text');
      expect(document.activeElement).toBe(secondEditor);
      expect(secondEditor.selectionStart).toBe(0);
      expect(secondEditor.selectionEnd).toBe('Canvas text'.length);
      expect(screen.queryByRole('alert')).toBeNull();
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('External first');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('cancels a conflicted draft on slide navigation and clears the alert', async () => {
    const view = await mount({ twoSlides: true });
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Discard on slide change' } });
      act(() => view.editor.dispatch('document.setRunText', { runId: 'r1', text: 'External slide text' }));
      await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/changed elsewhere/i));

      fireEvent.click(screen.getByRole('button', { name: 'Slide 2' }));
      expect(screen.queryByRole('textbox', { name: /Edit (text|run text)/ })).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('External slide text');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('does not overwrite a second unseen external edit on the first Enter', async () => {
    const view = await mount();
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'My draft' } });
      act(() => view.editor.dispatch('document.setRunText', { runId: 'r1', text: 'First external text' }));
      await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/changed elsewhere/i));
      act(() => view.editor.dispatch('document.setRunText', { runId: 'r1', text: 'Second external text' }));
      const currentEditor = screen.getByRole('textbox', { name: /Edit (text|run text)/ });
      const revision = view.editor.getSnapshot().revision;

      fireEvent.keyDown(currentEditor, { key: 'Enter' });
      expect(screen.getByRole('textbox', { name: /Edit (text|run text)/ })).toHaveValue('My draft');
      expect(screen.getByRole('alert').textContent).toBe(INLINE_TEXT_CONFIRM_MESSAGE);
      expect(view.editor.getSnapshot().revision).toBe(revision);
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Second external text');

      fireEvent.keyDown(screen.getByRole('textbox', { name: /Edit (text|run text)/ }), { key: 'Enter' });
      await waitFor(() => expect(screen.queryByRole('textbox', { name: /Edit (text|run text)/ })).toBeNull());
      expect(view.editor.getSnapshot().revision).toBe(revision + 1);
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('My draft');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('closes quietly when the external same-run text already equals the draft', async () => {
    const view = await mount();
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Same result' } });
      act(() => view.editor.dispatch('document.setRunText', { runId: 'r1', text: 'Same result' }));
      await waitFor(() => expect(screen.queryByRole('textbox', { name: /Edit (text|run text)/ })).toBeNull());
      expect(screen.queryByRole('alert')).toBeNull();
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Same result');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('tracks scroll while a conflicted inline editor remains open', async () => {
    const view = await mount();
    try {
      fireEvent.click(screen.getByRole('tab', { name: 'View' }));
      const zoom = screen.getByRole('spinbutton', { name: 'Zoom' });
      fireEvent.change(zoom, { target: { value: '400' } });
      fireEvent.keyDown(zoom, { key: 'Enter' });
      const select = screen.getByRole('button', { name: 'Select object text-1' });
      fireEvent.keyDown(select, { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Draft while scrolling' } });
      act(() => view.editor.dispatch('document.setRunText', { runId: 'r1', text: 'External while scrolling' }));
      await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/changed elsewhere/i));

      const viewport = view.container.querySelector('[data-konva-scroll-viewport]');
      await new Promise(resolve => requestAnimationFrame(resolve));
      const scrollDelivered = new Promise(resolve => viewport.addEventListener('scroll', resolve, { once: true }));
      viewport.scrollLeft = 120;
      viewport.scrollTop = 180;
      await act(async () => {
        fireEvent.scroll(viewport);
        await scrollDelivered;
      });
      const inline = screen.getByRole('textbox', { name: 'Edit text' });
      const Konva = (await import('konva/lib/Core.js')).default;
      const stage = getStageForContainer(Konva, view.container);
      const node = stage.findOne('.text-1');
      await waitFor(() => {
        expect(stageOriginMatchesPaper(stage, view.container)).toBe(true);
      });
      const afterRect = inline.closest('.stagecraft-konva-inline-frame')?.getBoundingClientRect() ?? inline.getBoundingClientRect();
      const nodeRect = node.getClientRect();
      const stageRect = stage.container().getBoundingClientRect();
      expect(Math.abs(afterRect.left + afterRect.width / 2 - (stageRect.left + nodeRect.x + nodeRect.width / 2)), JSON.stringify({ afterRect, nodeRect, stageRect, scroll: [viewport.scrollLeft, viewport.scrollTop] })).toBeLessThanOrEqual(1.5);
      expect(Math.abs(afterRect.top + afterRect.height / 2 - (stageRect.top + nodeRect.y + nodeRect.height / 2)), JSON.stringify({ afterRect, nodeRect, stageRect, scroll: [viewport.scrollLeft, viewport.scrollTop] })).toBeLessThanOrEqual(1.5);
      expect(inline.value).toBe('Draft while scrolling');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('keeps text styling in slide units when a conflicted draft is zoomed', async () => {
    const view = await mount({ fontSizePt: 22, bodyLayout: { insets: { left: 19050, top: 9525 } } });
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Draft across zoom' } });
      act(() => view.editor.dispatch('document.setRunText', { runId: 'r1', text: 'External across zoom' }));
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/changed elsewhere/i));
      const initialFontSize = Number.parseFloat(getComputedStyle(editor).fontSize);
      fireEvent.click(screen.getByRole('tab', { name: 'View' }));
      const zoom = screen.getByRole('spinbutton', { name: 'Zoom' });
      fireEvent.change(zoom, { target: { value: '400' } });
      fireEvent.keyDown(zoom, { key: 'Enter' });
      await waitFor(() => expect(screen.getByRole('textbox', { name: 'Edit text' })).toBe(editor));
      expect(Number.parseFloat(getComputedStyle(editor).fontSize)).toBeCloseTo(initialFontSize * 4, 1);
      const Konva = (await import('konva/lib/Core.js')).default;
      const stage = getStageForContainer(Konva, view.container);
      const node = stage.findOne('.text-1');
      await waitFor(() => {
        const box = editor.closest('.stagecraft-konva-inline-frame')?.getBoundingClientRect() ?? editor.getBoundingClientRect();
        const nodeBox = node.getClientRect();
        const stageBox = stage.container().getBoundingClientRect();
        expect(box.width).toBeCloseTo(nodeBox.width, 0);
        expect(box.height).toBeCloseTo(nodeBox.height, 0);
        expect(box.left + box.width / 2).toBeCloseTo(stageBox.left + nodeBox.x + nodeBox.width / 2, 0);
      });
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('styles the inline editor from the selected run and paragraph at 50% and 400%', async () => {
    const missingFace = 'Stagecraft Missing Font 918273';
    const view = await mount({ fontSizePt: 44, typeface: missingFace, color: '#123456', bold: true, italic: true, alignment: 'center', bodyLayout: { insets: { top: 12700, right: 25400, bottom: 38100, left: 50800 } } });
    try {
      fireEvent.click(screen.getByRole('tab', { name: 'View' }));
      for (const zoomValue of [50, 400]) {
        const zoom = screen.getByRole('spinbutton', { name: 'Zoom' });
        fireEvent.change(zoom, { target: { value: String(zoomValue) } });
        fireEvent.keyDown(zoom, { key: 'Enter' });
        fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
        const editor = await screen.findByRole('textbox', { name: 'Edit text' });
        const Konva = (await import('konva/lib/Core.js')).default;
        const stage = getStageForContainer(Konva, view.container);
        expect(parseFloat(getComputedStyle(editor).fontSize)).toBeCloseTo(44 * 96 / 72 * stage.scaleX(), 1);
        const style = getComputedStyle(editor);
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const overlayWidth = context.measureText(editor.value).width;
        context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${canvasFont(missingFace)}`;
        expect(overlayWidth).toBeCloseTo(context.measureText(editor.value).width, 3);
        expect(getComputedStyle(editor).textAlign).toBe('center');
        expect(getComputedStyle(editor).color).toBe('rgb(18, 52, 86)');
        expect(getComputedStyle(editor).fontWeight).toBe('700');
        expect(getComputedStyle(editor).fontStyle).toBe('italic');
        expect(parseFloat(getComputedStyle(editor).paddingLeft)).toBeCloseTo(50800 / 9525 * stage.scaleX(), 1);
        fireEvent.keyDown(editor, { key: 'Escape' });
        await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull());
      }
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('measures the fallback font stack as the canvas painter does', async () => {
    const missingFace = 'Stagecraft Missing Font 918273';
    const view = await mount({ fontSizePt: 37, typeface: missingFace });
    try {
      view.container.querySelector('.stagecraft-presentation').style.fontFamily = 'serif';
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      const style = getComputedStyle(editor);
      const measureDom = family => {
        const span = document.createElement('span');
        span.textContent = 'Wiiii WWWW iiiii';
        Object.assign(span.style, {
          position: 'fixed', left: '-10000px', top: '0', whiteSpace: 'pre',
          fontFamily: family, fontSize: style.fontSize, fontWeight: style.fontWeight, fontStyle: style.fontStyle,
          letterSpacing: style.letterSpacing,
        });
        document.body.append(span);
        const width = span.getBoundingClientRect().width;
        span.remove();
        return width;
      };
      const painterWidth = measureDom(canvasFont(missingFace));
      const bareFaceWidth = measureDom(missingFace);
      const overlayWidth = measureDom(style.fontFamily);
      const inheritedSerifWidth = measureDom('serif');
      expect(Math.abs(painterWidth - bareFaceWidth)).toBeGreaterThan(1);
      expect(Math.abs(painterWidth - inheritedSerifWidth)).toBeGreaterThan(1);
      expect(overlayWidth).toBeCloseTo(painterWidth, 1);
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('keeps a native text-box fill visible and uses transparent, token-driven editor chrome', async () => {
    const view = await mountEditor(makeNativeEditor({ filled: true }));
    try {
      const viewport = view.container.querySelector('[data-konva-scroll-viewport]');
      viewport.style.height = '540px';
      viewport.style.flex = 'none';
      const Konva = (await import('konva/lib/Core.js')).default;
      const stage = getStageForContainer(Konva, view.container);
      const scene = buildCanonicalScene(view.editor.getSnapshot().document, 'slide-1').scene;
      await waitFor(() => expect(stage.height()).toBe(expectedStageLayout(view.container, scene, 100, true).stageHeight));
      const node = stage.findOne('.text-1');
      const point = node.getAbsoluteTransform().point({ x: node.width() - 12, y: node.height() - 12 });
      const layerCanvases = [...stage.container().querySelectorAll('canvas')];
      const readPixels = () => layerCanvases.map(canvas => {
        const ratio = canvas.width / stage.width();
        if (point.x * ratio >= canvas.width || point.y * ratio >= canvas.height) return null;
        return Array.from(canvas.getContext('2d').getImageData(Math.round(point.x * ratio), Math.round(point.y * ratio), 1, 1).data);
      });
      const readFill = () => readPixels().some(pixel => pixel?.[0] === 229 && pixel[1] === 57 && pixel[2] === 53 && pixel[3] === 255);
      stage.draw();
      await waitFor(() => expect(readFill()).toBe(true));
      expect(readCanvasInkBox(node).count).toBeGreaterThan(0);
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      await waitFor(() => expect(readCanvasInkBox(node).count).toBe(0));
      await waitFor(() => expect(readFill()).toBe(true));
      const style = getComputedStyle(editor);
      expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
      expect(style.resize).toBe('none');
      expect(style.overflow).toBe('hidden');
      expect(style.appearance).toBe('none');
      expect(style.caretColor).toBe('rgb(17, 34, 51)');
      expect(getComputedStyle(editor, '::selection').backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
      const frameStyle = getComputedStyle(view.container.querySelector('.stagecraft-konva-inline-frame'));
      expect(frameStyle.outlineWidth).toBe('2px');
      expect(frameStyle.outlineColor).toBe('rgb(37, 99, 235)');
      const outlineHex = `#${frameStyle.outlineColor.match(/\d+/g).map(value => Number(value).toString(16).padStart(2, '0')).join('')}`;
      expect((1.05) / (luminance(outlineHex) + 0.05)).toBeGreaterThanOrEqual(3);
      fireEvent.keyDown(editor, { key: 'Escape' });
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('redraws a plain inline-edited text node without its old canvas glyphs', async () => {
    const view = await mountEditor(makeNativeEditor());
    try {
      const viewport = view.container.querySelector('[data-konva-scroll-viewport]');
      viewport.style.height = '540px';
      viewport.style.flex = 'none';
      const Konva = (await import('konva/lib/Core.js')).default;
      const stage = getStageForContainer(Konva, view.container);
      const scene = buildCanonicalScene(view.editor.getSnapshot().document, 'slide-1').scene;
      await waitFor(() => expect(stage.height()).toBe(expectedStageLayout(view.container, scene, 100, true).stageHeight));
      const node = stage.findOne('.text-1');
      stage.draw();
      await waitFor(() => expect(readCanvasInkBox(node).count).toBeGreaterThan(0));
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      await screen.findByRole('textbox', { name: 'Edit text' });
      await waitFor(() => expect(readCanvasInkBox(node).count).toBe(0));
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('shows the inspector or standard-view notice when inline editing is unavailable', async () => {
    const view = await mountEditor(makeEditor(), { source: { capabilities: { readOnly: false, edits: ['run-range-format'] } }, showAttributePanel: true });
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      expect(await screen.findByRole('status')).toHaveTextContent('Text editing is available in the inspector or the standard view.');
      const rangeControl = await screen.findByLabelText('Select text range');
      await waitFor(() => expect(document.activeElement).toBe(rangeControl));
      expect(rangeControl).toHaveAttribute('data-range-control');
      expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull();
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('uses canvas text metrics and resolved theme faces at 16:9 and 4:3 slide sizes', async () => {
    const themeFonts = {
      major: { latin: 'Georgia', eastAsian: 'Yu Gothic', complexScript: 'Amiri', supplemental: {} },
      minor: { latin: 'Aptos', eastAsian: 'Meiryo', complexScript: 'Arial', supplemental: {} },
    };
    for (const size of [
      { width: 12192000, height: 6858000 },
      { width: 9144000, height: 6858000 },
    ]) {
      const view = await mount({ size, themeFonts, fontSizePt: 24, typeface: '+mn-lt' });
      try {
        const scene = buildCanonicalScene(view.editor.getSnapshot().document, 'slide-1').scene;
        const bodyRun = scene.nodes[0].paint.text.body.paragraphs[0].runs[0];
        fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
        const editor = await screen.findByRole('textbox', { name: 'Edit text' });
        const stage = getStageForContainer((await import('konva/lib/Core.js')).default, view.container);
        const expectedPx = bodyRun.fontSizePt * 96 / 72 * stage.scaleX();
        expect(parseFloat(getComputedStyle(editor).fontSize)).toBeCloseTo(expectedPx, 2);
        expect(getComputedStyle(editor).fontFamily).toContain('Aptos');
        fireEvent.keyDown(editor, { key: 'Escape' });
        await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull());
      } finally { act(() => view.editor.dispose()); view.unmount(); }
    }
  });

  it('re-measures the one-device-pixel inline baseline inset when the display DPR changes', async () => {
    const previousRatio = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    const previousMatchMedia = window.matchMedia;
    const listeners = new Set();
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1 });
    window.matchMedia = vi.fn(query => ({
      media: query,
      matches: true,
      addEventListener: (_type, callback) => { listeners.add(callback); },
      removeEventListener: (_type, callback) => { listeners.delete(callback); },
    }));
    const scene = buildCanonicalScene(makeEditor({}).getSnapshot().document, 'slide-1').scene;
    const node = scene.nodes[0];
    const inlineEdit = { objectId: node.id, runId: node.textIds[0].runIds[0], draft: node.paint.text.body.paragraphs[0].runs[0].text };
    const shell = props => <div style={{ width: 1000, height: 760 }}><KonvaSurfaceShell
      scene={scene} revision={0} ownerKey="dpr-inset" policyKey="dpr-inset" selectionId={null}
      zoom={100} onUseSvg={() => {}} onSelect={() => {}} {...props}
    /></div>;
    const view = render(shell({ inlineEdit }));
    try {
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      let atOneDevicePixel;
      await waitFor(() => {
        atOneDevicePixel = parseFloat(getComputedStyle(editor).paddingTop);
        expect(atOneDevicePixel).toBeGreaterThan(0);
      });
      // The inset is 1/dpr, so moving the window to a DPR 2 display must re-measure it 0.5 px smaller.
      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 });
      act(() => { for (const listener of [...listeners]) listener(); });
      await waitFor(() => expect(parseFloat(getComputedStyle(editor).paddingTop)).toBeCloseTo(atOneDevicePixel - 0.5, 3));
    } finally {
      view.unmount();
      window.matchMedia = previousMatchMedia;
      if (previousRatio) Object.defineProperty(window, 'devicePixelRatio', previousRatio);
      else delete window.devicePixelRatio;
    }
  });

  it('does not render the Konva stage when typing into a 256-object slide', async () => {
    const view = await mount({ objectCount: 256 });
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      // Wait for the render count itself to stop moving rather than for a guessed 80 ms: opening the
      // editor re-renders the shell, and any commit still in flight must land before the probe is
      // zeroed or it would be attributed to typing.
      let previousRenders = -1;
      let stableFrames = 0;
      for (let frame = 0; frame < 120 && stableFrames < 3; frame += 1) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        if (stageRenderProbe.renders === previousRenders) stableFrames += 1;
        else { previousRenders = stageRenderProbe.renders; stableFrames = 0; }
      }
      expect(stableFrames, 'stage renders never settled').toBeGreaterThanOrEqual(3);
      stageRenderProbe.renders = 0;
      fireEvent.change(editor, { target: { value: 'a longer draft that exercises many keystrokes' } });
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      expect(editor).toHaveValue('a longer draft that exercises many keystrokes');
      expect(stageRenderProbe.renders).toBe(0);
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('drops a conflicted inline edit when selection changes through the inspector path', async () => {
    const view = await mountEditor(makeEditor({ twoObjects: true }), { selectionHarness: true });
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Discard conflicted draft' } });
      act(() => view.editor.dispatch('document.setRunText', { runId: 'r1', text: 'External text stays' }));
      await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/changed elsewhere/i));

      fireEvent.click(screen.getByRole('button', { name: 'Inspector select text-2' }));
      expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('External text stays');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('shows a stale setRunText failure as an alert and preserves the Enter draft', async () => {
    const view = await mountEditor(makeEditor({ authorize: () => { throw Object.assign(new Error('STALE_REVISION'), { code: 'STALE_REVISION' }); } }));
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Keep this stale draft' } });
      fireEvent.keyDown(editor, { key: 'Enter' });
      expect(await screen.findByRole('alert')).toHaveTextContent('STALE_REVISION');
      expect(screen.getByRole('textbox', { name: 'Edit text' })).toHaveValue('Keep this stale draft');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('keeps a rejected Enter draft open and commits it once on retry', async () => {
    let rejectNext = true;
    const view = await mountEditor(makeEditor({ authorize: () => {
      if (rejectNext) { rejectNext = false; return false; }
      return true;
    } }));
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Retry this draft' } });
      const revision = view.editor.getSnapshot().revision;
      fireEvent.keyDown(editor, { key: 'Enter' });
      expect(await screen.findByRole('alert')).toHaveTextContent('UNAUTHORIZED');
      const preservedEditor = screen.getByRole('textbox', { name: 'Edit text' });
      expect(preservedEditor.value).toBe('Retry this draft');
      expect(view.editor.getSnapshot().revision).toBe(revision);

      fireEvent.keyDown(preservedEditor, { key: 'Enter' });
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull());
      expect(view.editor.getSnapshot().revision).toBe(revision + 1);
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Retry this draft');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('allows blur to commit after a rejected Enter attempt', async () => {
    let rejectNext = true;
    const view = await mountEditor(makeEditor({ authorize: () => {
      if (rejectNext) { rejectNext = false; return false; }
      return true;
    } }));
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Blur after rejected Enter' } });
      const revision = view.editor.getSnapshot().revision;
      fireEvent.keyDown(editor, { key: 'Enter' });
      expect(await screen.findByRole('alert')).toHaveTextContent('UNAUTHORIZED');
      fireEvent.blur(editor);
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull());
      expect(view.editor.getSnapshot().revision).toBe(revision + 1);
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Blur after rejected Enter');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it.each([
    ['Ctrl', { ctrlKey: true }],
    ['Cmd', { metaKey: true }],
  ])('allows blur to retry after a rejected %s+Enter commit in SVG view', async (_modifier, modifier) => {
    let rejectNext = true;
    const editor = makeEditor({ authorize: () => {
      if (rejectNext) { rejectNext = false; return false; }
      return true;
    } });
    const view = await mountEditor(editor, { surface: 'svg' });
    try {
      fireEvent.doubleClick(view.container.querySelector('[data-run-id="r1"]'));
      const textarea = await screen.findByRole('textbox', { name: 'Edit run text' });
      fireEvent.change(textarea, { target: { value: `Blur after rejected ${_modifier}+Enter` } });
      const revision = editor.getSnapshot().revision;

      fireEvent.keyDown(textarea, { key: 'Enter', ...modifier });
      expect(await screen.findByRole('alert')).toHaveTextContent('UNAUTHORIZED');
      expect(editor.getSnapshot().revision).toBe(revision);
      expect(screen.getByRole('textbox', { name: 'Edit run text' })).toHaveValue(`Blur after rejected ${_modifier}+Enter`);

      fireEvent.blur(textarea);
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit run text' })).toBeNull());
      expect(editor.getSnapshot().revision).toBe(revision + 1);
      expect(editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe(`Blur after rejected ${_modifier}+Enter`);
    } finally { act(() => editor.dispose()); view.unmount(); }
  });

  it('commits a clean inline draft when selection changes programmatically', async () => {
    const view = await mount({ twoObjects: true, selectionHarness: true });
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Commit on selection' } });
      fireEvent.click(screen.getByRole('button', { name: 'Inspector select text-2' }));
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull());
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Commit on selection');
      expect(view.editor.getSnapshot().revision).toBe(1);
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('uses the text-body top inset when canvas baseline metrics are unavailable', async () => {
    const editor = makeEditor();
    const scene = buildCanonicalScene(editor.getSnapshot().document, 'slide-1').scene;
    const { container, unmount } = render(<div style={{ width: 900, height: 600 }}><KonvaSurfaceShell
      scene={scene} revision={0} ownerKey="inset-fallback" policyKey="inset-fallback" selectionId="text-1"
      inlineEdit={{ objectId: 'text-1', slideId: 'slide-1', runId: 'r1', draft: 'Canvas text' }}
    /></div>);
    try {
      const textarea = await screen.findByRole('textbox', { name: 'Edit text' });
      expect(parseFloat(textarea.style.paddingTop)).toBeGreaterThan(0);
    } finally { act(() => editor.dispose()); unmount(); }
  });

  it('focuses the read-only inspector run when canvas inline editing is unavailable', async () => {
    const view = await mount({ readOnly: true, showAttributePanel: true });
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const readOnlyRun = await screen.findByRole('textbox', { name: 'Text run 1' });
      await waitFor(() => expect(document.activeElement).toBe(readOnlyRun));
      expect(readOnlyRun).toHaveProperty('readOnly', true);
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('does not show an inline-edit fallback notice for read-only SVG double-click', async () => {
    const view = await mount({ surface: 'svg', readOnly: true });
    try {
      fireEvent.doubleClick(view.container.querySelector('[data-run-id="r1"]'));
      expect(screen.queryByText('Text editing is available in the inspector or the standard view.')).toBeNull();
      expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull();
      expect(screen.queryByRole('textbox', { name: 'Edit run text' })).toBeNull();
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('keeps a rejected blur draft open and commits it once on blur retry', async () => {
    let rejectNext = true;
    const view = await mountEditor(makeEditor({ authorize: () => {
      if (rejectNext) { rejectNext = false; return false; }
      return true;
    } }));
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Blur retry draft' } });
      const revision = view.editor.getSnapshot().revision;
      fireEvent.blur(editor);
      expect(await screen.findByRole('alert')).toHaveTextContent('UNAUTHORIZED');
      const preservedEditor = screen.getByRole('textbox', { name: 'Edit text' });
      expect(preservedEditor.value).toBe('Blur retry draft');
      expect(view.editor.getSnapshot().revision).toBe(revision);

      fireEvent.blur(preservedEditor);
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull());
      expect(view.editor.getSnapshot().revision).toBe(revision + 1);
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Blur retry draft');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('does not open for read-only or non-text objects and does not commit during IME composition', async () => {
    const readonly = await mount({ readOnly: true });
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull();
    } finally { act(() => readonly.editor.dispose()); readonly.unmount(); }

    const shape = await mount({ type: 'shape', showAttributePanel: true });
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull();
    } finally { act(() => shape.editor.dispose()); shape.unmount(); }

    const view = await mount();
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: ' composing' } });
      fireEvent.compositionStart(editor);
      fireEvent.keyDown(editor, { key: 'Enter', keyCode: 229, isComposing: true });
      expect(screen.getByRole('textbox', { name: 'Edit text' })).toBeTruthy();
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Canvas text');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('keeps multi-run text painted and focuses the inspector instead of hiding unedited runs', async () => {
    const view = await mount({ multiRun: true, showAttributePanel: true });
    try {
      const stage = getStageForContainer((await import('konva/lib/Core.js')).default, view.container);
      const node = stage.findOne('.text-1');
      stage.draw();
      const canvas = node.getLayer().getCanvas()._canvas;
      const darkPixels = () => {
        const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        let count = 0;
        for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 80 && pixels[i + 1] < 80 && pixels[i + 2] < 80 && pixels[i + 3] > 0) count++;
        return count;
      };
      const before = darkPixels();
      const item = screen.getByRole('button', { name: 'Select object text-1' });
      fireEvent.click(item);
      fireEvent.keyDown(item, { key: 'Enter' });
      await waitFor(() => expect(document.activeElement).toHaveAttribute('aria-label', 'Text run 1'));
      expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull();
      stage.draw();
      expect(darkPixels()).toBe(before);
      expect(node.isVisible()).toBe(true);
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('uses the inspector for multi-paragraph text', async () => {
    const view = await mount({ multiParagraph: true, showAttributePanel: true });
    try {
      const item = screen.getByRole('button', { name: 'Select object text-1' });
      fireEvent.click(item);
      fireEvent.keyDown(item, { key: 'Enter' });
      await waitFor(() => expect(document.activeElement).toHaveAttribute('aria-label', 'Text run 1'));
      expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull();
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('restores inspector editing for text-bearing shapes', async () => {
    const view = await mount({ type: 'shape', showAttributePanel: true });
    try {
      const Konva = (await import('konva/lib/Core.js')).default;
      const node = getStageForContainer(Konva, view.container).findOne('.text-1');
      const scene = buildCanonicalScene(view.editor.getSnapshot().document, 'slide-1').scene;
      expect(scene.nodes.find(candidate => candidate.id === 'text-1').textIds.length).toBeGreaterThan(0);
      const item = screen.getByRole('button', { name: 'Select object text-1' });
      fireEvent.click(item);
      fireEvent.keyDown(item, { key: 'Enter' });
      await waitFor(() => expect(document.activeElement).toHaveAttribute('aria-label', 'Text run 1'));
      expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull();
      act(() => node.fire('dblclick', { evt: new MouseEvent('dblclick') }));
      await waitFor(() => expect(document.activeElement).toHaveAttribute('aria-label', 'Text run 1'));
      expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull();
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('commits once when focus leaves for the real ribbon toolbar', async () => {
    const view = await mount();
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Toolbar commit' } });
      const revision = view.editor.getSnapshot().revision;
      const ribbon = screen.getByRole('tablist', { name: 'Ribbon tabs' });
      const viewTab = within(ribbon).getByRole('tab', { name: 'View' });
      expect(viewTab.closest('.stagecraft-presentation-toolbar')).not.toBeNull();
      fireEvent.blur(editor, { relatedTarget: viewTab });
      await waitFor(() => expect(view.editor.getSnapshot().revision).toBe(revision + 1));
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Toolbar commit');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });

  it('commits once when focus leaves for the canvas controls', async () => {
    const view = await mount();
    try {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Controls commit' } });
      const revision = view.editor.getSnapshot().revision;
      const controls = screen.getByRole('button', { name: 'Switch to standard view' });
      expect(controls.closest('.stagecraft-konva-controls')).not.toBeNull();
      fireEvent.blur(editor, { relatedTarget: controls });
      await waitFor(() => expect(view.editor.getSnapshot().revision).toBe(revision + 1));
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Controls commit');
    } finally { act(() => view.editor.dispose()); view.unmount(); }
  });
});
