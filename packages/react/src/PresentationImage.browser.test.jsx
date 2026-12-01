import { afterEach, expect, it } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { createEditor } from '@stagecraft/core/editor';
import { createDocument, documentPlugin, presentationPlugin, validateDocument } from '@stagecraft/core/document';
import { EditorProvider } from './EditorProvider.jsx';
import { PresentationEditor } from './PresentationEditor.jsx';
import './PresentationEditor.css';

afterEach(cleanup);

async function twoColorPng() {
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 1;
  const context = canvas.getContext('2d');
  context.fillStyle = '#ff0000';
  context.fillRect(0, 0, 1, 1);
  context.fillStyle = '#0000ff';
  context.fillRect(1, 0, 1, 1);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

it('stretches a picture to its frame in Standard view when the source and frame aspect ratios differ', async () => {
  const bytes = await twoColorPng();
  const slideId = 'image-fit-slide';
  const assetId = 'two-color-image';
  const doc = createDocument({
    assets: [{ id: assetId, extensions: { stagecraftAuthored: true, contentType: 'image/png' } }],
    slides: [{
      id: slideId,
      extensions: { stagecraftAuthored: true },
      objects: [{
        id: 'portrait-frame',
        type: 'image',
        geometry: { x: 127000, y: 127000, width: 1270000, height: 2540000 },
        image: { assetId, alt: 'Two color test image' },
        extensions: { stagecraftAuthored: true },
      }],
    }],
  });
  const editor = createEditor({ document: doc, validateDocument, plugins: [documentPlugin, presentationPlugin] });
  const source = {
    capabilities: { readOnly: false, edits: [] },
    getImage: id => id === assetId ? { bytes: bytes.slice(), contentType: 'image/png' } : null,
  };
  const view = render(
    <EditorProvider editor={editor}>
      <PresentationEditor source={source} surface="svg" showToolbar={false} showSlideList={false} showAttributePanel={false} showNotesPanel={false} />
    </EditorProvider>,
  );

  try {
    const image = view.container.querySelector('img.stagecraft-presentation-image');
    await waitFor(() => expect(image?.naturalWidth).toBe(2));
    const frame = image.closest('.stagecraft-presentation-object');
    expect(image.naturalHeight).toBe(1);
    expect(frame.getBoundingClientRect().height).toBeGreaterThan(frame.getBoundingClientRect().width);
    expect(getComputedStyle(image).objectFit).toBe('fill');
  } finally {
    act(() => editor.dispose());
    view.unmount();
  }
});
