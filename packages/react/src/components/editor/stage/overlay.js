import { GUIDE, SELECTION, SWEPT } from '../slideChrome.js';

const OUTLINE = 1.5; // screen px
const STROKE = 2; // screen px

/** Puts `ctx` in a node's own frame, turned about its centre, and gives its box there. */
export function enterBox(ctx, { x, y, w, h, rot }) {
  ctx.translate(x + w / 2, y + h / 2);
  if (rot) ctx.rotate((rot * Math.PI) / 180);
  return [-w / 2, -h / 2, w, h];
}

/**
 * Draws what the editor shows over the slide, in slide px, its lines as thin on the screen at any zoom (`scale` screen
 * px per slide px): an outline round each of the `selected` boxes, the alignment `guides` across the slide, the
 * `marquee`, and the `penStroke` so far.
 */
export function paintOverlay(ctx, { selected, guides, marquee, penStroke }, { w, h }, scale) {
  const px = 1 / scale;
  ctx.strokeStyle = SELECTION;
  ctx.lineWidth = OUTLINE * px;
  for (const node of selected) {
    ctx.save();
    const [x, y, bw, bh] = enterBox(ctx, node);
    const out = (OUTLINE * px) / 2; // outside the box, as a CSS outline is
    ctx.strokeRect(x - out, y - out, bw + 2 * out, bh + 2 * out);
    ctx.restore();
  }
  ctx.fillStyle = GUIDE;
  for (const { axis, pos } of guides) {
    if (axis === 'v') ctx.fillRect(pos, 0, px, h);
    else ctx.fillRect(0, pos, w, px);
  }
  if (penStroke) {
    ctx.lineWidth = STROKE * px;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    for (const { x, y } of penStroke) ctx.lineTo(x, y);
    ctx.stroke();
  }
  if (marquee) {
    ctx.fillStyle = SWEPT;
    ctx.fillRect(marquee.x, marquee.y, marquee.w, marquee.h);
    ctx.lineWidth = px;
    ctx.strokeRect(marquee.x + px / 2, marquee.y + px / 2, Math.max(0, marquee.w - px), Math.max(0, marquee.h - px));
  }
}
