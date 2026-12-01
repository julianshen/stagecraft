/** EMU per scene pixel: 96 dpi over the 12700 EMU per point Office writes. */
export const EMU_PER_PX = 9525;

/**
 * A frame is valid when every extent is a safe integer, it has positive width and height, the
 * rectangle's far edge cannot overflow, and any rotation is finite. The rule is core's, re-exported
 * here under the renderer's name, so the scene builder, the picture descriptor and the proof cannot
 * disagree about a frame.
 */
export { validNativeGeometry as validCanonicalGeometry } from '@stagecraft/core/lib/nativeAppearance.js';
