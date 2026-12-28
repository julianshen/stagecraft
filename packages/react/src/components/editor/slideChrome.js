// What the editor draws over the slide being edited, on the HTML surface and on the canvas stage.

/** The selection: outlines, handles, the marquee and the field typing on the slide. */
export const SELECTION = 'oklch(0.62 0.2 265)';
/** What the marquee has swept. */
export const SWEPT = 'oklch(0.62 0.2 265 / 0.12)';
/** Selected text, tinted over its words and their highlight. */
export const SWEPT_TEXT = 'oklch(0.62 0.2 265 / 0.3)';
/** An alignment guide. */
export const GUIDE = 'oklch(0.62 0.2 25)';

/** The resize handles: where each is on the frame (fractions of its width and height) and its cursor. */
export const HANDLES = Object.freeze([
  { id: 'nw', at: [0, 0], cursor: 'nwse-resize' }, { id: 'n', at: [0.5, 0], cursor: 'ns-resize' }, { id: 'ne', at: [1, 0], cursor: 'nesw-resize' },
  { id: 'w', at: [0, 0.5], cursor: 'ew-resize' }, { id: 'e', at: [1, 0.5], cursor: 'ew-resize' },
  { id: 'sw', at: [0, 1], cursor: 'nesw-resize' }, { id: 's', at: [0.5, 1], cursor: 'ns-resize' }, { id: 'se', at: [1, 1], cursor: 'nwse-resize' },
]);
// Screen px: the line round the selection and its handles, a handle's side (`sel-handle` in theme-inline.css has both), the rotate knob's diameter, and how far its middle stands above the frame.
export const SELECTION_PX = 1.5;
export const HANDLE_PX = 8;
export const KNOB_PX = 12;
export const KNOB_STEM_PX = 22;

// Rotate a box about its centre — shared by the hit-box outline and the
// selection frame so both track the rotated content identically (one source of
// truth for the transform + origin).
export const rotStyle = (rot) => (rot ? { transform: `rotate(${rot}deg)`, transformOrigin: 'center' } : null);
