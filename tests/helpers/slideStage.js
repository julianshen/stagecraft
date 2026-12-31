// The canvas stage a slide is edited on: what is on it, and presses where a mouse would make them.
import { expect } from 'vitest';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { userEvent as browserEvent } from 'vitest/browser';
import Konva from 'konva/lib/Core.js';
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import { slideScale } from '@stagecraft/react/hooks/useSlideFrame.js';

const stage = () => Konva.stages.find((s) => s.container().isConnected);

// Resolves once the stage is there: it is fetched when it is first used.
export const stageReady = () => waitFor(() => expect(document.querySelectorAll('.slide-frame .slide-stage canvas')).toHaveLength(3), { timeout: 10_000 });

// How many handles the selection has.
export const handleCount = () => stage()?.find((node) => node.getAttr('grab')).length ?? 0;

// The id of the element at a viewport point { x, y }.
export function elementAt({ x, y }) {
  const { left, top } = stage().container().getBoundingClientRect();
  return stage().getIntersection({ x: x - left, y: y - top })?.getAttr('element')?.id ?? null;
}

// Where a point of the slide, in slide px, is in the viewport.
export function slidePoint(x, y, size = slideDims()) {
  const frame = document.querySelector('.slide-frame').getBoundingClientRect(), scale = slideScale(frame, size);
  return { x: frame.left + x * scale, y: frame.top + y * scale };
}

// The same, once a press there would find the element `id`: an editor fits its slide after the first paint.
export async function pressableOn(id, x, y) {
  await stageReady();
  await waitFor(() => expect(elementAt(slidePoint(x, y))).toBe(id));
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
