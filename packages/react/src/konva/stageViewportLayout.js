export const ZOOM_MIN = 25;
export const ZOOM_MAX = 400;

export function clampZoom(value) {
  if (!Number.isFinite(Number(value))) return ZOOM_MIN;
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Number(value)));
}

/** Shared geometry for the slide paper, scroll spacer, and viewport-sized Konva stage. */
export function stageViewportLayout(zoom, scene, measured = {}, { gutter = 0 } = {}) {
  const normalizedZoom = clampZoom(zoom);
  const slideWidth = 960 * normalizedZoom / 100;
  const slideHeight = (scene.height * slideWidth) / scene.width;
  const gutterSize = Number.isFinite(Number(gutter)) ? Math.max(0, Number(gutter)) : 0;
  const sizeOrFallback = (value, fallback) => {
    if (value === null || value === undefined || Number.isNaN(Number(value))) return fallback;
    return Math.max(1, Number(value));
  };
  const viewportWidth = sizeOrFallback(measured?.width, slideWidth);
  const viewportHeight = sizeOrFallback(measured?.height, slideHeight);
  const contentViewportWidth = Math.max(1, viewportWidth - gutterSize);
  const contentViewportHeight = Math.max(1, viewportHeight - gutterSize);
  const stageWidth = Math.max(1, Math.round(Math.min(contentViewportWidth, slideWidth)));
  const stageHeight = Math.max(1, Math.round(Math.min(contentViewportHeight, slideHeight)));
  const paperLeft = Math.max(0, (contentViewportWidth - slideWidth) / 2);
  const paperTop = Math.max(0, (contentViewportHeight - slideHeight) / 2);
  return {
    zoom: normalizedZoom,
    scale: slideWidth / scene.width,
    slideWidth,
    slideHeight,
    viewportWidth,
    viewportHeight,
    contentViewportWidth,
    contentViewportHeight,
    stageWidth,
    stageHeight,
    spacerWidth: Math.max(viewportWidth, slideWidth + gutterSize),
    spacerHeight: Math.max(viewportHeight, slideHeight + gutterSize),
    paperLeft,
    paperTop,
    contentOffsetX: paperLeft - Math.max(0, (contentViewportWidth - stageWidth) / 2),
    contentOffsetY: paperTop - Math.max(0, (contentViewportHeight - stageHeight) / 2),
  };
}
