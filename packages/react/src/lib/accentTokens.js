import { ACCENTS } from '@stagecraft/core/data/deck.js';

export function accentTokens(accent, theme) {
  const { chroma, hue } = ACCENTS[accent] || ACCENTS.indigo;
  return {
    '--accent': `oklch(0.62 ${chroma} ${hue})`,
    '--accent-2': `oklch(0.55 ${chroma} ${hue})`,
    // Filled controls use `--accent-2` (L 0.55, the same value as the pressed state): it is the lightest
    // value that keeps white >= 4.5:1 on every palette (measured, worst case emerald 4.56). One name, not a
    // twin — `--sc-primary-strong` aliases it.
    '--accent-wash': `oklch(0.62 ${chroma} ${hue} / ${theme === 'dark' ? 0.18 : 0.08})`,
  };
}
