import { ACCENTS } from '@stagecraft/core/data/deck.js';

export function accentTokens(accent, theme) {
  const { chroma, hue } = ACCENTS[accent] || ACCENTS.indigo;
  return {
    '--accent': `oklch(0.62 ${chroma} ${hue})`,
    '--accent-2': `oklch(0.55 ${chroma} ${hue})`,
    // Filled controls only (white label on an accent fill): L 0.55 is the lightest value that keeps
    // white >= 4.5:1 on every palette (measured, worst case emerald 4.56). Rings, underlines, icons and
    // selected outlines keep --accent at 0.62.
    '--accent-strong': `oklch(0.55 ${chroma} ${hue})`,
    '--accent-wash': `oklch(0.62 ${chroma} ${hue} / ${theme === 'dark' ? 0.18 : 0.08})`,
  };
}
