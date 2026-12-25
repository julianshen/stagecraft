import { expect, it, vi } from 'vitest';
import { drawsOnCanvas } from './drawsOnCanvas.js';

it('takes the setting, a layout the canvas draws, and a browser with a canvas', () => {
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const [on, off] = [{ canvasRenderer: true }, { canvasRenderer: false }];
  expect(drawsOnCanvas({ layout: 'text' }, off)).toBe(false);
  expect(getContext).not.toHaveBeenCalled();
  expect(drawsOnCanvas({ layout: 'text' }, on)).toBe(false);
  getContext.mockReturnValue({});
  expect(drawsOnCanvas({ layout: 'text' }, on)).toBe(true);
  expect(drawsOnCanvas({ layout: 'no such layout' }, on)).toBe(false);
  getContext.mockRestore();
});
