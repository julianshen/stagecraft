import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Profiler } from 'react';
import { createEditor } from '@stagecraft/core/editor';
import { createDocument, documentPlugin, presentationPlugin, validateDocument } from '@stagecraft/core/document';
import { nativeImageAppearanceProof } from '@stagecraft/core/lib/nativeAppearance.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.doUnmock('./KonvaSurfaceShell.jsx');
  vi.doUnmock('@stagecraft/renderer/canvas/imageCache.js');
  vi.doUnmock('@stagecraft/renderer/canonical');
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
function editorWithPicture({ secondSlidePicture = false } = {}) {
  const doc = createDocument({
    id: 'image-activation', extensions: { sourceFormat: 'pptx' },
    assets: ['asset:rId2', 'asset:rId3', ...(secondSlidePicture ? ['asset:rId4'] : [])].map(id => ({ id, extensions: { stagecraftAuthored: true, contentType: 'image/png' } })),
    slides: [
      { id: 's1', extensions: { stagecraftAuthored: true }, background: { type: 'solid', color: '#ffffff' }, objects: [picture('picture-1', 'asset:rId2'), picture('picture-2', 'asset:rId3')] },
      { id: 's2', extensions: { stagecraftAuthored: true }, background: { type: 'solid', color: '#ffffff' }, objects: secondSlidePicture ? [picture('picture-3', 'asset:rId4')] : [] },
    ],
  });
  return createEditor({ document: doc, validateDocument, plugins: [documentPlugin, presentationPlugin] });
}
function sourceFor(getImage) {
  return { capabilities: { readOnly: false, edits: [] }, getImage };
}

it('keeps the first visit on SVG until every image is decoded, then ignores pending fonts for text-free scenes', async () => {
  vi.resetModules();
  vi.doMock('./KonvaSurfaceShell.jsx', () => ({ default: ({ scene, imageHandles }) => (
    <div data-testid="konva-image-surface" data-images={imageHandles.size} data-scene={scene.nodes.map(node => node.type).join(',')} />
  ) }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({});
  Object.defineProperty(document, 'fonts', { configurable: true, value: { status: 'loading', check: () => false, load: vi.fn(() => new Promise(() => {})), ready: new Promise(() => {}) } });
  const fontReadiness = vi.fn(() => new Promise(() => {}));
  vi.doMock('@stagecraft/renderer/canonical', async importOriginal => ({
    ...await importOriginal(),
    waitForCanonicalFonts: fontReadiness,
  }));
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
  expect(fontReadiness).toHaveBeenCalled();

  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Visit blank slide' })));
  await waitFor(() => expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-images', '0'));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Visit picture slide' })));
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

it('revisits a decoded image slide on its first committed render without cache resolution or decoding', async () => {
  vi.resetModules();
  vi.doMock('./KonvaSurfaceShell.jsx', () => ({ default: ({ imageHandles }) => (
    <div data-testid="konva-image-surface" data-images={imageHandles.size} />
  ) }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({});
  Object.defineProperty(document, 'fonts', { configurable: true, value: { status: 'loaded', check: () => true, load: async () => [], ready: Promise.resolve() } });
  const decoded = [];
  const caches = [];
  vi.doMock('@stagecraft/renderer/canvas/imageCache.js', async importOriginal => {
    const actual = await importOriginal();
    return { ...actual, createCanonicalImageCache: options => {
      const cache = actual.createCanonicalImageCache(options);
      vi.spyOn(cache, 'ensure');
      caches.push(cache);
      return cache;
    } };
  });
  const createBitmap = vi.fn(async () => {
    const bitmap = { width: 1, height: 1, close: vi.fn() };
    decoded.push(bitmap);
    return bitmap;
  });
  vi.stubGlobal('createImageBitmap', createBitmap);
  const editor = editorWithPicture({ secondSlidePicture: true });
  const resolver = vi.fn(() => ({ bytes: PNG, contentType: 'image/png' }));
  const { EditorProvider } = await import('../EditorProvider.jsx');
  const { PresentationEditorProvider, PresentationCanvas, usePresentationEditor } = await import('../PresentationEditor.jsx');
  const mountedSurfaces = [];
  const Navigation = () => {
    const ui = usePresentationEditor();
    return <>
      <button onClick={() => ui.selectSlide('s2')}>Leave picture slide</button>
      <button onClick={() => ui.selectSlide('s1')}>Revisit picture slide</button>
      <PresentationCanvas surface="konva" />
    </>;
  };
  const view = render(<EditorProvider editor={editor}><PresentationEditorProvider source={sourceFor(resolver)}><Navigation /></PresentationEditorProvider></EditorProvider>);
  await waitFor(() => expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-images', '2'));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Leave picture slide' })));
  await waitFor(() => expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-images', '1'));
  const ensuresBeforeRevisit = caches[0].ensure.mock.calls.length;
  const decodesBeforeRevisit = createBitmap.mock.calls.length;
  const root = view.container.querySelector('.stagecraft-presentation-canvas');
  const observer = new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType === Node.ELEMENT_NODE && (node.matches?.('svg[aria-label="Slide artwork"]') || node.querySelector?.('svg[aria-label="Slide artwork"]'))) mountedSurfaces.push('svg');
      if (node.nodeType === Node.ELEMENT_NODE && (node.matches?.('[data-testid="konva-image-surface"]') || node.querySelector?.('[data-testid="konva-image-surface"]'))) mountedSurfaces.push('konva');
    }
  });
  observer.observe(root, { childList: true, subtree: true });

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Revisit picture slide' }));
    await Promise.resolve();
  });

  await waitFor(() => expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-images', '2'));
  for (const record of observer.takeRecords()) for (const node of record.addedNodes) {
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    if (node.matches?.('svg[aria-label="Slide artwork"]') || node.querySelector?.('svg[aria-label="Slide artwork"]')) mountedSurfaces.push('svg');
    if (node.matches?.('[data-testid="konva-image-surface"]') || node.querySelector?.('[data-testid="konva-image-surface"]')) mountedSurfaces.push('konva');
  }
  observer.disconnect();
  // Track actual surface mounts, not eventual state: a transient SVG fallback is a visible flash.
  expect(mountedSurfaces).not.toContain('svg');
  expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-images', '2');
  expect(screen.queryByLabelText('Slide artwork')).toBeNull();
  expect(caches[0].ensure).toHaveBeenCalledTimes(ensuresBeforeRevisit);
  expect(createBitmap).toHaveBeenCalledTimes(decodesBeforeRevisit);
  expect(decoded).toHaveLength(decodesBeforeRevisit);
  editor.dispose();
});

it('re-decodes a revisited image slide after LRU eviction instead of using closed handles or sticking on SVG', async () => {
  vi.resetModules();
  vi.doMock('./KonvaSurfaceShell.jsx', () => ({ default: ({ imageHandles }) => {
    const handles = [...imageHandles.values()];
    const closed = handles.some(bitmap => bitmap.closed);
    return <div data-testid="konva-image-surface" data-images={handles.length} data-closed={String(closed)} />;
  } }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({});
  Object.defineProperty(document, 'fonts', { configurable: true, value: { status: 'loaded', check: () => true, load: async () => [], ready: Promise.resolve() } });
  vi.doMock('@stagecraft/renderer/canvas/imageCache.js', async importOriginal => {
    const actual = await importOriginal();
    return { ...actual, createCanonicalImageCache: options => actual.createCanonicalImageCache({ ...options, limitBytes: 8 }) };
  });
  const decoded = [];
  const createBitmap = vi.fn(async () => {
    const bitmap = { width: 1, height: 1, closed: false, close() { this.closed = true; } };
    decoded.push(bitmap);
    return bitmap;
  });
  vi.stubGlobal('createImageBitmap', createBitmap);
  const editor = editorWithPicture({ secondSlidePicture: true });
  const resolver = vi.fn(() => ({ bytes: PNG, contentType: 'image/png' }));
  const { EditorProvider } = await import('../EditorProvider.jsx');
  const { PresentationEditorProvider, PresentationCanvas, usePresentationEditor } = await import('../PresentationEditor.jsx');
  const Navigation = () => {
    const ui = usePresentationEditor();
    return <>
      <button onClick={() => ui.selectSlide('s2')}>Show LRU competitor</button>
      <button onClick={() => ui.selectSlide('s1')}>Return to evicted images</button>
      <PresentationCanvas surface="konva" />
    </>;
  };
  render(<EditorProvider editor={editor}><PresentationEditorProvider source={sourceFor(resolver)}><Navigation /></PresentationEditorProvider></EditorProvider>);
  await waitFor(() => expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-images', '2'));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Show LRU competitor' })));
  await waitFor(() => expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-images', '1'));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Return to evicted images' })));
  await waitFor(() => expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-images', '2'));
  expect(createBitmap).toHaveBeenCalledTimes(4);
  expect(decoded.slice(0, 2).some(bitmap => bitmap.closed)).toBe(true);
  expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-closed', 'false');
  expect(screen.queryByLabelText('Slide artwork')).toBeNull();
  editor.dispose();
});

it('ignores a gated old-source ensure after source replacement and never paints its bitmap', async () => {
  vi.resetModules();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({});
  Object.defineProperty(document, 'fonts', { configurable: true, value: { status: 'loaded', check: () => true, load: async () => [], ready: Promise.resolve() } });
  const pending = [];
  vi.stubGlobal('createImageBitmap', vi.fn(() => new Promise(resolve => pending.push(resolve))));
  const caches = [];
  const renderedImageTags = [];
  vi.doMock('./KonvaSurfaceShell.jsx', () => ({ default: ({ imageHandles }) => {
    const tag = imageHandles.get('picture-1')?.tag ?? 'none';
    renderedImageTags.push(tag);
    return <div data-testid="konva-image-surface" data-first-image={tag} />;
  } }));
  vi.doMock('@stagecraft/renderer/canvas/imageCache.js', async importOriginal => {
    const actual = await importOriginal();
    return { ...actual, createCanonicalImageCache: options => {
      const cache = actual.createCanonicalImageCache(options);
      const dispose = cache.dispose.bind(cache);
      vi.spyOn(cache, 'dispose').mockImplementation(dispose);
      caches.push(cache);
      return cache;
    } };
  });
  const editor = editorWithPicture();
  const { EditorProvider } = await import('../EditorProvider.jsx');
  const { PresentationEditorProvider, PresentationCanvas } = await import('../PresentationEditor.jsx');
  const firstSource = sourceFor(vi.fn(() => ({ bytes: PNG, contentType: 'image/png' })));
  const nextSource = sourceFor(vi.fn(() => ({ bytes: PNG, contentType: 'image/png' })));
  let commits = 0;
  const tree = source => <EditorProvider editor={editor}><PresentationEditorProvider source={source}><Profiler id="image-canvas" onRender={() => { commits += 1; }}><PresentationCanvas surface="konva" /></Profiler></PresentationEditorProvider></EditorProvider>;
  const view = render(tree(firstSource));
  await waitFor(() => expect(pending).toHaveLength(2));
  renderedImageTags.length = 0;
  view.rerender(tree(nextSource));
  await waitFor(() => expect(pending).toHaveLength(4));
  expect(caches).toHaveLength(2);
  expect(caches[0].getStats().disposed).toBe(true);
  expect(renderedImageTags).not.toContain('old-source');

  const nextBitmaps = [0, 1].map(() => ({ width: 1, height: 1, tag: 'new-source', close: vi.fn() }));
  await act(async () => { pending[2](nextBitmaps[0]); pending[3](nextBitmaps[1]); await Promise.resolve(); });
  await waitFor(() => expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-first-image', 'new-source'));
  const commitsBeforeOldCompletion = commits;
  const oldBitmaps = [0, 1].map(() => ({ width: 1, height: 1, tag: 'old-source', close: vi.fn() }));
  await act(async () => { pending[0](oldBitmaps[0]); pending[1](oldBitmaps[1]); await Promise.resolve(); });
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-first-image', 'new-source');
  expect(screen.queryByLabelText('Slide artwork')).toBeNull();
  expect(nextBitmaps.every(bitmap => bitmap.close.mock.calls.length === 0)).toBe(true);
  expect(commits).toBe(commitsBeforeOldCompletion);
  view.unmount();
  editor.dispose();
});

it('disposes and retires a decode that completes after the provider unmounts', async () => {
  vi.resetModules();
  vi.doMock('./KonvaSurfaceShell.jsx', () => ({ default: () => <div data-testid="konva-image-surface" /> }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({});
  Object.defineProperty(document, 'fonts', { configurable: true, value: { status: 'loaded', check: () => true, load: async () => [], ready: Promise.resolve() } });
  const resolveDecodes = [];
  vi.stubGlobal('createImageBitmap', vi.fn(() => new Promise(resolve => { resolveDecodes.push(resolve); })));
  const caches = [];
  vi.doMock('@stagecraft/renderer/canvas/imageCache.js', async importOriginal => {
    const actual = await importOriginal();
    return { ...actual, createCanonicalImageCache: options => {
      const cache = actual.createCanonicalImageCache(options);
      const dispose = cache.dispose.bind(cache);
      vi.spyOn(cache, 'dispose').mockImplementation(dispose);
      caches.push(cache);
      return cache;
    } };
  });
  const editor = editorWithPicture();
  const errors = vi.fn();
  const { EditorProvider } = await import('../EditorProvider.jsx');
  const { PresentationEditorProvider, PresentationCanvas } = await import('../PresentationEditor.jsx');
  const view = render(<EditorProvider editor={editor}><PresentationEditorProvider source={sourceFor(() => ({ bytes: PNG, contentType: 'image/png' }))} onError={errors}><PresentationCanvas surface="konva" /></PresentationEditorProvider></EditorProvider>);
  await waitFor(() => expect(resolveDecodes).toHaveLength(2));
  view.unmount();
  expect(caches).toHaveLength(1);
  expect(caches[0].getStats().disposed).toBe(true);
  const lateBitmaps = [0, 1].map(() => ({ width: 1, height: 1, close: vi.fn() }));
  await act(async () => { resolveDecodes[0](lateBitmaps[0]); resolveDecodes[1](lateBitmaps[1]); await Promise.resolve(); await Promise.resolve(); });
  expect(errors).not.toHaveBeenCalled();
  editor.dispose();
});
