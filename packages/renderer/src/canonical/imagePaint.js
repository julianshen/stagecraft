/**
 * Paint a proved picture (the IMG-1 descriptor) from an already-decoded bitmap.
 *
 * The source rectangle is the descriptor's crop applied to the bitmap's own pixels — the same crop
 * the decode used, so a downsampled bitmap still shows the same region — and the destination is the
 * frame. Flips mirror about the frame, alpha is the picture's own (effects are proved `none`), and
 * rotation is the caller's business, exactly as it is for every other scene node.
 *
 * Returns false when there is nothing to paint, so a caller that has not decoded yet leaves the
 * canvas untouched instead of drawing a substitute.
 */
export function paintCanonicalImage(ctx, node, bitmap) {
  if (!node || !bitmap || !(bitmap.width > 0) || !(bitmap.height > 0)) return false;
  const { frame, crop, flipH = false, flipV = false, alpha = 1 } = node;
  if (!frame || !(frame.width > 0) || !(frame.height > 0)) return false;
  const width = bitmap.width;
  const height = bitmap.height;
  const region = crop ?? { left: 0, top: 0, right: 0, bottom: 0 };
  const sx = Math.min(width - 1, Math.max(0, region.left * width));
  const sy = Math.min(height - 1, Math.max(0, region.top * height));
  const sw = Math.max(1, Math.min(width - sx, width * (1 - region.left - region.right)));
  const sh = Math.max(1, Math.min(height - sy, height * (1 - region.top - region.bottom)));
  ctx.save();
  try {
    if (alpha < 1) ctx.globalAlpha *= alpha;
    ctx.translate(flipH ? frame.width : 0, flipV ? frame.height : 0);
    if (flipH || flipV) ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, frame.width, frame.height);
  } finally {
    ctx.restore();
  }
  return true;
}
