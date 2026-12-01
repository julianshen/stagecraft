import { imageBytesSize } from '@stagecraft/core/lib/imageSize.js';

import { storedRasterDecodeSupported } from './decodeCapability.js';

// Canonical image decode cache (contract §2): one bounded store of decoded pictures per renderer,
// keyed by source-session identity + asset id, with in-flight deduplication, an LRU across slides and
// a hard decoded-memory cap. The host supplies the bytes through a resolver backed by its source
// session; nothing here fetches, opens URLs or touches the DOM at import time.
//
// This is the IMG path. The legacy store in `canvas/assets.js` (URL keys, `<img>` decode that applies
// EXIF, a count cap, never closes) retires with the old K scene; the two are deliberately separate —
// do not merge them.
//
// Two rules make the decoding correct rather than merely bounded:
//   * the crop is decoded, not painted — `createImageBitmap` takes the source rectangle, so a cropped
//     picture keeps its pixel density instead of upscaling a shrunken slice;
//   * an entry is only reused when it is at least as large as the frame now needs, so a picture that
//     is enlarged re-decodes instead of staying blurry.

/** Hard cap on decoded image memory (contract §2). */
export const IMAGE_CACHE_LIMIT_BYTES = 256 * 1024 * 1024;

/** The diagnostic codes `ensure` can report. IMG-2's surface decision maps these; do not re-spell them. */
export const IMAGE_DIAGNOSTIC_CODES = Object.freeze({
  assetMissing: 'image-asset-missing',
  sizeUnknown: 'image-size-unknown',
  orientationUnsupported: 'image-orientation-unsupported',
  decodeFailed: 'image-decode-failed',
  memoryCap: 'image-memory-cap',
  disposed: 'image-cache-disposed',
});

/** Decoded bytes for a bitmap: RGBA, whatever the compressed size was. */
export const decodedImageBytes = (width, height) => width * height * 4;

const pixels = (value, fallback) => (Number.isFinite(value) && value > 0 ? value : fallback);
const clampFraction = value => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

// A crop edge in source pixels: rounded, inside [0, size].
const edge = (fraction, size) => Math.min(size, Math.max(0, Math.round(clampFraction(fraction) * size)));

/** The source rectangle a crop shows, in source pixels, and the size it should decode at. */
export function imageDecodeRegion({ source, crop, frame, zoom = 4, dpr = 2 }) {
  const region = crop ?? {};
  const sourceWidth = pixels(source?.width, 1);
  const sourceHeight = pixels(source?.height, 1);
  // Edges, not lengths: rounding the offset and the length separately can end a pixel past the source
  // on an odd size, and createImageBitmap pads the overflow with transparent black. The rectangle is
  // then shifted back inside rather than shortened, so a crop always keeps at least one pixel.
  const left = edge(region.left, sourceWidth);
  const right = edge(1 - clampFraction(region.right), sourceWidth);
  const top = edge(region.top, sourceHeight);
  const bottom = edge(1 - clampFraction(region.bottom), sourceHeight);
  const width = Math.max(1, right - left);
  const height = Math.max(1, bottom - top);
  // The largest on-slide display size at 400% / DPR 2, capped at the cropped source and never below 1.
  const displayWidth = Math.max(1, Math.ceil(pixels(frame?.width, 1) * zoom * dpr));
  const displayHeight = Math.max(1, Math.ceil(pixels(frame?.height, 1) * zoom * dpr));
  return {
    rect: {
      sx: Math.min(left, sourceWidth - width), sy: Math.min(top, sourceHeight - height), sw: width, sh: height,
    },
    target: { width: Math.max(1, Math.min(width, displayWidth)), height: Math.max(1, Math.min(height, displayHeight)) },
  };
}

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

// A decode is identified by the session, the asset, the exact source region and the target size: two
// pictures may share one asset with different a:srcRect crops, and those are different decodes.
// JSON keeps every component distinct without escaping, so no id can prefix-match another.
const groupKey = (sessionKey, assetId, rect) => JSON.stringify([sessionKey, assetId, rect.sx, rect.sy, rect.sw, rect.sh]);
const decodeKey = (group, target) => JSON.stringify([group, target.width, target.height]);
const assetKey = (sessionKey, assetId) => JSON.stringify([sessionKey, assetId]);

/**
 * The decoded-image store.
 *
 * `ensure(descriptors, resolve, { sessionKey })` answers `{ status, handles, diagnostics }`; the
 * diagnostic codes are `IMAGE_DIAGNOSTIC_CODES` (asset missing, unknown size, unsupported EXIF
 * orientation, failed decode, memory cap, disposed).
 *
 * Evicted or replaced bitmaps are queued and closed at the start of the next `ensure` — by then the
 * paint that followed the previous `ensure` has finished (paint is synchronous after it resolves), so
 * no live draw can be holding one. `dispose()` closes everything, queued or not.
 */
export function createCanonicalImageCache({ limitBytes = IMAGE_CACHE_LIMIT_BYTES, decode = decodeImageBitmap, concurrency = 4 } = {}) {
  const entries = new Map(); // decodeKey -> { bitmap, width, height, bytes, group }
  const groups = new Map(); // groupKey -> Set<decodeKey>, so a region's entries are found without scans
  const inFlight = new Map(); // decodeKey -> Promise<{ key, entry }>
  const sourceSizes = new Map(); // assetKey -> { width, height }
  const retired = [];
  let totalBytes = 0;
  let disposed = false;

  const retire = bitmap => { if (bitmap?.close) retired.push(bitmap); };
  const flushRetired = () => { while (retired.length) retired.pop().close(); };

  const index = (key, group) => {
    if (!groups.has(group)) groups.set(group, new Set());
    groups.get(group).add(key);
  };
  const unindex = (key, group) => {
    const keys = groups.get(group);
    if (!keys) return;
    keys.delete(key);
    if (keys.size === 0) groups.delete(group);
  };

  const remove = key => {
    const entry = entries.get(key);
    if (!entry) return null;
    entries.delete(key);
    unindex(key, entry.group);
    totalBytes -= entry.bytes;
    return entry;
  };

  const touch = (key, entry) => { entries.delete(key); entries.set(key, entry); };

  const evictWhileOverLimit = protectedKeys => {
    while (totalBytes > limitBytes) {
      let victim = null;
      for (const key of entries.keys()) if (!protectedKeys.has(key)) { victim = key; break; }
      if (victim === null) return false;
      retire(remove(victim).bitmap);
    }
    return true;
  };

  /** An entry of the same region whose bitmap is at least the size now needed. */
  const reusableFor = (group, target) => {
    for (const key of groups.get(group) ?? []) {
      const entry = entries.get(key);
      if (!entry || entry.width < target.width || entry.height < target.height) continue;
      touch(key, entry);
      return { key, entry };
    }
    return null;
  };

  async function decodeOne(input, group, region) {
    const key = decodeKey(group, region.target);
    // One decode per session, asset, region and target, even when several pictures ask at once.
    if (!inFlight.has(key)) {
      inFlight.set(key, decode(input.bytes, input.contentType, region).then(decoded => ({
        key,
        entry: { bitmap: decoded.bitmap, width: decoded.width, height: decoded.height, bytes: decodedImageBytes(decoded.width, decoded.height), group },
      })).finally(() => inFlight.delete(key)));
    }
    return inFlight.get(key);
  }

  /**
   * Resolve the bytes of the given assets, deduplicated by asset and in parallel. An asset whose size
   * is already known is only resolved when a picture of it actually has to decode.
   */
  async function resolveAssets(assetIds, resolve, sessionKey) {
    const unique = new Map();
    for (const assetId of assetIds) if (!unique.has(assetKey(sessionKey, assetId))) unique.set(assetKey(sessionKey, assetId), assetId);
    if (unique.size === 0) return null;
    const answers = await Promise.all([...unique].map(async ([key, assetId]) => [key, await resolve(assetId)]));
    if (disposed) return 'disposed';
    const inputs = new Map();
    for (const [key, input] of answers) {
      if (!input?.bytes) continue;
      inputs.set(key, input);
      // The source size decides the crop rectangle and the downsample target. A resolver that does not
      // know it is fine: read it from the bytes, and refuse only when they are unreadable. A missing
      // asset is not remembered, so a resolver that gains it is asked again.
      if (input.width > 0 && input.height > 0) sourceSizes.set(key, { width: input.width, height: input.height });
      else {
        const measured = imageBytesSize(input.bytes);
        if (measured) sourceSizes.set(key, { width: measured.w, height: measured.h });
      }
    }
    return inputs;
  }

  async function ensure(descriptors, resolve, { sessionKey = '' } = {}) {
    if (disposed) throw new Error('CANONICAL_IMAGE_CACHE_DISPOSED');
    flushRetired();
    const handles = new Map();
    const diagnostics = [];
    const refuse = list => ({ status: 'refused', handles, diagnostics: list });

    const usable = (descriptors ?? []).filter(descriptor => descriptor?.assetId);
    // Only the assets whose size is still unknown are resolved here; a cached picture resolves nothing.
    let inputs = await resolveAssets(usable.filter(d => !sourceSizes.has(assetKey(sessionKey, d.assetId))).map(d => d.assetId), resolve, sessionKey);
    // A disposal while work was in flight cannot be undone: nothing is retained and the caller stays
    // on the SVG surface.
    if (inputs === 'disposed') return refuse([{ code: IMAGE_DIAGNOSTIC_CODES.disposed }]);

    const wanted = [];
    const protectedKeys = new Set();
    for (const descriptor of usable) {
      const key = assetKey(sessionKey, descriptor.assetId);
      const size = sourceSizes.get(key);
      if (!size) {
        diagnostics.push({ code: inputs?.has(key) ? IMAGE_DIAGNOSTIC_CODES.sizeUnknown : IMAGE_DIAGNOSTIC_CODES.assetMissing, objectId: descriptor.id });
        continue;
      }
      if ((descriptor.orientation ?? 1) !== 1) {
        const supported = await storedRasterDecodeSupported(decode);
        if (disposed) return refuse([...diagnostics, { code: IMAGE_DIAGNOSTIC_CODES.disposed }]);
        if (!supported) {
          diagnostics.push({ code: IMAGE_DIAGNOSTIC_CODES.orientationUnsupported, objectId: descriptor.id });
          continue;
        }
      }
      // The crop is part of the decode identity: two pictures may share one asset with different
      // a:srcRect crops, and those must not alias each other.
      const region = imageDecodeRegion({ source: size, crop: descriptor.crop, frame: descriptor.frame });
      const group = groupKey(sessionKey, descriptor.assetId, region.rect);
      const reusable = reusableFor(group, region.target);
      if (reusable) {
        handles.set(descriptor.id ?? descriptor.assetId, reusable.entry.bitmap);
        protectedKeys.add(reusable.key);
        continue;
      }
      wanted.push({ descriptor, group, region, key: decodeKey(group, region.target) });
    }

    // The slide has to fit after downsampling. Decode sizes are known before decoding, and pictures
    // that share one decode (same asset, region and target) count once — counting per picture would
    // refuse a slide that fits.
    let newBytes = 0;
    const counted = new Set();
    for (const item of wanted) {
      if (counted.has(item.key)) continue;
      counted.add(item.key);
      newBytes += decodedImageBytes(item.region.target.width, item.region.target.height);
    }
    if (newBytes > limitBytes) {
      for (const item of wanted) diagnostics.push({ code: IMAGE_DIAGNOSTIC_CODES.memoryCap, objectId: item.descriptor.id });
      return refuse(diagnostics);
    }

    // The pictures that must decode need their bytes; the ones served from cache never asked.
    const needBytes = wanted.filter(item => !inputs?.has(assetKey(sessionKey, item.descriptor.assetId))).map(item => item.descriptor.assetId);
    if (needBytes.length) {
      const resolved = await resolveAssets(needBytes, resolve, sessionKey);
      if (resolved === 'disposed') return refuse([...diagnostics, { code: IMAGE_DIAGNOSTIC_CODES.disposed }]);
      inputs = new Map([...(inputs ?? []), ...(resolved ?? [])]);
    }

    // One job per decode key, not per picture: pictures that share a decode must not decode it again
    // when the pool hands the key to a second worker (the in-flight map only covers concurrent runs,
    // and it clears as soon as the first result settles). Each job remembers every picture it serves.
    const jobs = new Map();
    for (const item of wanted) {
      const id = item.descriptor.id ?? item.descriptor.assetId;
      const job = jobs.get(item.key);
      if (job) { job.ids.push(id); continue; }
      jobs.set(item.key, { key: item.key, group: item.group, region: item.region, assetId: item.descriptor.assetId, ids: [id] });
    }
    const queue = [...jobs.values()];

    // Decode a slide's pictures through a small pool: one slow decode must not stall the others.
    const decoded = [];
    let at = 0;
    const worker = async () => {
      while (at < queue.length && !disposed) {
        const job = queue[at++];
        const input = inputs?.get(assetKey(sessionKey, job.assetId));
        if (!input?.bytes) {
          for (const id of job.ids) diagnostics.push({ code: IMAGE_DIAGNOSTIC_CODES.assetMissing, objectId: id });
          continue;
        }
        try { decoded.push(await decodeOne(input, job.group, job.region)); }
        catch { for (const id of job.ids) diagnostics.push({ code: IMAGE_DIAGNOSTIC_CODES.decodeFailed, objectId: id }); }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, queue.length)) }, worker));
    if (disposed) {
      // A disposal while the decode ran cannot be undone: close what was produced and keep nothing.
      for (const result of decoded) retire(result.entry.bitmap);
      flushRetired();
      return refuse([...diagnostics, { code: IMAGE_DIAGNOSTIC_CODES.disposed }]);
    }

    // Store each decode once (same-crop twins share one result) and never retire a live bitmap.
    for (const { key, entry } of decoded) {
      // A concurrent ensure can store this key first: the in-flight map clears as soon as the first
      // result settles, so an ensure that passed its reuse check before that decodes the key again and
      // arrives here second. The live entry wins, and the incoming bitmap must be retired — nothing
      // else holds it, so dropping it would leak it until the cache is disposed.
      const live = entries.get(key);
      if (live) {
        touch(key, live);
        protectedKeys.add(key);
        if (live.bitmap !== entry.bitmap) retire(entry.bitmap);
        continue;
      }
      entries.set(key, entry);
      index(key, entry.group);
      totalBytes += entry.bytes;
      protectedKeys.add(key);
      // A larger decode of the same region supersedes the smaller ones: retire them now instead of
      // leaving them to hold cap budget until LRU eviction. The group was indexed a line above, and
      // every key in it has an entry, so neither lookup needs a fallback.
      for (const candidate of groups.get(entry.group)) {
        if (candidate === key || protectedKeys.has(candidate)) continue;
        const smaller = entries.get(candidate);
        if (smaller.width > entry.width || smaller.height > entry.height) continue;
        retire(remove(candidate).bitmap);
      }
    }
    if (!evictWhileOverLimit(protectedKeys)) {
      // Everything left is this slide's: it cannot be admitted.
      for (const { key } of decoded) retire(remove(key)?.bitmap);
      for (const item of wanted) diagnostics.push({ code: IMAGE_DIAGNOSTIC_CODES.memoryCap, objectId: item.descriptor.id });
      return refuse(diagnostics);
    }
    // One handle per picture, even when two pictures shared a decode.
    for (const item of wanted) {
      const entry = entries.get(item.key);
      if (entry) handles.set(item.descriptor.id ?? item.descriptor.assetId, entry.bitmap);
    }
    return { status: diagnostics.length ? 'refused' : 'ready', handles, diagnostics };
  }

  return {
    ensure,
    getStats() { return { entries: entries.size, bytes: totalBytes, limitBytes, disposed }; },
    dispose() {
      disposed = true;
      for (const { bitmap } of entries.values()) bitmap?.close?.();
      entries.clear();
      groups.clear();
      sourceSizes.clear();
      totalBytes = 0;
      inFlight.clear();
      flushRetired();
    },
  };
}
