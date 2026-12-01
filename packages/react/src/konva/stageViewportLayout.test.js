import { describe, expect, it } from 'vitest';
import { clampZoom, stageViewportLayout, ZOOM_MAX, ZOOM_MIN } from './stageViewportLayout.js';
import { RULER_GUTTER_PX } from './rulerGeometry.js';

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

  it('reserves ruler gutters while centring small slides and extending the large-slide spacer', () => {
    const scene = { width: 1920, height: 1080 };
    expect(stageViewportLayout(25, scene, { width: 640, height: 420 }, RULER_GUTTER_PX)).toMatchObject({
      stageWidth: 240,
      stageHeight: 135,
      spacerWidth: 640,
      spacerHeight: 420,
      paperLeft: 216,
      paperTop: 158.5,
      contentLeft: RULER_GUTTER_PX,
      contentTop: RULER_GUTTER_PX,
      contentViewportWidth: 608,
      contentViewportHeight: 388,
    });
    expect(stageViewportLayout(400, scene, { width: 480, height: 320 }, RULER_GUTTER_PX)).toMatchObject({
      stageWidth: 448,
      stageHeight: 288,
      contentViewportWidth: 448,
      contentViewportHeight: 288,
      spacerWidth: 3872,
      spacerHeight: 2192,
      paperLeft: RULER_GUTTER_PX,
      paperTop: RULER_GUTTER_PX,
      contentLeft: RULER_GUTTER_PX,
      contentTop: RULER_GUTTER_PX,
    });
  });

  it('sizes and centres the stage in the ruler content box so a fitting slide has no offset clip', () => {
    const scene = { width: 1920, height: 1080 };
    expect(stageViewportLayout(25, scene, { width: 700, height: 500 }, RULER_GUTTER_PX)).toMatchObject({
      contentViewportWidth: 668,
      contentViewportHeight: 468,
      stageWidth: 240,
      stageHeight: 135,
      paperLeft: 246,
      paperTop: 198.5,
    });
    expect(stageViewportLayout(50, scene, { width: 700, height: 500 }, RULER_GUTTER_PX)).toMatchObject({
      contentViewportWidth: 668,
      contentViewportHeight: 468,
      stageWidth: 480,
      stageHeight: 270,
      paperLeft: 126,
      paperTop: 131,
    });
  });

  it('clamps an explicitly measured zero-sized viewport to one pixel', () => {
    expect(stageViewportLayout(100, { width: 16, height: 9 }, { width: 0, height: 0 })).toMatchObject({
      spacerWidth: 960,
      spacerHeight: 540,
      stageWidth: 1,
      stageHeight: 1,
    });
  });

  it('uses slide dimensions for absent or null measurements, while preserving valid zero dimensions', () => {
    const scene = { width: 16, height: 9 };
    expect(stageViewportLayout(100, scene, null)).toMatchObject({ spacerWidth: 960, spacerHeight: 540 });
    expect(stageViewportLayout(100, scene, { width: null, height: undefined })).toMatchObject({ spacerWidth: 960, spacerHeight: 540 });
    expect(stageViewportLayout(100, scene, { width: Number.NaN, height: 0 })).toMatchObject({ spacerWidth: 960, spacerHeight: 540, stageHeight: 1 });
  });

  it('normalizes a negative ruler gutter to zero', () => {
    const scene = { width: 16, height: 9 };
    expect(stageViewportLayout(100, scene, { width: 640, height: 420 }, -32))
      .toEqual(stageViewportLayout(100, scene, { width: 640, height: 420 }));
  });

  it('clamps zoom consistently at the public limits', () => {
    expect(clampZoom(0)).toBe(ZOOM_MIN);
    expect(clampZoom(ZOOM_MIN)).toBe(ZOOM_MIN);
    expect(clampZoom(ZOOM_MAX)).toBe(ZOOM_MAX);
    expect(clampZoom(800)).toBe(ZOOM_MAX);
  });
});
