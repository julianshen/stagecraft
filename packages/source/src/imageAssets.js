// Preview image selection: the one place that decides which native PNG/JPEG assets the session will
// serve and how their bytes are sniffed. `openPresentation` builds the preview map from it, and the
// native appearance projector admits a picture only when its asset is in that same set — otherwise a
// proved picture could have no bytes to paint.
//
// Read-only: original retained package bytes are never touched or rewritten.

import { imageContentTypeForFormat } from '@stagecraft/core/lib/nativeAppearance.js';

export const IMAGE_LIMITS = Object.freeze({ maxBytes: 5 * 1024 * 1024, maxTotalBytes: 32 * 1024 * 1024, maxImages: 64 });

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The content type of an embedded PNG or JPEG, else null. */
export const sniffImage = bytes => {
  if (!bytes || bytes.length < 8) return null;
  if (PNG_SIGNATURE.every((value, index) => bytes[index] === value)) return imageContentTypeForFormat('png');
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    for (let at = bytes.length - 2; at > 2; at -= 1) {
      if (bytes[at] === 0xff && bytes[at + 1] === 0xd9) return imageContentTypeForFormat('jpeg');
    }
  }
  return null;
};

/**
 * Bounded preview bytes for the package's embedded PNG/JPEG assets, in document order, under
 * IMAGE_LIMITS. Assets that do not fit (or whose bytes are unreadable) are reported as skipped and
 * get no preview.
 */
export async function extractPreviewAssets(zip, assets) {
  const previews = new Map();
  const skipped = [];
  let totalBytes = 0;
  for (const asset of assets ?? []) {
    const part = asset.source?.part;
    if (!part || asset.extensions?.externalTarget || asset.extensions?.directory) continue;
    const entry = zip.file(part);
    if (!entry) continue;
    try {
      const bytes = new Uint8Array(await entry.async('uint8array'));
      if (bytes.length > IMAGE_LIMITS.maxBytes) { skipped.push(asset.id); continue; }
      const contentType = sniffImage(bytes);
      if (!contentType) continue; // not PNG/JPEG: no preview rather than a wrong one
      if (previews.size >= IMAGE_LIMITS.maxImages || totalBytes + bytes.length > IMAGE_LIMITS.maxTotalBytes) { skipped.push(asset.id); continue; }
      previews.set(asset.id, { bytes, contentType });
      totalBytes += bytes.length;
    } catch { skipped.push(asset.id); }
  }
  return { previews, skipped };
}
