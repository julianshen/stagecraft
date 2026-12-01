// The picture descriptor paint and the cache both take, as `imageNodeDescriptor` builds it. Shared by
// the cache's unit tests and the canvas probes so the two cannot drift.

export const imageDescriptor = (overrides = {}) => ({
  kind: 'image',
  id: 'pic-1',
  assetId: 'asset:1',
  frame: { x: 0, y: 0, width: 320, height: 180, rotation: 0 },
  crop: { left: 0, top: 0, right: 0, bottom: 0 },
  flipH: false,
  flipV: false,
  alpha: 1,
  orientation: 1,
  ...overrides,
});
