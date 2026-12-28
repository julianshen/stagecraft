import { SLIDE_W } from '@stagecraft/core/lib/elements.js';

// The exported slide is LAYOUT_16x9's 10 in wide, whatever its height.
export const PX_PER_IN = SLIDE_W / 10;
/** Slide px as points, to the hundredth PowerPoint holds. */
export const PT = (px) => +((px * 72) / PX_PER_IN).toFixed(2);
/** Slide px as EMU. */
export const EMU = (px) => Math.round((px * 914400) / PX_PER_IN);
