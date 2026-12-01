/** EMU per scene pixel: 96 dpi over the 12700 EMU per point Office writes. */
export const EMU_PER_PX = 9525;

/**
 * A frame is valid when every extent is a safe integer, it has positive width and height, the
 * rectangle's far edge cannot overflow, and any rotation is finite. One rule for every layout so the
 * scene builder and the picture descriptor cannot disagree.
 */
export const validCanonicalGeometry = geometry => !!geometry
  && ['x', 'y', 'width', 'height'].every(key => Number.isSafeInteger(geometry[key]))
  && geometry.width > 0 && geometry.height > 0
  && Number.isSafeInteger(geometry.x + geometry.width)
  && Number.isSafeInteger(geometry.y + geometry.height)
  && (geometry.rotation === undefined || Number.isFinite(geometry.rotation));
