/**
 * Paint a proved picture (the IMG-1 descriptor) from an already-decoded bitmap.
 *
 * The bitmap is expected to be the picture's *cropped* region: the cache decodes `a:srcRect` through
 * `createImageBitmap`'s source rectangle, so a cropped picture keeps its pixel density instead of
 * upscaling a shrunken slice. Paint therefore spans the whole bitmap into the frame — no second crop.
 * Flips mirror about the frame, alpha is the picture's own (effects are proved `none`), and rotation
 * is the caller's business, exactly as it is for every other scene node.
 *
 * Returns false when there is nothing to paint, so a caller that has not decoded yet leaves the
 * canvas untouched instead of drawing a substitute.
 */
export function paintCanonicalImage(ctx, node, bitmap) {
  if (!node || !bitmap || !(bitmap.width > 0) || !(bitmap.height > 0)) return false;
  const { frame, flipH = false, flipV = false, alpha = 1 } = node;
  if (!frame || !(frame.width > 0) || !(frame.height > 0)) return false;
  ctx.save();
  try {
    if (alpha < 1) ctx.globalAlpha *= alpha;
    ctx.translate(flipH ? frame.width : 0, flipV ? frame.height : 0);
    if (flipH || flipV) ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    ctx.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height, 0, 0, frame.width, frame.height);
  } finally {
    ctx.restore();
  }
  return true;
}
