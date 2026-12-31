import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import SlideSurface from './SlideSurface.jsx';

// How the stage works is tests/canvas-editor.browser.test.jsx's; here, what stands in for it.
const asked = vi.hoisted(() => vi.fn());
const net = vi.hoisted(() => ({ up: false }));
vi.mock('./stage/StageSlide.jsx', () => {
  asked();
  if (!net.up) throw new Error('offline');
  return { default: () => <div data-testid="stage" /> };
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function stubCanvas() {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((kind) => (kind === '2d' ? {
    measureText: () => ({ width: 1 }), setTransform() {}, save() { throw new Error('painted'); },
  } : null));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
}

const slide = { id: 's', layout: 'blank', elements: [{ id: 't', type: 'text', x: 0, y: 0, w: 500, h: 100, content: 'Words', color: '#000000' }] };
const show = () => render(<SlideSurface slide={slide} deckCtx={{ deck: { size: { h: 1440 } }, num: 1, total: 1 }} zoom={62} />);

it('says that a browser without a canvas cannot edit, asking for no stage', () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const { getByRole } = show();
  expect(getByRole('status')).toHaveTextContent('can’t be edited');
  expect(asked).not.toHaveBeenCalled();
});

it('shows the slide while the stage loads, says so when it cannot be loaded, and tries again', async () => {
  stubCanvas();
  const { getByRole, queryByRole, findByRole, findByTestId, container, unmount } = show();
  expect(getByRole('img', { name: 'Words' }).closest('.slide-frame').style.aspectRatio).toBe('1920/1440');
  expect(queryByRole('status')).toBeNull();
  expect(await findByRole('status')).toHaveTextContent('can’t be edited');
  expect(container.querySelector('.slide-frame canvas')).not.toBeNull();
  const again = () => fireEvent.click(getByRole('button', { name: 'Try again' }));
  // Still offline: it is asked for once more, and says so once more.
  asked.mockClear();
  again();
  expect(queryByRole('status')).toBeNull();
  await findByRole('status');
  expect(asked).toHaveBeenCalledTimes(1);
  // An editor opened once the network is back has the stage, without being asked to try.
  net.up = true;
  unmount();
  const next = show();
  expect(await next.findByTestId('stage')).toBeInTheDocument();
});
