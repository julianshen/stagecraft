import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Profiler, useEffect } from 'react';
import { createEditor } from '@stagecraft/core/editor';
import { createDocument, documentPlugin, presentationPlugin, validateDocument } from '@stagecraft/core/document';
import { paintCanonicalImage } from '@stagecraft/renderer/canonical';
import { provedPicture } from '../../../../tests/helpers/pptxFixture.js';

// Each case resets modules and imports the editor afresh. Transforming that module graph (instrumented under
// coverage) is paid once here, so a case's own timeout covers only re-evaluating it.
beforeAll(async () => {
  await import('../EditorProvider.jsx');
  await import('../PresentationEditor.jsx');
}, 30_000);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.doUnmock('./KonvaSurfaceShell.jsx');
  vi.doUnmock('@stagecraft/renderer/canvas/imageCache.js');
  vi.doUnmock('@stagecraft/renderer/canonical');
});

const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWMkAAAAASUVORK5CYII='), c => c.charCodeAt(0));
const picture = (id, assetId) => provedPicture(id, assetId, {
  extensions: { editableGeometry: true, pptxImage: { format: 'png', fill: 'stretch', effects: 'none', flipH: true, flipV: false, crop: { left: 0, top: 0, right: 0, bottom: 0 }, orientation: 1 } },
});
function editorWithPicture({ secondSlidePicture = false, includeShape = false } = {}) {
  const doc = createDocument({
    id: 'image-activation', extensions: { sourceFormat: 'pptx' },
    assets: ['asset:rId2', 'asset:rId3', ...(secondSlidePicture ? ['asset:rId4'] : [])].map(id => ({ id, extensions: { stagecraftAuthored: true, contentType: 'image/png' } })),
    slides: [
      { id: 's1', extensions: { stagecraftAuthored: true }, background: { type: 'solid', color: '#ffffff' }, objects: [picture('picture-1', 'asset:rId2'), picture('picture-2', 'asset:rId3'), ...(includeShape ? [{ id: 'shape-1', type: 'shape', shape: 'rect', fill: '#ff0000', geometry: { x: 2000000, y: 2000000, width: 100000, height: 100000, rotation: 0 }, extensions: { stagecraftAuthored: true } }] : [])] },
      { id: 's2', extensions: { stagecraftAuthored: true }, background: { type: 'solid', color: '#ffffff' }, objects: secondSlidePicture ? [picture('picture-3', 'asset:rId4')] : [] },
    ],
  });
  return createEditor({ document: doc, validateDocument, plugins: [documentPlugin, presentationPlugin] });
}
function editorWithSinglePicture() {
  const doc = createDocument({
    id: 'image-lease-limit', extensions: { sourceFormat: 'pptx' },
    assets: [{ id: 'asset:rId2', extensions: { stagecraftAuthored: true, contentType: 'image/png' } }],
    slides: [{ id: 's1', extensions: { stagecraftAuthored: true }, background: { type: 'solid', color: '#ffffff' }, objects: [picture('picture-1', 'asset:rId2')] }],
  });
  return createEditor({ document: doc, validateDocument, plugins: [documentPlugin, presentationPlugin] });
}
function sourceFor(getImage) {
  return { capabilities: { readOnly: false, edits: [] }, getImage };
}
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function mountActivation({ shell = ({ imageHandles }) => <div data-testid="konva-image-surface" data-images={imageHandles.size} />, fonts = { status: 'loaded', check: () => true, load: async () => [], ready: Promise.resolve() } } = {}) {
  vi.resetModules();
  vi.doMock('./KonvaSurfaceShell.jsx', () => ({ default: shell }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({});
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
}

it('keeps the first visit on SVG until every image is decoded, then ignores pending fonts for text-free scenes', async () => {
  mountActivation({ shell: ({ scene, imageHandles }) => (
    <div data-testid="konva-image-surface" data-images={imageHandles.size} data-scene={scene.nodes.map(node => node.type).join(',')} />
  ), fonts: { status: 'loading', check: () => false, load: vi.fn(() => new Promise(() => {})), ready: new Promise(() => {}) } });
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

it('maps image-cache refusals to a sanitized images-unavailable surface', async () => {
  mountActivation({ shell: () => <div data-testid="konva-image-surface" /> });
  const editor = editorWithPicture();
  const { EditorProvider } = await import('../EditorProvider.jsx');
  const { PresentationEditorProvider, PresentationCanvas } = await import('../PresentationEditor.jsx');
  render(<EditorProvider editor={editor}><PresentationEditorProvider source={sourceFor(() => null)}><PresentationCanvas surface="konva" /></PresentationEditorProvider></EditorProvider>);
  await waitFor(() => expect(screen.getByRole('status').getAttribute('data-diagnostic-code')).toBe('image-asset-missing'));
  expect(screen.getByRole('status').textContent).toBe('Showing the standard view: one or more pictures could not be loaded for canvas view.');
  expect(screen.getByLabelText('Slide artwork')).toBeTruthy();
  expect(screen.queryByTestId('konva-image-surface')).toBeNull();
  editor.dispose();
});

it('does not instantiate the canonical image cache while the canvas is on the SVG surface', async () => {
  mountActivation();
  const caches = [];
  vi.doMock('@stagecraft/renderer/canvas/imageCache.js', async importOriginal => {
    const actual = await importOriginal();
    return { ...actual, createCanonicalImageCache: options => {
      caches.push(options);
      return actual.createCanonicalImageCache(options);
    } };
  });
  const editor = editorWithPicture();
  const { EditorProvider } = await import('../EditorProvider.jsx');
  const { PresentationEditorProvider, PresentationCanvas } = await import('../PresentationEditor.jsx');
  render(<EditorProvider editor={editor}><PresentationEditorProvider source={sourceFor(() => ({ bytes: PNG, contentType: 'image/png' }))}><PresentationCanvas surface="svg" /></PresentationEditorProvider></EditorProvider>);
  expect(caches).toHaveLength(0);
  editor.dispose();
});

it('reuses the decoded image cache when toggling back from SVG without mounting an SVG frame', async () => {
  mountActivation();
  const caches = [];
  vi.doMock('@stagecraft/renderer/canvas/imageCache.js', async importOriginal => {
    const actual = await importOriginal();
    return { ...actual, createCanonicalImageCache: options => {
      const cache = actual.createCanonicalImageCache(options);
      vi.spyOn(cache, 'ensure');
      vi.spyOn(cache, 'dispose');
      caches.push(cache);
      return cache;
    } };
  });
  const createBitmap = vi.fn(async () => ({ width: 1, height: 1, closed: false, close() { this.closed = true; } }));
  vi.stubGlobal('createImageBitmap', createBitmap);
  const editor = editorWithPicture();
  const source = sourceFor(() => ({ bytes: PNG, contentType: 'image/png' }));
  const { EditorProvider } = await import('../EditorProvider.jsx');
  const { PresentationEditorProvider, PresentationCanvas } = await import('../PresentationEditor.jsx');
  const tree = surface => <EditorProvider editor={editor}><PresentationEditorProvider source={source}><PresentationCanvas surface={surface} /></PresentationEditorProvider></EditorProvider>;
  const view = render(tree('konva'));
  await waitFor(() => expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-images', '2'));
  expect(caches).toHaveLength(1);
  const ensureCalls = caches[0].ensure.mock.calls.length;

  view.rerender(tree('svg'));
  await screen.findByLabelText('Slide artwork');
  expect(caches[0].dispose).not.toHaveBeenCalled();
  const mountedSurfaces = [];
  const root = view.container.querySelector('.stagecraft-presentation-canvas');
  const observer = new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType === Node.ELEMENT_NODE && (node.matches?.('svg[aria-label="Slide artwork"]') || node.querySelector?.('svg[aria-label="Slide artwork"]'))) mountedSurfaces.push('svg');
      if (node.nodeType === Node.ELEMENT_NODE && (node.matches?.('[data-testid="konva-image-surface"]') || node.querySelector?.('[data-testid="konva-image-surface"]'))) mountedSurfaces.push('konva');
    }
  });
  observer.observe(root, { childList: true, subtree: true });

  view.rerender(tree('konva'));
  await waitFor(() => expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-images', '2'));
  for (const record of observer.takeRecords()) for (const node of record.addedNodes) {
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    if (node.matches?.('svg[aria-label="Slide artwork"]') || node.querySelector?.('svg[aria-label="Slide artwork"]')) mountedSurfaces.push('svg');
    if (node.matches?.('[data-testid="konva-image-surface"]') || node.querySelector?.('[data-testid="konva-image-surface"]')) mountedSurfaces.push('konva');
  }
  observer.disconnect();
  expect(mountedSurfaces).not.toContain('svg');
  expect(caches).toHaveLength(1);
  expect(caches[0].ensure).toHaveBeenCalledTimes(ensureCalls);
  expect(createBitmap).toHaveBeenCalledTimes(2);
  view.unmount();
  expect(caches[0].dispose).toHaveBeenCalledTimes(1);
  editor.dispose();
});

it('bumps the canvas image epoch when a same-slide resize publishes new decoded handles', async () => {
  mountActivation({ shell: ({ imageHandles, imageEpoch }) => <div data-testid="konva-image-surface" data-images={imageHandles.size} data-epoch={imageEpoch} /> });
  const pendingResize = deferred();
  let calls = 0;
  const createBitmap = vi.fn((blob, sx, sy, sw, sh, options) => {
    calls += 1;
    if (calls > 2) return pendingResize.promise;
    return Promise.resolve({ width: options.resizeWidth, height: options.resizeHeight, close: vi.fn() });
  });
  vi.stubGlobal('createImageBitmap', createBitmap);
  const editor = editorWithPicture();
  const { EditorProvider } = await import('../EditorProvider.jsx');
  const { PresentationEditorProvider, PresentationCanvas } = await import('../PresentationEditor.jsx');
  render(<EditorProvider editor={editor}><PresentationEditorProvider source={sourceFor(() => ({ bytes: PNG, width: 2000, height: 1000, contentType: 'image/png' }))}><PresentationCanvas surface="konva" /></PresentationEditorProvider></EditorProvider>);
  await waitFor(() => expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-images', '2'));
  const initialSurface = screen.getByTestId('konva-image-surface');
  const initialEpoch = Number(initialSurface.getAttribute('data-epoch'));
  const snapshot = editor.getSnapshot();
  expect(snapshot.document.slides[0].objects[0].extensions.editableGeometry).toBe(true);
  act(() => editor.dispatch('presentation.setGeometry', {
    slideId: 's1', objectId: 'picture-1',
    geometry: { ...snapshot.document.slides[0].objects[0].geometry, width: 2857500 },
  }, { expectedRevision: snapshot.revision }));
  await waitFor(() => expect(createBitmap).toHaveBeenCalledTimes(3));
  expect(screen.getByTestId('konva-image-surface')).toBe(initialSurface);
  expect(screen.queryByLabelText('Slide artwork')).toBeNull();
  await act(async () => { pendingResize.resolve({ width: 2000, height: 800, close: vi.fn() }); await Promise.resolve(); });
  await waitFor(() => expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-images', '2'));
  await waitFor(() => expect(Number(screen.getByTestId('konva-image-surface').getAttribute('data-epoch'))).toBeGreaterThan(initialEpoch));
  editor.dispose();
});

it('keeps displayed image handles alive while two rapid resize decodes race', async () => {
  const paintContext = { save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(), drawImage: vi.fn() };
  mountActivation({ shell: ({ imageHandles, scene }) => {
    const bitmap = imageHandles.get('picture-1');
    const node = scene.nodes.find(item => item.id === 'picture-1');
    const painted = Boolean(bitmap && node && paintCanonicalImage(paintContext, node.paint.image, bitmap));
    return <div
      data-testid="konva-image-surface"
      data-picture-closed={String(bitmap?.closed ?? false)}
      data-picture-painted={String(painted)}
    />;
  } });
  const gates = [];
  const decoded = [];
  vi.stubGlobal('createImageBitmap', vi.fn((blob, sx, sy, sw, sh, options) => {
    const bitmap = {
      width: options.resizeWidth,
      height: options.resizeHeight,
      closed: false,
      close() { this.closed = true; this.width = 0; this.height = 0; },
    };
    decoded.push(bitmap);
    if (decoded.length <= 2) return Promise.resolve(bitmap);
    const gate = deferred();
    gates.push(gate);
    return gate.promise.then(() => bitmap);
  }));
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
  const editor = editorWithPicture({ includeShape: true });
  const source = sourceFor(() => ({ bytes: PNG, width: 2000, height: 1000, contentType: 'image/png' }));
  const { EditorProvider } = await import('../EditorProvider.jsx');
  const { PresentationEditorProvider, PresentationCanvas } = await import('../PresentationEditor.jsx');
  const view = render(<EditorProvider editor={editor}><PresentationEditorProvider source={source}><PresentationCanvas surface="konva" /></PresentationEditorProvider></EditorProvider>);

  const setGeometry = (objectId, change) => {
    const snapshot = editor.getSnapshot();
    const object = snapshot.document.slides[0].objects.find(item => item.id === objectId);
    act(() => editor.dispatch('presentation.setGeometry', {
      slideId: 's1', objectId, geometry: { ...object.geometry, ...change },
    }, { expectedRevision: snapshot.revision }));
  };

  try {
    await waitFor(() => expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-picture-painted', 'true'));
    expect(decoded).toHaveLength(2);
    const original = decoded[0];

    // Each larger frame needs a distinct decode; the first one remains gated after the second resize.
    setGeometry('picture-1', { width: 2095500 });
    await waitFor(() => expect(gates).toHaveLength(1));
    await waitFor(() => expect(caches[0].ensure).toHaveBeenCalledTimes(2));
    setGeometry('picture-1', { width: 2286000 });
    await waitFor(() => expect(gates).toHaveLength(2));
    await waitFor(() => expect(caches[0].ensure).toHaveBeenCalledTimes(3));

    // The first ensure was cancelled by the second resize, but its cache work still completes.
    await act(async () => { gates[0].resolve(); await Promise.resolve(); });
    const paintsBeforeRevision = paintContext.drawImage.mock.calls.length;
    setGeometry('shape-1', { x: 2100000 }); // next scene revision flushes anything retired by that ensure
    await waitFor(() => expect(caches[0].ensure).toHaveBeenCalledTimes(4));

    expect(original.closed).toBe(false);
    expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-picture-closed', 'false');
    expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-picture-painted', 'true');
    expect(paintContext.drawImage.mock.calls.length).toBeGreaterThan(paintsBeforeRevision);

    await act(async () => { gates[1].resolve(); await Promise.resolve(); });
    await waitFor(() => expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-picture-painted', 'true'));
  } finally {
    view.unmount();
    editor.dispose();
  }
});

it('releases a displayed-image lease and retries when the replacement fits the cap alone', async () => {
  mountActivation({ shell: ({ imageHandles }) => <div data-testid="konva-image-surface" data-picture={imageHandles.get('picture-1')?.id ?? 'none'} /> });
  const caches = [];
  vi.doMock('@stagecraft/renderer/canvas/imageCache.js', async importOriginal => {
    const actual = await importOriginal();
    return { ...actual, createCanonicalImageCache: options => {
      const cache = actual.createCanonicalImageCache({ ...options, limitBytes: 13 * 1024 * 1024 });
      vi.spyOn(cache, 'ensure');
      caches.push(cache);
      return cache;
    } };
  });
  const decoded = [];
  vi.stubGlobal('createImageBitmap', vi.fn(async (blob, sx, sy, sw, sh, options) => {
    const bitmap = { id: `bitmap-${decoded.length + 1}`, width: options.resizeWidth, height: options.resizeHeight, closed: false, close() { this.closed = true; this.width = 0; this.height = 0; } };
    decoded.push(bitmap);
    return bitmap;
  }));
  const editor = editorWithPicture();
  const source = sourceFor(() => ({ bytes: PNG, width: 2000, height: 1000, contentType: 'image/png' }));
  const { EditorProvider } = await import('../EditorProvider.jsx');
  const { PresentationEditorProvider, PresentationCanvas } = await import('../PresentationEditor.jsx');
  const view = render(<EditorProvider editor={editor}><PresentationEditorProvider source={source}><PresentationCanvas surface="konva" /></PresentationEditorProvider></EditorProvider>);
  const setWidth = width => {
    const snapshot = editor.getSnapshot();
    act(() => editor.dispatch('presentation.setGeometry', {
      slideId: 's1', objectId: 'picture-1',
      geometry: { ...snapshot.document.slides[0].objects[0].geometry, width },
    }, { expectedRevision: snapshot.revision }));
  };
  try {
    await waitFor(() => expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-picture', 'bitmap-1'));
    setWidth(2286000);
    await waitFor(() => expect(
      decoded.length >= 4 || screen.queryByRole('status')?.getAttribute('data-diagnostic-code') === 'image-memory-cap',
    ).toBe(true));

    expect(caches[0].ensure).toHaveBeenCalledTimes(3); // initial, cap-refused, then one retry without the display lease
    const canvas = screen.getByTestId('konva-image-surface');
    expect(canvas.getAttribute('data-picture')).toBe('bitmap-4');
    expect(decoded[2].closed).toBe(true); // refused overlapping allocation was rolled back
    expect(decoded[3].closed).toBe(false);
    expect(screen.queryByRole('status')).toBeNull();
    expect(caches[0].getStats().bytes).toBeLessThanOrEqual(13 * 1024 * 1024);
  } finally {
    view.unmount();
    editor.dispose();
  }
});

it('keeps the images-unavailable fallback when the replacement bitmap cannot fit by itself', async () => {
  mountActivation({ shell: () => <div data-testid="konva-image-surface" /> });
  const caches = [];
  vi.doMock('@stagecraft/renderer/canvas/imageCache.js', async importOriginal => {
    const actual = await importOriginal();
    return { ...actual, createCanonicalImageCache: options => {
      const cache = actual.createCanonicalImageCache({ ...options, limitBytes: 6 * 1024 * 1024 });
      vi.spyOn(cache, 'ensure');
      caches.push(cache);
      return cache;
    } };
  });
  const decoded = [];
  vi.stubGlobal('createImageBitmap', vi.fn(async (blob, sx, sy, sw, sh, options) => {
    const bitmap = { width: options.resizeWidth, height: options.resizeHeight, closed: false, close() { this.closed = true; this.width = 0; this.height = 0; } };
    decoded.push(bitmap);
    return bitmap;
  }));
  const editor = editorWithSinglePicture();
  const source = sourceFor(() => ({ bytes: PNG, width: 2000, height: 1000, contentType: 'image/png' }));
  const { EditorProvider } = await import('../EditorProvider.jsx');
  const { PresentationEditorProvider, PresentationCanvas } = await import('../PresentationEditor.jsx');
  const view = render(<EditorProvider editor={editor}><PresentationEditorProvider source={source}><PresentationCanvas surface="konva" /></PresentationEditorProvider></EditorProvider>);
  try {
    await waitFor(() => expect(screen.getByTestId('konva-image-surface')).toBeTruthy());
    const snapshot = editor.getSnapshot();
    act(() => editor.dispatch('presentation.setGeometry', {
      slideId: 's1', objectId: 'picture-1',
      geometry: { ...snapshot.document.slides[0].objects[0].geometry, width: 2857500 },
    }, { expectedRevision: snapshot.revision }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveAttribute('data-diagnostic-code', 'image-memory-cap'));
    expect(decoded).toHaveLength(1);
    expect(caches[0].ensure).toHaveBeenCalledTimes(3); // initial + one lease-free retry, then no further retry
    expect(screen.queryByTestId('konva-image-surface')).toBeNull();
  } finally {
    view.unmount();
    editor.dispose();
  }
});

it('keeps the same canvas Stage mounted when deleting an image changes the scene signature', async () => {
  let stageInstances = 0;
  function StageSurface({ imageHandles }) {
    useEffect(() => { stageInstances += 1; }, []);
    return <div data-testid="konva-image-surface" data-images={imageHandles.size} />;
  }
  mountActivation({ shell: StageSurface });
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 1, height: 1, close: vi.fn() })));
  const editor = editorWithPicture();
  const { EditorProvider } = await import('../EditorProvider.jsx');
  const { PresentationEditorProvider, PresentationCanvas } = await import('../PresentationEditor.jsx');
  render(<EditorProvider editor={editor}><PresentationEditorProvider source={sourceFor(() => ({ bytes: PNG, contentType: 'image/png' }))}><PresentationCanvas surface="konva" /></PresentationEditorProvider></EditorProvider>);
  await waitFor(() => expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-images', '2'));
  expect(stageInstances).toBe(1);
  const snapshot = editor.getSnapshot();
  act(() => editor.dispatch('presentation.removeObject', { slideId: 's1', objectId: 'picture-2' }, { expectedRevision: snapshot.revision }));
  await waitFor(() => expect(screen.getByTestId('konva-image-surface')).toHaveAttribute('data-images', '1'));
  expect(stageInstances).toBe(1);
  expect(screen.queryByLabelText('Slide artwork')).toBeNull();
  editor.dispose();
});

it('owns an independent decoded-image cache for each canvas in one provider', async () => {
  mountActivation({ shell: ({ imageHandles }) => (
    <div data-testid="konva-image-surface" data-images={imageHandles.size} data-closed={[...imageHandles.values()].some(bitmap => bitmap.closed)} />
  ) });
  const caches = [];
  vi.doMock('@stagecraft/renderer/canvas/imageCache.js', async importOriginal => {
    const actual = await importOriginal();
    return { ...actual, createCanonicalImageCache: options => {
      const cache = actual.createCanonicalImageCache(options);
      caches.push(cache);
      return cache;
    } };
  });
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 1, height: 1, closed: false, close() { this.closed = true; } })));
  const editor = editorWithPicture();
  const { EditorProvider } = await import('../EditorProvider.jsx');
  const { PresentationEditorProvider, PresentationCanvas } = await import('../PresentationEditor.jsx');
  const firstSource = sourceFor(() => ({ bytes: PNG, contentType: 'image/png' }));
  const tree = source => <EditorProvider editor={editor}><PresentationEditorProvider source={source}><PresentationCanvas surface="konva" /><PresentationCanvas surface="konva" /></PresentationEditorProvider></EditorProvider>;
  const view = render(tree(firstSource));
  await waitFor(() => expect(screen.getAllByTestId('konva-image-surface')).toHaveLength(2));
  expect(caches).toHaveLength(2);
  expect(caches[0]).not.toBe(caches[1]);
  expect(screen.getAllByTestId('konva-image-surface').every(surface => surface.dataset.closed === 'false')).toBe(true);
  const dispose = caches.map(cache => vi.spyOn(cache, 'dispose'));
  view.rerender(tree(sourceFor(() => ({ bytes: PNG, contentType: 'image/png' }))));
  await waitFor(() => expect(caches).toHaveLength(4));
  expect(dispose.every(spy => spy.mock.calls.length === 1)).toBe(true);
  expect(caches[2]).not.toBe(caches[3]);
  const disposeCurrent = caches.slice(2).map(cache => vi.spyOn(cache, 'dispose'));
  view.unmount();
  expect(disposeCurrent.every(spy => spy.mock.calls.length === 1)).toBe(true);
  editor.dispose();
});

it('does not retry a failed image decode on unrelated slide revisions', async () => {
  mountActivation();
  const getImage = vi.fn(() => null);
  const editor = editorWithPicture({ includeShape: true });
  const { EditorProvider } = await import('../EditorProvider.jsx');
  const { PresentationEditorProvider, PresentationCanvas } = await import('../PresentationEditor.jsx');
  render(<EditorProvider editor={editor}><PresentationEditorProvider source={sourceFor(getImage)}><PresentationCanvas surface="konva" /></PresentationEditorProvider></EditorProvider>);
  await waitFor(() => expect(screen.getByRole('status')).toHaveAttribute('data-diagnostic-code', 'image-asset-missing'));
  const callsAfterFailure = getImage.mock.calls.length;
  expect(callsAfterFailure).toBeGreaterThanOrEqual(2);
  const snapshot = editor.getSnapshot();
  act(() => editor.dispatch('presentation.setGeometry', {
    slideId: 's1', objectId: 'shape-1',
    geometry: { ...snapshot.document.slides[0].objects[2].geometry, x: 2100000 },
  }, { expectedRevision: snapshot.revision }));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(getImage).toHaveBeenCalledTimes(callsAfterFailure);
  expect(screen.getByRole('status')).toHaveAttribute('data-diagnostic-code', 'image-asset-missing');
  editor.dispose();
});

it('revisits a decoded image slide on its first committed render without cache resolution or decoding', async () => {
  mountActivation();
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
  mountActivation({ shell: ({ imageHandles }) => {
    const handles = [...imageHandles.values()];
    const closed = handles.some(bitmap => bitmap.closed);
    return <div data-testid="konva-image-surface" data-images={handles.length} data-closed={String(closed)} />;
  } });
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
  const renderedImageTags = [];
  mountActivation({ shell: ({ imageHandles }) => {
    const tag = imageHandles.get('picture-1')?.tag ?? 'none';
    renderedImageTags.push(tag);
    return <div data-testid="konva-image-surface" data-first-image={tag} />;
  } });
  const pending = [];
  vi.stubGlobal('createImageBitmap', vi.fn(() => new Promise(resolve => pending.push(resolve))));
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
  mountActivation({ shell: () => <div data-testid="konva-image-surface" /> });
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
