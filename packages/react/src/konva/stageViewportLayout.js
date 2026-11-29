export const ZOOM_MIN = 25;
export const ZOOM_MAX = 400;

export function clampZoom(value) {
  if (!Number.isFinite(Number(value))) return ZOOM_MIN;
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Number(value)));
}

/** Shared geometry for the slide paper, scroll spacer, and viewport-sized Konva stage. */
export function stageViewportLayout(zoom, scene, measured = {}) {
  const normalizedZoom = clampZoom(zoom);
  const slideWidth = 960 * normalizedZoom / 100;
  const slideHeight = (scene.height * slideWidth) / scene.width;
  const viewportWidth = Math.max(1, Number(measured.width) || slideWidth);
  const viewportHeight = Math.max(1, Number(measured.height) || slideHeight);
  const stageWidth = Math.max(1, Math.round(Math.min(viewportWidth, slideWidth)));
  const stageHeight = Math.max(1, Math.round(Math.min(viewportHeight, slideHeight)));
  return {
    zoom: normalizedZoom,
    scale: slideWidth / scene.width,
    slideWidth,
    slideHeight,
    viewportWidth,
    viewportHeight,
    stageWidth,
    stageHeight,
    spacerWidth: Math.max(viewportWidth, slideWidth),
    spacerHeight: Math.max(viewportHeight, slideHeight),
    paperLeft: Math.max(0, (viewportWidth - slideWidth) / 2),
    paperTop: Math.max(0, (viewportHeight - slideHeight) / 2),
  };
}
