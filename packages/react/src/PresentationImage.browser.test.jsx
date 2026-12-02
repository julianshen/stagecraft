import { afterEach, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createEditor } from '@stagecraft/core/editor';
import { createDocument, documentPlugin, presentationPlugin, validateDocument } from '@stagecraft/core/document';
import { imageBytesSize } from '@stagecraft/core/lib/imageSize.js';
import { jpegOrientation } from '@stagecraft/core/lib/imageOrientation.js';
import { nativeImageAppearanceProof } from '@stagecraft/core/lib/nativeAppearance.js';
import { EditorProvider } from './EditorProvider.jsx';
import { PresentationEditor } from './PresentationEditor.jsx';
import './styles/presentation-scope.css';
import './styles/presentation-slides.css';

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

async function fourColorPng() {
  const canvas = document.createElement('canvas');
  canvas.width = 4; canvas.height = 1;
  const context = canvas.getContext('2d');
  for (const [x, color] of ['#ff0000', '#00ff00', '#0000ff', '#ffff00'].entries()) {
    context.fillStyle = color;
    context.fillRect(x, 0, 1, 1);
  }
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

async function exif6Jpeg() {
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 1;
  const context = canvas.getContext('2d');
  context.fillStyle = '#ff0000'; context.fillRect(0, 0, 1, 1);
  context.fillStyle = '#0000ff'; context.fillRect(1, 0, 1, 1);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 1));
  const jpeg = new Uint8Array(await blob.arrayBuffer());
  const app1 = new Uint8Array([
    0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0, 0,
    0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0,
    0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0,
  ]);
  return new Uint8Array([...jpeg.subarray(0, 2), ...app1, ...jpeg.subarray(2)]);
}

it('fills authored pictures, contains imported pictures, and draws their actual pixels in Standard view', async () => {
  const bytes = await twoColorPng();
  const slideId = 'image-fit-slide';
  const assetId = 'two-color-image';
  const doc = createDocument({
    assets: [{ id: assetId, extensions: { stagecraftAuthored: true, contentType: 'image/png' } }],
    slides: [{
      id: slideId,
      extensions: { stagecraftAuthored: true },
      objects: [
        { id: 'authored-frame', type: 'image', geometry: { x: 127000, y: 127000, width: 1270000, height: 2540000 }, image: { assetId, alt: 'Authored image' }, extensions: { stagecraftAuthored: true } },
        { id: 'imported-frame', type: 'image', geometry: { x: 2540000, y: 127000, width: 1270000, height: 2540000 }, image: { assetId, alt: 'Imported image' }, extensions: {} },
      ],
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
    let authoredImage;
    let importedImage;
    await waitFor(() => {
      const images = view.container.querySelectorAll('img.stagecraft-presentation-image');
      authoredImage = images[0];
      importedImage = images[1];
      expect(authoredImage?.naturalWidth).toBe(2);
      expect(importedImage?.naturalWidth).toBe(2);
    });
    expect(authoredImage.naturalHeight).toBe(1);
    expect(authoredImage.closest('.stagecraft-presentation-object').getBoundingClientRect().height)
      .toBeGreaterThan(authoredImage.closest('.stagecraft-presentation-object').getBoundingClientRect().width);
    expect(getComputedStyle(authoredImage).objectFit).toBe('fill');
    expect(getComputedStyle(importedImage).objectFit).toBe('contain');
    expect(getComputedStyle(importedImage).imageOrientation).toBe('none');

    const screenshot = await page.screenshot({ save: false });
    const rendered = new Image();
    rendered.src = `data:image/png;base64,${screenshot}`;
    await rendered.decode();
    const canvas = document.createElement('canvas');
    canvas.width = rendered.naturalWidth;
    canvas.height = rendered.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(rendered, 0, 0);
    const ratio = canvas.width / window.innerWidth;
    const sample = (element, fx, fy) => {
      const rect = element.getBoundingClientRect();
      const x = Math.round((rect.left + rect.width * fx) * ratio);
      const y = Math.round((rect.top + rect.height * fy) * ratio);
      return [...context.getImageData(x, y, 1, 1).data].slice(0, 3);
    };
    const red = (rgb) => rgb[0] > 220 && rgb[1] < 40 && rgb[2] < 40;
    const blue = (rgb) => rgb[0] < 40 && rgb[1] < 40 && rgb[2] > 220;
    const white = (rgb) => rgb.every(channel => channel > 230);
    expect(red(sample(authoredImage, 0.08, 0.25))).toBe(true);
    expect(blue(sample(authoredImage, 0.92, 0.75))).toBe(true);
    expect(white(sample(importedImage, 0.5, 0.08))).toBe(true);
    expect(red(sample(importedImage, 0.08, 0.46))).toBe(true);
    expect(blue(sample(importedImage, 0.92, 0.54))).toBe(true);
  } finally {
    act(() => editor.dispose());
    view.unmount();
  }
});

it('normalizes an EXIF-6 JPEG before image registration and sizes from the upright stored pixels', async () => {
  const bytes = await exif6Jpeg();
  expect(jpegOrientation(bytes)).toBe(6);
  const editor = createEditor({ document: createDocument({ slides: [{ id: 'insert-slide', objects: [] }] }), validateDocument, plugins: [documentPlugin, presentationPlugin] });
  let storedBytes;
  const source = {
    capabilities: { readOnly: false, edits: ['object-image', 'slide-structure'] },
    registerImage: vi.fn(({ bytes: registered }) => { storedBytes = registered.slice(); return { assetId: 'upright-image' }; }),
    getImage: () => ({ bytes: storedBytes, contentType: 'image/jpeg' }),
  };
  const view = render(<EditorProvider editor={editor}><PresentationEditor source={source} /></EditorProvider>);
  try {
    fireEvent.click(screen.getByRole('tab', { name: 'Insert' }));
    const file = new File([bytes], 'phone.jpg', { type: 'image/jpeg' });
    file.arrayBuffer = async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    await act(async () => {
      fireEvent.change(document.querySelector('input[type="file"][accept="image/png,image/jpeg"]'), { target: { files: [file] } });
    });
    await waitFor(() => expect(source.registerImage).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(storedBytes).toBeInstanceOf(Uint8Array));
    expect(jpegOrientation(storedBytes)).toBe(1);
    expect(imageBytesSize(storedBytes)).toEqual({ w: 1, h: 2 });
    const inserted = editor.getSnapshot().document.slides[0].objects.find(object => object.type === 'image');
    expect(inserted.geometry.width).toBe(90 * 12700);
    expect(inserted.geometry.height).toBe(180 * 12700);
  } finally {
    act(() => editor.dispose());
    view.unmount();
  }
});

it('renders imported EXIF-6 picture pixels in stored orientation like PowerPoint', async () => {
  const bytes = await exif6Jpeg();
  const assetId = 'imported-exif-6';
  const editor = createEditor({ document: createDocument({
    assets: [{ id: assetId, extensions: { contentType: 'image/jpeg' } }],
    slides: [{ id: 'import-slide', objects: [{
      id: 'imported-exif-frame', type: 'image',
      geometry: { x: 127000, y: 127000, width: 1270000, height: 2540000 },
      image: { assetId }, extensions: {},
    }] }],
  }), validateDocument, plugins: [documentPlugin, presentationPlugin] });
  const source = {
    capabilities: { readOnly: true, edits: [] },
    getImage: id => id === assetId ? { bytes, contentType: 'image/jpeg' } : null,
  };
  const view = render(<EditorProvider editor={editor}><PresentationEditor source={source} surface="svg" showToolbar={false} showSlideList={false} showAttributePanel={false} showNotesPanel={false} /></EditorProvider>);
  try {
    let image;
    await waitFor(() => {
      image = view.container.querySelector('img.stagecraft-presentation-image');
      expect(image?.naturalWidth).toBeGreaterThan(0);
    });
    expect(getComputedStyle(image).imageOrientation).toBe('none');
    const screenshot = await page.screenshot({ save: false });
    const rendered = new Image();
    rendered.src = `data:image/png;base64,${screenshot}`;
    await rendered.decode();
    const canvas = document.createElement('canvas');
    canvas.width = rendered.naturalWidth;
    canvas.height = rendered.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(rendered, 0, 0);
    const rect = image.getBoundingClientRect();
    const ratio = canvas.width / window.innerWidth;
    const pixel = (x, y) => [...context.getImageData(Math.round((rect.left + rect.width * x) * ratio), Math.round((rect.top + rect.height * y) * ratio), 1, 1).data].slice(0, 3);
    expect(pixel(0.25, 0.5)[0]).toBeGreaterThan(200);
    expect(pixel(0.75, 0.5)[2]).toBeGreaterThan(200);
  } finally {
    act(() => editor.dispose());
    view.unmount();
  }
});

it('renders the proved PPTX crop and horizontal flip in Standard view', async () => {
  const bytes = await fourColorPng();
  const assetId = 'proved-crop-flip';
  const image = {
    id: 'proved-image', type: 'image',
    source: { format: 'pptx', part: 'ppt/slides/slide1.xml', path: [0] },
    geometry: { x: 127000, y: 127000, width: 2540000, height: 1270000, rotation: 0 },
    image: { assetId, alt: 'Cropped and flipped picture' },
    extensions: { pptxImage: { format: 'png', fill: 'stretch', effects: 'none', flipH: true, flipV: false, crop: { left: 25000, top: 0, right: 25000, bottom: 0 }, orientation: 1 } },
  };
  image.extensions.stagecraftNativeAppearance = nativeImageAppearanceProof(image);
  const editor = createEditor({ document: createDocument({
    assets: [{ id: assetId, extensions: { contentType: 'image/png' } }],
    slides: [{ id: 'image-standard', objects: [image] }],
  }), validateDocument, plugins: [documentPlugin, presentationPlugin] });
  const source = { capabilities: { readOnly: true, edits: [] }, getImage: id => id === assetId ? { bytes, contentType: 'image/png' } : null };
  const view = render(<EditorProvider editor={editor}><PresentationEditor source={source} surface="svg" showToolbar={false} showSlideList={false} showAttributePanel={false} showNotesPanel={false} /></EditorProvider>);
  try {
    let wrapper, imageElement;
    await waitFor(() => {
      wrapper = view.container.querySelector('[data-object-id="proved-image"]');
      imageElement = wrapper?.querySelector('img.stagecraft-presentation-image');
      expect(imageElement?.naturalWidth).toBe(4);
    });
    expect(getComputedStyle(imageElement).imageOrientation).toBe('none');
    const screenshot = await page.screenshot({ save: false });
    const rendered = new Image(); rendered.src = `data:image/png;base64,${screenshot}`; await rendered.decode();
    const canvas = document.createElement('canvas'); canvas.width = rendered.naturalWidth; canvas.height = rendered.naturalHeight;
    const context = canvas.getContext('2d'); context.drawImage(rendered, 0, 0);
    const rect = wrapper.getBoundingClientRect(), ratio = canvas.width / window.innerWidth;
    const pixel = x => [...context.getImageData(Math.round((rect.left + rect.width * x) * ratio), Math.round((rect.top + rect.height * 0.5) * ratio), 1, 1).data].slice(0, 3);
    const blue = pixel(0.25), green = pixel(0.75);
    expect(blue[2]).toBeGreaterThan(180); expect(blue[0]).toBeLessThan(80);
    expect(green[1]).toBeGreaterThan(180); expect(green[0]).toBeLessThan(80);
  } finally {
    act(() => editor.dispose());
    view.unmount();
  }
});

it('keeps alt text accessible for cropped and uncropped proved pictures in Standard view', async () => {
  const bytes = await fourColorPng();
  const assetId = 'proved-alt';
  const makePicture = (id, crop) => {
    const picture = {
      id,
      type: 'image',
      source: { format: 'pptx', part: 'ppt/slides/slide1.xml', path: [id === 'cropped-alt' ? 0 : 1] },
      geometry: { x: id === 'cropped-alt' ? 127000 : 1524000, y: 127000, width: 1270000, height: 1270000, rotation: 0 },
      image: { assetId, alt: id === 'cropped-alt' ? 'Cropped imported picture' : 'Uncropped imported picture' },
      extensions: { pptxImage: { format: 'png', fill: 'stretch', effects: 'none', flipH: false, flipV: false, ...(crop ? { crop } : {}), orientation: 1 } },
    };
    picture.extensions.stagecraftNativeAppearance = nativeImageAppearanceProof(picture);
    return picture;
  };
  const pictures = [
    makePicture('cropped-alt', { left: 10000, top: 0, right: 10000, bottom: 0 }),
    makePicture('uncropped-alt', null),
  ];
  const editor = createEditor({ document: createDocument({
    assets: [{ id: assetId, extensions: { contentType: 'image/png' } }],
    slides: [{ id: 'accessible-images', objects: pictures }],
  }), validateDocument, plugins: [documentPlugin, presentationPlugin] });
  const source = { capabilities: { readOnly: true, edits: [] }, getImage: id => id === assetId ? { bytes, contentType: 'image/png' } : null };
  const view = render(<EditorProvider editor={editor}><PresentationEditor source={source} surface="svg" showToolbar={false} showSlideList={false} showAttributePanel={false} showNotesPanel={false} /></EditorProvider>);
  try {
    await waitFor(() => expect([...view.container.querySelectorAll('img.stagecraft-presentation-image')].filter(image => image.naturalWidth > 0)).toHaveLength(2));
    expect(screen.getByRole('img', { name: 'Cropped imported picture' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Uncropped imported picture' })).toBeTruthy();
  } finally {
    act(() => editor.dispose());
    view.unmount();
  }
});
