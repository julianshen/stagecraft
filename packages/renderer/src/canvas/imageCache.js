// Canonical image decode cache (contract §2): one bounded store of decoded pictures per renderer,
// keyed by source-session identity + asset id, with in-flight deduplication, an LRU across slides and
// a hard decoded-memory cap. The host supplies the bytes through a resolver backed by its source
// session; nothing here fetches, opens URLs or touches the DOM at import time.
//
// Two rules make the decoding correct rather than merely bounded:
//   * the crop is decoded, not painted — `createImageBitmap` takes the source rectangle, so a cropped
//     picture keeps its pixel density instead of upscaling a shrunken slice;
//   * an entry is only reused when it is at least as large as the frame now needs, so a picture that
//     is enlarged re-decodes instead of staying blurry.

/** Hard cap on decoded image memory (contract §2). */
export const IMAGE_CACHE_LIMIT_BYTES = 256 * 1024 * 1024;

/**
 * The source pixel size read from the encoded bytes, `{ w, h }` or null when unreadable. This mirrors
 * core's `imageBytesSize` (IMG-0 is adding it; import that instead once it is on the branch) and covers
 * exactly the formats the picture proof admits: PNG and JPEG.
 */
export function readImageSourceSize(bytes) {
  if (!bytes || bytes.length < 24) return null;
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (png) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16);
    const height = view.getUint32(20);
    return width > 0 && height > 0 ? { w: width, h: height } : null;
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    // Walk the JPEG segments to the first frame header (SOF0-SOF15, excluding DHT/JPG/DAC).
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let at = 2;
    while (at + 9 < bytes.length) {
      if (bytes[at] !== 0xff) return null;
      while (bytes[at + 1] === 0xff) at += 1;
      const marker = bytes[at + 1];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const height = view.getUint16(at + 5);
        const width = view.getUint16(at + 7);
        return width > 0 && height > 0 ? { w: width, h: height } : null;
      }
      at += 2 + view.getUint16(at + 2);
    }
  }
  return null;
}

/** Decoded bytes for a bitmap: RGBA, whatever the compressed size was. */
export const decodedImageBytes = (width, height) => width * height * 4;

const pixels = (value, fallback) => (Number.isFinite(value) && value > 0 ? value : fallback);
const clampFraction = value => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

/** The source rectangle a crop shows, in source pixels, and the size it should decode at. */
export function imageDecodeRegion({ source, crop, frame, zoom = 4, dpr = 2 }) {
  const region = crop ?? {};
  const sourceWidth = pixels(source?.width, 1);
  const sourceHeight = pixels(source?.height, 1);
  const left = clampFraction(region.left) * sourceWidth;
  const top = clampFraction(region.top) * sourceHeight;
  const width = Math.max(1, Math.round(sourceWidth * (1 - clampFraction(region.left) - clampFraction(region.right))));
  const height = Math.max(1, Math.round(sourceHeight * (1 - clampFraction(region.top) - clampFraction(region.bottom))));
  // The largest on-slide display size at 400% / DPR 2, capped at the cropped source and never below 1.
  const displayWidth = Math.max(1, Math.ceil(pixels(frame?.width, 1) * zoom * dpr));
  const displayHeight = Math.max(1, Math.ceil(pixels(frame?.height, 1) * zoom * dpr));
  return {
    rect: { sx: Math.round(left), sy: Math.round(top), sw: Math.min(width, sourceWidth), sh: Math.min(height, sourceHeight) },
    target: { width: Math.max(1, Math.min(width, displayWidth)), height: Math.max(1, Math.min(height, displayHeight)) },
  };
}

/** Backwards-compatible size helper: the decode target alone. */
export const imageDecodeSize = options => imageDecodeRegion(options).target;

// A 2×1 JPEG tagged EXIF orientation 6 — the stored raster comes back 2×1 only when the decode
// honours `imageOrientation: 'none'`. Same probe bytes core imageOrientation.js uses for the reverse
// question ("does this engine apply EXIF?").
const ORIENTATION_PROBE = '/9j/4AAQSkZJRgABAQAAAQABAAD/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAABAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKAAD//Z';
const probeBytes = () => Uint8Array.from(atob(ORIENTATION_PROBE), character => character.charCodeAt(0));

/**
 * Byte-backed, downsampled, crop-aware decode that never applies EXIF orientation (IMG-0 IC2 / IR4).
 * `options.rect` is the source rectangle in source pixels; `options.target` the size to resize to.
 */
export async function decodeImageBitmap(bytes, contentType, options = {}) {
  if (typeof createImageBitmap !== 'function' || typeof Blob !== 'function') throw new Error('decode unavailable');
  const blob = new Blob([bytes], { type: contentType || 'application/octet-stream' });
  const init = { imageOrientation: 'none' };
  if (options.target) Object.assign(init, { resizeWidth: options.target.width, resizeHeight: options.target.height, resizeQuality: 'high' });
  // The crop rectangle is the createImageBitmap overload (image, sx, sy, sw, sh, options); passing
  // sx/sy/sw/sh as option keys is silently ignored and would squash the whole picture into the size.
  const bitmap = options.rect
    ? await createImageBitmap(blob, options.rect.sx, options.rect.sy, options.rect.sw, options.rect.sh, init)
    : await createImageBitmap(blob, init);
  return { bitmap, width: bitmap.width, height: bitmap.height };
}

// Key components are escaped so a session key or asset id can never prefix-match another one.
const keyPart = value => encodeURIComponent(String(value ?? ''));
const assetPrefix = (sessionKey, assetId) => `${keyPart(sessionKey)}|${keyPart(assetId)}|`;
// A decode is identified by the session, the asset, the exact source region and the target size: two
// pictures may share one asset with different a:srcRect crops, and those are different decodes.
const regionKey = (sessionKey, assetId, rect, target) =>
  `${regionPrefix(sessionKey, assetId, rect)}${target.width}x${target.height}`;
const regionPrefix = (sessionKey, assetId, rect) =>
  `${assetPrefix(sessionKey, assetId)}${rect.sx},${rect.sy},${rect.sw},${rect.sh}|`;

/**
 * The decoded-image store.
 *
 * `ensure(descriptors, resolve, { sessionKey })` answers `{ status, handles, diagnostics }`:
 *   - `image-asset-missing`   the resolver has no bytes for the asset,
 *   - `image-size-unknown`    the picture is cropped and the resolver did not give the source size,
 *   - `image-orientation-unsupported` the proof records EXIF orientation ≠ 1 and this engine cannot
 *                             guarantee a stored-raster decode,
 *   - `image-decode-failed`   the decode rejected,
 *   - `image-memory-cap`      the slide's pictures cannot fit the cap after downsampling and eviction.
 *
 * Evicted or replaced bitmaps are queued and closed at the start of the next `ensure` — by then the
 * paint that followed the previous `ensure` has finished (paint is synchronous after it resolves), so
 * no live draw can be holding one. `dispose()` closes everything, queued or not.
 */
export function createCanonicalImageCache({ limitBytes = IMAGE_CACHE_LIMIT_BYTES, decode = decodeImageBitmap, concurrency = 4 } = {}) {
  const entries = new Map();
  const inFlight = new Map();
  const retired = [];
  let totalBytes = 0;
  let disposed = false;
  let orientationSupport = null;

  const retire = bitmap => { if (bitmap?.close) retired.push(bitmap); };
  const flushRetired = () => { while (retired.length) retired.pop().close(); };

  const remove = key => {
    const entry = entries.get(key);
    if (!entry) return null;
    entries.delete(key);
    totalBytes -= entry.bytes;
    return entry;
  };

  const touch = (key, entry) => { entries.delete(key); entries.set(key, entry); };

  const evictWhileOverLimit = protectedKeys => {
    while (totalBytes > limitBytes) {
      const victim = [...entries.keys()].find(key => !protectedKeys.has(key));
      if (!victim) return false;
      retire(remove(victim).bitmap);
    }
    return true;
  };

  /** An entry for the same asset and region whose bitmap is at least the size now needed. */
  const reusableFor = (sessionKey, assetId, rect, target) => {
    const prefix = regionPrefix(sessionKey, assetId, rect);
    for (const [key, entry] of entries) {
      if (!key.startsWith(prefix)) continue;
      if (entry.width >= target.width && entry.height >= target.height) {
        touch(key, entry);
        return { key, entry };
      }
    }
    return null;
  };

  async function orientationSupported() {
    if (orientationSupport === null) {
      orientationSupport = Promise.resolve()
        .then(() => decode(probeBytes(), 'image/jpeg', {}))
        .then(decoded => {
          const stored = decoded.width === 2 && decoded.height === 1;
          decoded.bitmap?.close?.();
          return stored;
        })
        .catch(() => false);
    }
    return orientationSupport;
  }

  async function decodeOne(descriptor, input, sessionKey, region) {
    const key = regionKey(sessionKey, descriptor.assetId, region.rect, region.target);
    // One decode per session, asset, region and target, even when several pictures ask at once.
    if (!inFlight.has(key)) {
      inFlight.set(key, decode(input.bytes, input.contentType, region).then(decoded => ({
        key,
        entry: { bitmap: decoded.bitmap, width: decoded.width, height: decoded.height, bytes: decodedImageBytes(decoded.width, decoded.height), sessionKey, assetId: descriptor.assetId },
      })).finally(() => inFlight.delete(key)));
    }
    return inFlight.get(key);
  }

  // A disposal while work was in flight cannot be undone: nothing is retained and the caller stays on
  // the SVG surface.
  const disposedRefusal = (diagnostics = []) => ({ status: 'refused', handles: new Map(), diagnostics: [...diagnostics, { code: 'image-cache-disposed' }] });

  async function ensure(descriptors, resolve, { sessionKey = '' } = {}) {
    if (disposed) throw new Error('CANONICAL_IMAGE_CACHE_DISPOSED');
    flushRetired();
    const handles = new Map();
    const diagnostics = [];
    const wanted = [];
    const protectedKeys = new Set();

    for (const descriptor of descriptors ?? []) {
      if (!descriptor?.assetId) continue;
      const input = await resolve(descriptor.assetId);
      if (disposed) return disposedRefusal();
      if (!input?.bytes) { diagnostics.push({ code: 'image-asset-missing', objectId: descriptor.id }); continue; }
      // The source size decides the crop rectangle and the downsample target. A resolver that does not
      // know it is fine: read it from the bytes, and refuse only when they are unreadable.
      if (!(input.width > 0 && input.height > 0)) {
        const measured = readImageSourceSize(input.bytes);
        if (!measured) { diagnostics.push({ code: 'image-size-unknown', objectId: descriptor.id }); continue; }
        input.width = measured.w;
        input.height = measured.h;
      }
      if ((descriptor.orientation ?? 1) !== 1) {
        const supported = await orientationSupported();
        if (disposed) return disposedRefusal();
        if (!supported) {
          diagnostics.push({ code: 'image-orientation-unsupported', objectId: descriptor.id });
          continue;
        }
      }
      // The crop is part of the decode identity: two pictures may share one asset with different
      // a:srcRect crops, and those must not alias each other.
      const region = imageDecodeRegion({ source: { width: input.width, height: input.height }, crop: descriptor.crop, frame: descriptor.frame });
      const reusableEntry = reusableFor(sessionKey, descriptor.assetId, region.rect, region.target);
      if (reusableEntry) {
        handles.set(descriptor.id ?? descriptor.assetId, reusableEntry.entry.bitmap);
        protectedKeys.add(reusableEntry.key);
        continue;
      }
      wanted.push({ descriptor, input, region });
    }

    // B3: the slide has to fit after downsampling. Decode sizes are known before decoding.
    let newBytes = 0;
    for (const item of wanted) newBytes += decodedImageBytes(item.region.target.width, item.region.target.height);
    if (newBytes > limitBytes) {
      for (const item of wanted) diagnostics.push({ code: 'image-memory-cap', objectId: item.descriptor.id });
      return { status: 'refused', handles, diagnostics };
    }

    // B8: decode a slide's pictures a few at a time rather than one await at a time.
    const decoded = [];
    for (let at = 0; at < wanted.length; at += concurrency) {
      const batch = wanted.slice(at, at + concurrency);
      const settled = await Promise.all(batch.map(async item => {
        try { return await decodeOne(item.descriptor, item.input, sessionKey, item.region); }
        catch { diagnostics.push({ code: 'image-decode-failed', objectId: item.descriptor.id }); return null; }
      }));
      if (disposed) {
        // A disposal while the decode ran cannot be undone: close what was produced and keep nothing.
        for (const result of settled) if (result) retire(result.entry.bitmap);
        flushRetired();
        return disposedRefusal(diagnostics);
      }
      for (const result of settled) if (result) decoded.push(result);
    }

    // Store each decode once (same-crop twins share one result) and never retire a live bitmap: the
    // existing entry is only replaced when the incoming bitmap is a different object.
    for (const { key, entry } of decoded) {
      // A second decode of the same key can still land: the in-flight map clears as soon as the first
      // result settles, so a run that passed its reuse check before that stores afterwards. The live
      // entry wins; the incoming bitmap is retired rather than dropped, which would leak it.
      if (entries.has(key)) {
        const live = entries.get(key);
        touch(key, live);
        protectedKeys.add(key);
        if (live.bitmap !== entry.bitmap) retire(entry.bitmap);
        continue;
      }
      entries.set(key, entry);
      totalBytes += entry.bytes;
      protectedKeys.add(key);
      // A larger decode of the same region supersedes the smaller ones: retire them now instead of
      // leaving them to hold cap budget until LRU eviction.
      const prefix = key.slice(0, key.lastIndexOf('|') + 1);
      for (const [candidate, smaller] of [...entries]) {
        if (candidate === key || !candidate.startsWith(prefix) || protectedKeys.has(candidate)) continue;
        if (smaller.width > entry.width || smaller.height > entry.height) continue;
        retire(remove(candidate).bitmap);
      }
    }
    if (!evictWhileOverLimit(protectedKeys)) {
      // Everything left is this slide's: it cannot be admitted.
      for (const { key } of decoded) {
        const removed = remove(key);
        if (removed) retire(removed.bitmap);
      }
      for (const item of wanted) diagnostics.push({ code: 'image-memory-cap', objectId: item.descriptor.id });
      return { status: 'refused', handles, diagnostics };
    }
    // One handle per picture, even when two pictures shared a decode.
    for (const item of wanted) {
      const key = regionKey(sessionKey, item.descriptor.assetId, item.region.rect, item.region.target);
      const entry = entries.get(key);
      if (entry) handles.set(item.descriptor.id ?? item.descriptor.assetId, entry.bitmap);
    }
    return { status: diagnostics.length ? 'refused' : 'ready', handles, diagnostics };
  }

  return {
    ensure,
    get(sessionKey, assetId) {
      const prefix = assetPrefix(sessionKey, assetId);
      let found = null;
      for (const [key, entry] of entries) if (key.startsWith(prefix)) found = { key, entry };
      if (!found) return null;
      touch(found.key, found.entry);
      return found.entry.bitmap;
    },
    getStats() { return { entries: entries.size, bytes: totalBytes, limitBytes, retired: retired.length, disposed }; },
    /** Close bitmaps retired by eviction or replacement once no paint can hold them. */
    flushRetired,
    dispose() {
      disposed = true;
      for (const { bitmap } of entries.values()) bitmap?.close?.();
      entries.clear();
      totalBytes = 0;
      inFlight.clear();
      flushRetired();
    },
  };
}
