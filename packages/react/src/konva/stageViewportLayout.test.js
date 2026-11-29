import { describe, expect, it } from 'vitest';
import { clampZoom, stageViewportLayout, ZOOM_MAX, ZOOM_MIN } from './stageViewportLayout.js';

describe('stageViewportLayout', () => {
  it('uses the same dimensions for the slide, paper, stage and scroll spacer', () => {
    expect(stageViewportLayout(25, { width: 1920, height: 1080 }, { width: 640, height: 420 })).toMatchObject({
      zoom: 25,
      scale: 0.125,
      slideWidth: 240,
      slideHeight: 135,
      stageWidth: 240,
      stageHeight: 135,
      spacerWidth: 640,
      spacerHeight: 420,
      paperLeft: 200,
      paperTop: 142.5,
    });
  });

  it('keeps a scrolled 400% stage viewport-sized while the slide and spacer grow', () => {
    expect(stageViewportLayout(400, { width: 1920, height: 1080 }, { width: 480, height: 320 })).toMatchObject({
      scale: 2,
      slideWidth: 3840,
      slideHeight: 2160,
      stageWidth: 480,
      stageHeight: 320,
      spacerWidth: 3840,
      spacerHeight: 2160,
      paperLeft: 0,
      paperTop: 0,
    });
  });

  it('clamps an explicitly measured zero-sized viewport to one pixel', () => {
    expect(stageViewportLayout(100, { width: 16, height: 9 }, { width: 0, height: 0 })).toMatchObject({
      viewportWidth: 1,
      viewportHeight: 1,
      stageWidth: 1,
      stageHeight: 1,
      spacerWidth: 1,
      spacerHeight: 1,
    });
  });

  it('uses slide dimensions for absent or null measurements, while preserving valid zero dimensions', () => {
    const scene = { width: 16, height: 9 };
    expect(stageViewportLayout(100, scene, null)).toMatchObject({ viewportWidth: 960, viewportHeight: 540 });
    expect(stageViewportLayout(100, scene, { width: null, height: undefined })).toMatchObject({ viewportWidth: 960, viewportHeight: 540 });
    expect(stageViewportLayout(100, scene, { width: Number.NaN, height: 0 })).toMatchObject({ viewportWidth: 960, viewportHeight: 1 });
  });

  it('clamps zoom consistently at the public limits', () => {
    expect(clampZoom(0)).toBe(ZOOM_MIN);
    expect(clampZoom(ZOOM_MIN)).toBe(ZOOM_MIN);
    expect(clampZoom(ZOOM_MAX)).toBe(ZOOM_MAX);
    expect(clampZoom(800)).toBe(ZOOM_MAX);
  });
});
