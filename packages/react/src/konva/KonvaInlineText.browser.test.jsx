import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createEditor } from '@stagecraft/core/editor';
import { createDocument, documentPlugin, presentationPlugin, validateDocument } from '@stagecraft/core/document';
import { EditorProvider } from '../EditorProvider.jsx';
import { PresentationEditor } from '../PresentationEditor.jsx';
import { buildCanonicalScene } from '@stagecraft/renderer/canonical';
import { getStageForContainer, waitForKonvaCanvas } from '../../test/browserTestUtils.js';
import '../PresentationEditor.css';

const PT = 12700;

function makeEditor({ readOnly = false, type = 'text', twoSlides = false, multiRun = false, multiParagraph = false } = {}) {
  const object = {
    id: 'text-1',
    type,
    ...(type === 'shape' ? { shape: 'rect', fill: '#ffffff' } : {}),
    geometry: { x: 100 * PT, y: 80 * PT, width: 240 * PT, height: 90 * PT },
    extensions: { stagecraftAuthored: true },
    text: { paragraphs: [{ id: 'p1', runs: [
      { id: 'r1', text: 'Canvas text', editable: true, style: { typeface: 'Arial', sz: '1800' }, extensions: { stagecraftAuthored: true } },
      ...(multiRun ? [{ id: 'r2', text: ' sibling', editable: true, style: { typeface: 'Arial', sz: '1800' }, extensions: { stagecraftAuthored: true } }] : []),
    ] }, ...(multiParagraph ? [{ id: 'p2', runs: [{ id: 'r3', text: 'Second paragraph', editable: true, style: { typeface: 'Arial', sz: '1800' }, extensions: { stagecraftAuthored: true } }] }] : [])] },
  };
  const firstSlide = { id: 'slide-1', objects: [object], extensions: { stagecraftAuthored: true } };
  const document = createDocument({ slides: [firstSlide, ...(twoSlides ? [{ id: 'slide-2', objects: [], extensions: { stagecraftAuthored: true } }] : [])] });
  expect(buildCanonicalScene(document, 'slide-1').status).toBe('ready');
  return createEditor({ document, validateDocument, plugins: [documentPlugin, presentationPlugin], readOnly });
}

async function mount(options) {
  const editor = makeEditor(options);
  const result = render(<EditorProvider editor={editor}><PresentationEditor readOnly={options?.readOnly} surface="konva" showToolbar showSlideList={options?.twoSlides ?? false} showAttributePanel={options?.showAttributePanel ?? false} showNotesPanel={false} style={{ width: 1000, height: 760 }} /></EditorProvider>);
  const canvas = await waitForKonvaCanvas(result.container, { width: 960, height: 540 });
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
      const overlayRect = () => editor.getBoundingClientRect();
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
        const actual = smallEditor.getBoundingClientRect();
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
      await waitFor(() => expect(stage.x()).toBe(-200));
      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      const scrolledEditor = await screen.findByRole('textbox', { name: 'Edit text' });
      await waitFor(() => {
        const expected = expectedRect();
        const actual = scrolledEditor.getBoundingClientRect();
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

  it('opens by double-click and commits drafts once on zoom, viewport scroll, and slide change', async () => {
    const view = await mount({ twoSlides: true });
    try {
      const Konva = (await import('konva/lib/Core.js')).default;
      const stage = getStageForContainer(Konva, view.container);
      const node = stage.findOne('.text-1');
      act(() => node.fire('dblclick', { evt: new MouseEvent('dblclick') }));
      let editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Cancel on zoom' } });
      const startRevision = view.editor.getSnapshot().revision;
      fireEvent.click(screen.getByRole('tab', { name: 'View' }));
      const zoom = screen.getByRole('spinbutton', { name: 'Zoom' });
      fireEvent.change(zoom, { target: { value: '200' } });
      fireEvent.keyDown(zoom, { key: 'Enter' });
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull());
      expect(view.editor.getSnapshot().revision).toBe(startRevision + 1);
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Cancel on zoom');

      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Cancel on scroll' } });
      const viewport = view.container.querySelector('[data-konva-scroll-viewport]');
      viewport.scrollLeft = 20;
      fireEvent.scroll(viewport);
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull());
      expect(view.editor.getSnapshot().revision).toBe(startRevision + 2);
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Cancel on scroll');

      fireEvent.keyDown(screen.getByRole('button', { name: 'Select object text-1' }), { key: 'Enter' });
      editor = await screen.findByRole('textbox', { name: 'Edit text' });
      fireEvent.change(editor, { target: { value: 'Cancel on slide change' } });
      fireEvent.click(screen.getByRole('button', { name: 'Slide 2' }));
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit text' })).toBeNull());
      expect(view.editor.getSnapshot().revision).toBe(startRevision + 3);
      expect(view.editor.getSnapshot().document.slides[0].objects[0].text.paragraphs[0].runs[0].text).toBe('Cancel on slide change');
    } finally {
      act(() => view.editor.dispose());
      view.unmount();
    }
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
