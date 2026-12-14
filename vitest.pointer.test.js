// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { parkPointer } from './vitest.pointer.js';

it('moves the page mouse off the viewport and waits for the move', async () => {
  const move = vi.fn().mockResolvedValue('moved');
  await expect(parkPointer({ page: { mouse: { move } } })).resolves.toBe('moved');
  expect(move).toHaveBeenCalledExactlyOnceWith(-1, -1);
});
