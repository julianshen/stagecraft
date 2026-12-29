// The two surfaces a slide is edited on: HTML, and the canvas stage (the `editOnCanvas` setting; each
// with the pictures of the slides drawn its way too). A test written with
// these runs on both: `describe.each(SURFACES)('… %s', (_, surface) => { useSurface(surface); … })`.
import { afterEach, beforeEach, expect } from 'vitest';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { userEvent as browserEvent } from 'vitest/browser';
import Konva from 'konva/lib/Core.js';
import { generalSettings } from '@stagecraft/react/lib/generalSettings.js';

const inFrame = (selector) => document.querySelectorAll(`.slide-frame ${selector}`);
const stage = () => Konva.stages.find((s) => s.container().isConnected);
const grips = () => stage()?.find((node) => node.getAttr('grab')).length ?? 0;

export const HTML = {
  canvas: false,
  ready: async () => {},
  handles: () => inFrame('.sel-handle[data-handle]').length,
  elementAt: ({ x, y }) => document.elementFromPoint(x, y)?.dataset?.elId ?? null,
};
export const STAGE = {
  canvas: true,
  // The stage is fetched when it is first used.
  ready: () => waitFor(() => expect(inFrame('.slide-stage canvas')).toHaveLength(3), { timeout: 10_000 }),
  handles: () => grips(),
  elementAt: ({ x, y }) => {
    const { left, top } = stage().container().getBoundingClientRect();
    return stage().getIntersection({ x: x - left, y: y - top })?.getAttr('element')?.id ?? null;
  },
};

export const SURFACES = [['as HTML', HTML], ['on the canvas stage', STAGE]];

export function useSurface(surface) {
  beforeEach(() => generalSettings.write({ ...generalSettings.defaults, drawOnCanvas: surface.canvas, editOnCanvas: surface.canvas }));
  afterEach(() => localStorage.clear());
}

// Where a point of the slide, in slide px, is in the viewport.
export function slidePoint(x, y) {
  const { left, top, width } = document.querySelector('.slide-frame').getBoundingClientRect();
  return { x: left + (x * width) / 1920, y: top + (y * width) / 1920 };
}

// The same, once a press there would find the element `id`: an editor fits its slide after the first paint.
export async function pressableOn(surface, id, x, y) {
  await surface.ready();
  await waitFor(() => expect(surface.elementAt(slidePoint(x, y))).toBe(id));
  return slidePoint(x, y);
}

// Presses with a mouse what is at a viewport point { x, y }, `times` in a row.
export async function pressAt({ x, y }, times = 1) {
  const press = { keys: '[MouseLeft]', target: document.elementFromPoint(x, y), coords: { clientX: x, clientY: y } };
  await userEvent.setup().pointer(Array(times).fill(press));
}

// The browser's own keys come outside React's act(), a frame before what they change is drawn.
export async function press(keys) {
  const was = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    await browserEvent.keyboard(keys);
    await new Promise((done) => { requestAnimationFrame(() => setTimeout(done)); });
  } finally {
    globalThis.IS_REACT_ACT_ENVIRONMENT = was;
  }
}
