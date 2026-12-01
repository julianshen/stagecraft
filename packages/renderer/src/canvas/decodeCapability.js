// Whether this engine's decode can be trusted to hand back the *stored* raster of an EXIF-tagged
// picture. The canonical cache needs that guarantee: a proof records the stored orientation and the
// paint path draws it unrotated, so an engine that turns the picture inside the decode would draw it
// twice. The probe is core's bytes (a 2x1 JPEG tagged orientation 6) asked the opposite way: a decode
// that honours `imageOrientation: 'none'` returns 2x1, one that applies EXIF returns 1x2.
//
// Asked once per page per decode function: the answer cannot change within a page, and the cache is
// re-created per renderer. Keying on the function keeps test-injected decodes independent without a
// reset hook.

import { orientationProbeBytes } from '@stagecraft/core/lib/imageOrientation.js';

const answers = new WeakMap();

/** Resolves true when `decode` returns the stored raster of an EXIF-tagged picture. */
export function storedRasterDecodeSupported(decode) {
  if (!answers.has(decode)) {
    answers.set(decode, Promise.resolve()
      .then(() => decode(orientationProbeBytes(), 'image/jpeg', {}))
      .then(decoded => {
        const stored = decoded.width === 2 && decoded.height === 1;
        decoded.bitmap?.close?.();
        return stored;
      })
      .catch(() => false));
  }
  return answers.get(decode);
}
