import { afterEach, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import SlideSurface from './SlideSurface.jsx';

// How the stage works is tests/canvas-editor.browser.test.jsx's; here, what stands in for it.
const asked = vi.hoisted(() => vi.fn());
vi.mock('./stage/StageSlide.jsx', () => { asked(); throw new Error('offline'); });
afterEach(() => vi.restoreAllMocks());

const slide = { id: 's', layout: 'blank', elements: [{ id: 't', type: 'text', x: 0, y: 0, w: 500, h: 100, content: 'Words', color: '#000000' }] };
const show = () => render(<SlideSurface slide={slide} deckCtx={{ deck: { size: { h: 1440 } }, num: 1, total: 1 }} zoom={62} />);

it('says that a browser without a canvas cannot edit, asking for no stage', () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const { getByRole } = show();
  expect(getByRole('status')).toHaveTextContent('can’t be edited');
  expect(asked).not.toHaveBeenCalled();
});

it('shows the slide while the stage loads, and says so when it cannot be loaded', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((kind) => (kind === '2d' ? {
    measureText: () => ({ width: 1 }), setTransform() {}, save() { throw new Error('painted'); },
  } : null));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const { getByRole, queryByRole, container } = show();
  expect(getByRole('img', { name: 'Words' }).closest('.slide-frame').style.aspectRatio).toBe('1920/1440');
  expect(queryByRole('status')).toBeNull();
  await waitFor(() => expect(getByRole('status')).toHaveTextContent('Reload the page'));
  expect(asked).toHaveBeenCalled();
  expect(container.querySelector('.slide-frame canvas')).not.toBeNull();
  vi.unstubAllGlobals();
});
