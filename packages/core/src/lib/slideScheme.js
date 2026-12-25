// The background class a slide renders with on the canvas — '' is the white
// `.slide` default; 'ink' / 'accent' (and the cover's other `.slide.*` variants)
// are the dark ones (styles/slides.css). The single source for SlideRenderer's className
// and the PPTX export's per-slide colour scheme, so the two can't drift.
export function slideBgClass(slide) {
  switch (slide?.layout) {
    case 'cover': return slide.bg || '';
    case 'divider': return slide.bg || 'ink';
    case 'thanks': return 'ink';
    default: return '';
  }
}

// The light ink of each dark background (hex, no '#'): the export's text colour on that background, and the
// colour a new text box takes there.
export const LIGHT_INK = Object.freeze({ ink: 'F8F8F6', dark: 'F0F2F5', accent: 'FFFFFF' });

// The slide accent, oklch(0.62 0.17 265) in styles/slides.css (eyebrows, the `.slide.accent` background), as hex.
export const SLIDE_ACCENT = '537FEB';

// Each background class's background and ink (hex, no '#'), as `.slide*` in styles/slides.css draws them: the
// canvas layout compilers and the PPTX export read this one table. (The export tints an accent slide with the deck
// theme's accent instead of SLIDE_ACCENT.)
export const SCHEME_COLORS = Object.freeze({
  '': Object.freeze({ bg: 'FFFFFF', ink: '0A0A0B' }),
  ink: Object.freeze({ bg: '15171C', ink: LIGHT_INK.ink }),
  dark: Object.freeze({ bg: '0C0E12', ink: LIGHT_INK.dark }),
  cream: Object.freeze({ bg: 'F5F1EA', ink: '1A1A1A' }),
  accent: Object.freeze({ bg: SLIDE_ACCENT, ink: LIGHT_INK.accent }),
});

/** The background and ink a slide renders with: its class's, or the white default for a class not in the table. */
export function schemeColors(slide) {
  const cls = slideBgClass(slide);
  return Object.hasOwn(SCHEME_COLORS, cls) ? SCHEME_COLORS[cls] : SCHEME_COLORS[''];
}

// The text colour a new text box takes on this slide: the light ink of a dark background, or undefined, which
// keeps the default dark ink.
export function textInkOn(slide) {
  const ink = LIGHT_INK[slideBgClass(slide)];
  return ink && `#${ink}`;
}
