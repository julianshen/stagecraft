import { isNativeImageAppearanceValid } from '@stagecraft/core/lib/nativeAppearance.js';

import { EMU_PER_PX as PX, validCanonicalGeometry } from './units.js';

/**
 * The validated descriptor paint needs for a proved picture, in scene units. Everything here comes
 * from the object and its proof — no theme lookup, no Office XML — so paint cannot re-interpret the
 * source. `crop` is the a:srcRect inset as a fraction of the source on each side; IMG-1b converts it
 * to source pixels at decode time and uses the same numbers for the destination rectangle.
 */
export function imageNodeDescriptor(object) {
  // The proof check covers the picture cues; the frame rule is the one every canonical node shares,
  // including the far-edge overflow check the proof does not perform.
  if (!isNativeImageAppearanceValid(object) || !validCanonicalGeometry(object.geometry)) return null;
  const geometry = object.geometry;
  const appearance = object.extensions.pptxImage;
  return Object.freeze({
    kind: 'image',
    id: object.id,
    assetId: object.image.assetId,
    geometry: Object.freeze({ ...geometry }),
    frame: Object.freeze({
      x: geometry.x / PX,
      y: geometry.y / PX,
      width: geometry.width / PX,
      height: geometry.height / PX,
      rotation: geometry.rotation ?? 0,
    }),
    crop: Object.freeze({
      left: appearance.crop.left / 100000,
      top: appearance.crop.top / 100000,
      right: appearance.crop.right / 100000,
      bottom: appearance.crop.bottom / 100000,
    }),
    flipH: appearance.flipH,
    flipV: appearance.flipV,
    // Effects are proved 'none', so the only alpha is the picture's own.
    alpha: 1,
    hitShape: 'rect',
  });
}
