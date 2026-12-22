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

// The text colour a new text box takes on this slide: the light ink of a dark background, or undefined, which
// keeps the default dark ink.
export function textInkOn(slide) {
  const ink = LIGHT_INK[slideBgClass(slide)];
  return ink && `#${ink}`;
}
