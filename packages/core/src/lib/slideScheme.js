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

// The text colour a new text box takes on this slide: the light ink of a dark background (the same values the
// canvas and the export use for that background), or undefined, which keeps the default dark ink.
const LIGHT_INK = Object.freeze({ ink: '#F8F8F6', dark: '#F0F2F5', accent: '#FFFFFF' });
export function textInkOn(slide) {
  return LIGHT_INK[slideBgClass(slide)];
}
