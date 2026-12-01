import { describe, expect, it } from 'vitest';
import { createDocument } from '@stagecraft/core/document';
import { nativeImageAppearanceInput } from '@stagecraft/core/lib/nativeAppearance.js';
import { imageNodeDescriptor } from './image.js';
import { buildCanonicalScene } from './scene.js';

const picture = (overrides = {}) => {
  const object = {
    id: 'pic-1',
    type: 'image',
    source: { format: 'pptx', part: 'ppt/slides/slide1.xml', path: [2, 0] },
    geometry: { x: 190500, y: 95250, width: 1905000, height: 952500, rotation: 0 },
    image: { assetId: 'asset:rel:ppt/slides/slide1.xml:rId2', alt: 'A picture' },
    extensions: {
      pptxImage: { format: 'png', fill: 'stretch', effects: 'none', flipH: false, flipV: false, crop: { left: 0, top: 0, right: 0, bottom: 0 }, orientation: 1 },
    },
    ...overrides,
  };
  return {
    ...object,
    extensions: {
      ...object.extensions,
      stagecraftNativeAppearance: {
        version: 1,
        sourceFormat: 'pptx',
        appearanceResolved: true,
        input: nativeImageAppearanceInput(object),
      },
    },
  };
};

describe('canonical image descriptor', () => {
  it('describes a proved picture in scene units', () => {
    const descriptor = imageNodeDescriptor(picture());
    expect(descriptor).toMatchObject({
      kind: 'image',
      id: 'pic-1',
      assetId: 'asset:rel:ppt/slides/slide1.xml:rId2',
      frame: { x: 20, y: 10, width: 200, height: 100, rotation: 0 },
      crop: { left: 0, top: 0, right: 0, bottom: 0 },
      flipH: false,
      flipV: false,
      alpha: 1,
      hitShape: 'rect',
    });
    expect(descriptor.textIds).toBeUndefined();
  });

  it('carries the crop as source fractions and the frame rotation and flips', () => {
    const object = picture({
      geometry: { x: 0, y: 0, width: 190500, height: 190500, rotation: 270 },
    });
    object.extensions.pptxImage = { ...object.extensions.pptxImage, flipH: true, crop: { left: 10000, top: 20000, right: 30000, bottom: 40000 } };
    object.extensions.stagecraftNativeAppearance = {
      ...object.extensions.stagecraftNativeAppearance,
      input: nativeImageAppearanceInput(object),
    };
    const descriptor = imageNodeDescriptor(object);
    expect(descriptor.frame.rotation).toBe(270);
    expect(descriptor.flipH).toBe(true);
    expect(descriptor.flipV).toBe(false);
    expect(descriptor.crop).toEqual({ left: 0.1, top: 0.2, right: 0.3, bottom: 0.4 });
  });

  it('refuses an unproved, stale or unsupported picture', () => {
    const unproved = picture();
    delete unproved.extensions.stagecraftNativeAppearance;
    expect(imageNodeDescriptor(unproved)).toBeNull();
    const stale = picture();
    stale.geometry.x += 9525;
    expect(imageNodeDescriptor(stale)).toBeNull();
    const tiled = picture();
    tiled.extensions.pptxImage.fill = 'tile';
    tiled.extensions.stagecraftNativeAppearance.input = nativeImageAppearanceInput(tiled);
    expect(imageNodeDescriptor(tiled)).toBeNull();
    expect(imageNodeDescriptor({ type: 'shape' })).toBeNull();
  });

  it('refuses frames whose far edge overflows the safe integer range', () => {
    // A rectangle whose x+width or y+height escapes MAX_SAFE_INTEGER cannot be placed or clipped
    // reliably, so the descriptor (like every other canonical node) must refuse it.
    const overflowingX = picture({ geometry: { x: Number.MAX_SAFE_INTEGER, y: 0, width: 2, height: 95250, rotation: 0 } });
    expect(imageNodeDescriptor(overflowingX)).toBeNull();
    const overflowingY = picture({ geometry: { x: 0, y: Number.MAX_SAFE_INTEGER, width: 190500, height: 2, rotation: 0 } });
    expect(imageNodeDescriptor(overflowingY)).toBeNull();
    // The same frame one unit below the edge is still admissible.
    const atEdge = picture({ geometry: { x: Number.MAX_SAFE_INTEGER - 1, y: 0, width: 1, height: 95250, rotation: 0 } });
    expect(imageNodeDescriptor(atEdge)).toBeTruthy();
  });

  it('is not activated by the scene in IMG-1a', () => {
    const document = createDocument({
      assets: [{ id: 'asset:rel:ppt/slides/slide1.xml:rId2', extensions: { stagecraftAuthored: true, contentType: 'image/png' } }],
      slides: [{ id: 's', extensions: { stagecraftAuthored: true }, objects: [picture()] }],
    });
    const result = buildCanonicalScene(document, 's');
    expect(result.status).toBe('unsupported');
    expect(result.diagnostics).toEqual([{ code: 'object-type', objectId: 'pic-1' }]);
  });
});
