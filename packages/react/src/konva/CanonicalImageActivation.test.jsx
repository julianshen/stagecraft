import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createEditor } from '@stagecraft/core/editor';
import { createDocument, documentPlugin, presentationPlugin, validateDocument } from '@stagecraft/core/document';
import { nativeImageAppearanceProof } from '@stagecraft/core/lib/nativeAppearance.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.doUnmock('./KonvaSurfaceShell.jsx');
});

const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWMkAAAAASUVORK5CYII='), c => c.charCodeAt(0));
function picture(id, assetId) {
  const object = {
    id, type: 'image', source: { format: 'pptx', part: 'ppt/slides/slide1.xml', path: [0] },
    geometry: { x: 95250, y: 95250, width: 1905000, height: 952500, rotation: 0 },
    image: { assetId, alt: 'Fixture image' },
    extensions: { pptxImage: { format: 'png', fill: 'stretch', effects: 'none', flipH: true, flipV: false, crop: { left: 0, top: 0, right: 0, bottom: 0 }, orientation: 1 } },
  };
  object.extensions.stagecraftNativeAppearance = nativeImageAppearanceProof(object);
  return object;
}
function editorWithPicture() {
  const doc = createDocument({
    id: 'image-activation', extensions: { sourceFormat: 'pptx' },
    assets: ['asset:rId2', 'asset:rId3'].map(id => ({ id, extensions: { stagecraftAuthored: true, contentType: 'image/png' } })),
    slides: [
      { id: 's1', extensions: { stagecraftAuthored: true }, background: { type: 'solid', color: '#ffffff' }, objects: [picture('picture-1', 'asset:rId2'), picture('picture-2', 'asset:rId3')] },
      { id: 's2', extensions: { stagecraftAuthored: true }, background: { type: 'solid', color: '#ffffff' }, objects: [] },
    ],
  });
  return createEditor({ document: doc, validateDocument, plugins: [documentPlugin, presentationPlugin] });
}
function sourceFor(getImage) {
  return { capabilities: { readOnly: false, edits: [] }, getImage };
}

it('keeps the first visit on SVG until every image is decoded, then owns and disposes the cache with its source', async () => {
  vi.resetModules();
  vi.doMock('./KonvaSurfaceShell.jsx', () => ({ default: ({ scene, imageHandles }) => (
    <div data-testid="konva-image-surface" data-images={imageHandles.size} data-scene={scene.nodes.map(node => node.type).join(',')} />
  ) }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({});
  Object.defineProperty(document, 'fonts', { configurable: true, value: { status: 'loaded', check: () => true, load: async () => [], ready: Promise.resolve() } });
  const resolveDecodes = [];
  const closed = Array.from({ length: 4 }, () => vi.fn());
  const bitmaps = closed.map(close => ({ width: 1, height: 1, close }));
  const createBitmap = vi.fn(() => new Promise(resolve => { resolveDecodes.push(resolve); }));
  vi.stubGlobal('createImageBitmap', createBitmap);
  const getImage = vi.fn(() => ({ bytes: PNG, contentType: 'image/png' }));
  const editor = editorWithPicture();
  const { EditorProvider } = await import('../EditorProvider.jsx');
  const { PresentationEditorProvider, PresentationCanvas, usePresentationEditor } = await import('../PresentationEditor.jsx');
  const Navigator = () => { const ui = usePresentationEditor(); return <><button onClick={() => ui.selectSlide('s1')}>Visit picture slide</button><button onClick={() => ui.selectSlide('s2')}>Visit blank slide</button></>; };
  const tree = source => <EditorProvider editor={editor}><PresentationEditorProvider source={source}><Navigator /><PresentationCanvas surface="konva" /></PresentationEditorProvider></EditorProvider>;
  const view = render(tree(sourceFor(getImage)));

  await waitFor(() => expect(getImage).toHaveBeenCalledWith('asset:rId2'));
  await waitFor(() => expect(createBitmap).toHaveBeenCalledTimes(2));
  expect(screen.queryByTestId('konva-image-surface')).toBeNull();
  expect(screen.getByLabelText('Slide artwork')).toBeTruthy();
  await act(async () => { resolveDecodes[0](bitmaps[0]); await Promise.resolve(); });
  expect(screen.queryByTestId('konva-image-surface')).toBeNull();
  await act(async () => { resolveDecodes[1](bitmaps[1]); await Promise.resolve(); });
  await waitFor(() => expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-images', '2'));
  expect(screen.queryByText('Slide artwork')).toBeNull();
  expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-scene', 'image,image');

  fireEvent.click(screen.getByRole('button', { name: 'Visit blank slide' }));
  fireEvent.click(screen.getByRole('button', { name: 'Visit picture slide' }));
  expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-images', '2');
  expect(screen.queryByLabelText('Slide artwork')).toBeNull();
  expect(createBitmap).toHaveBeenCalledTimes(2);

  view.rerender(tree(sourceFor(vi.fn(() => ({ bytes: PNG, contentType: 'image/png' })))));
  await waitFor(() => expect(closed.slice(0, 2).every(close => close.mock.calls.length === 1)).toBe(true));
  await waitFor(() => expect(createBitmap).toHaveBeenCalledTimes(4));
  await act(async () => { resolveDecodes[2](bitmaps[2]); resolveDecodes[3](bitmaps[3]); await Promise.resolve(); });
  await waitFor(() => expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-images', '2'));
  view.unmount();
  await waitFor(() => expect(closed.slice(2).every(close => close.mock.calls.length === 1)).toBe(true));
  editor.dispose();
});

it('maps image-cache refusals to the sanitized load-failed surface', async () => {
  vi.resetModules();
  vi.doMock('./KonvaSurfaceShell.jsx', () => ({ default: () => <div data-testid="konva-image-surface" /> }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({});
  Object.defineProperty(document, 'fonts', { configurable: true, value: { status: 'loaded', check: () => true, load: async () => [], ready: Promise.resolve() } });
  const editor = editorWithPicture();
  const { EditorProvider } = await import('../EditorProvider.jsx');
  const { PresentationEditorProvider, PresentationCanvas } = await import('../PresentationEditor.jsx');
  render(<EditorProvider editor={editor}><PresentationEditorProvider source={sourceFor(() => null)}><PresentationCanvas surface="konva" /></PresentationEditorProvider></EditorProvider>);
  await waitFor(() => expect(screen.getByRole('status').getAttribute('data-diagnostic-code')).toBe('image-asset-missing'));
  expect(screen.getByRole('status').textContent).toContain('canvas view could not start');
  expect(screen.getByLabelText('Slide artwork')).toBeTruthy();
  expect(screen.queryByTestId('konva-image-surface')).toBeNull();
  editor.dispose();
});
