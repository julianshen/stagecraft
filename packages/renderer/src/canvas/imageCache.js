// Canonical image decode cache (contract §2): one bounded store of decoded pictures per renderer,
// keyed by source-session identity + asset id + decode size, with in-flight deduplication, an LRU
// across slides and a hard decoded-memory cap. The host supplies the bytes through a resolver backed
// by its source session; nothing here fetches, opens URLs or touches the DOM at import time.

/** Hard cap on decoded image memory (contract §2). */
export const IMAGE_CACHE_LIMIT_BYTES = 256 * 1024 * 1024;

/** Decoded bytes for a bitmap: RGBA, whatever the compressed size was. */
export const decodedImageBytes = (width, height) => width * height * 4;

const pixels = (value, fallback) => (Number.isFinite(value) && value > 0 ? value : fallback);

/**
 * The decode size for one picture: the largest on-slide display size at maximum supported zoom
 * (400%) and DPR 2, capped at the cropped source dimensions and never below one pixel. The crop is
 * applied first, so a cropped picture decodes only the source pixels it can show.
 */
export function imageDecodeSize({ source, crop, frame, zoom = 4, dpr = 2 }) {
  const region = crop ?? { left: 0, top: 0, right: 0, bottom: 0 };
  const croppedWidth = Math.max(1, Math.round(pixels(source?.width, 1) * (1 - (region.left ?? 0) - (region.right ?? 0))));
  const croppedHeight = Math.max(1, Math.round(pixels(source?.height, 1) * (1 - (region.top ?? 0) - (region.bottom ?? 0))));
  const displayWidth = Math.max(1, Math.ceil(pixels(frame?.width, 1) * zoom * dpr));
  const displayHeight = Math.max(1, Math.ceil(pixels(frame?.height, 1) * zoom * dpr));
  return { width: Math.max(1, Math.min(croppedWidth, displayWidth)), height: Math.max(1, Math.min(croppedHeight, displayHeight)) };
}

/** Byte-backed, downsampled decode that never applies EXIF orientation (see IMG-0 IC2 / IR4). */
export async function decodeImageBitmap(bytes, contentType, target) {
  if (typeof createImageBitmap !== 'function' || typeof Blob !== 'function') throw new Error('decode unavailable');
  const blob = new Blob([bytes], { type: contentType || 'application/octet-stream' });
  const options = { imageOrientation: 'none' };
  if (target) Object.assign(options, { resizeWidth: target.width, resizeHeight: target.height, resizeQuality: 'high' });
  const bitmap = await createImageBitmap(blob, options);
  return { bitmap, width: bitmap.width, height: bitmap.height };
}

const identity = (sessionKey, assetId) => `${sessionKey}|${assetId}`;

/**
 * The decoded-image store. `ensure` takes the picture descriptors a scene wants to paint and the host
 * resolver, and answers with a bitmap per asset id — or a refusal that keeps the caller on the SVG
 * surface. Evicted bitmaps are not closed (a paint may still be holding one); `dispose` closes them
 * once the renderer is finished, which is also when a source session is replaced.
 */
export function createCanonicalImageCache({ limitBytes = IMAGE_CACHE_LIMIT_BYTES, decode = decodeImageBitmap } = {}) {
  const entries = new Map();
  const inFlight = new Map();
  let totalBytes = 0;
  let disposed = false;

  const drop = key => {
    const entry = entries.get(key);
    if (!entry) return;
    entries.delete(key);
    totalBytes -= entry.bytes;
  };

  const remember = (key, entry) => {
    entries.set(key, entry);
    totalBytes += entry.bytes;
    while (totalBytes > limitBytes && entries.size > 1) drop(entries.keys().next().value);
  };

  const lookup = (sessionKey, assetId) => {
    const prefix = `${identity(sessionKey, assetId)}|`;
    for (const [key, entry] of entries) {
      if (!key.startsWith(prefix)) continue;
      entries.delete(key);
      entries.set(key, entry); // touch: most recently used last
      return { key, entry };
    }
    return null;
  };

  async function load(descriptor, input, sessionKey) {
    const target = input.width && input.height
      ? imageDecodeSize({ source: { width: input.width, height: input.height }, crop: descriptor.crop, frame: descriptor.frame })
      : null;
    const key = `${identity(sessionKey, descriptor.assetId)}|${target ? `${target.width}x${target.height}` : 'source'}`;
    const pending = inFlight.get(key);
    if (pending) return pending;
    const promise = Promise.resolve()
      .then(() => decode(input.bytes, input.contentType, target))
      .then(decoded => {
        const bytes = decodedImageBytes(decoded.width, decoded.height);
        if (bytes > limitBytes) {
          decoded.bitmap?.close?.();
          return null;
        }
        remember(key, { bitmap: decoded.bitmap, bytes, sessionKey, assetId: descriptor.assetId });
        return decoded.bitmap;
      })
      .finally(() => inFlight.delete(key));
    inFlight.set(key, promise);
    return promise;
  }

  async function ensure(descriptors, resolve, { sessionKey = '' } = {}) {
    if (disposed) throw new Error('CANONICAL_IMAGE_CACHE_DISPOSED');
    const handles = new Map();
    const diagnostics = [];
    for (const descriptor of descriptors ?? []) {
      if (!descriptor?.assetId) continue;
      const cached = lookup(sessionKey, descriptor.assetId);
      if (cached) { handles.set(descriptor.assetId, cached.entry.bitmap); continue; }
      const input = await resolve(descriptor.assetId);
      if (!input?.bytes) { diagnostics.push({ code: 'image-asset-missing', objectId: descriptor.id }); continue; }
      let bitmap = null;
      try { bitmap = await load(descriptor, input, sessionKey); }
      catch { diagnostics.push({ code: 'image-decode-failed', objectId: descriptor.id }); continue; }
      if (!bitmap) { diagnostics.push({ code: 'image-memory-cap', objectId: descriptor.id }); continue; }
      handles.set(descriptor.assetId, bitmap);
    }
    return { status: diagnostics.length ? 'refused' : 'ready', handles, diagnostics };
  }

  return {
    ensure,
    get(sessionKey, assetId) { return lookup(sessionKey, assetId)?.entry.bitmap ?? null; },
    getStats() { return { entries: entries.size, bytes: totalBytes, limitBytes, disposed }; },
    dispose() {
      disposed = true;
      for (const { bitmap } of entries.values()) bitmap?.close?.();
      entries.clear();
      totalBytes = 0;
      inFlight.clear();
    },
  };
}
