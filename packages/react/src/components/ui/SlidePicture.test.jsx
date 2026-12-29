// Which renderer a read-only slide gets, where there is no canvas to draw on (jsdom).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import SlidePicture from './SlidePicture.jsx';
import { stubLocalStorage } from '../../../../../tests/helpers/localStorage.js';
import { generalSettings } from '../../lib/generalSettings.js';

const slide = { id: 't', layout: 'text', title: 'Hello', body: 'B' };
const view = <SlidePicture slide={slide} deck={{ title: 'Plan', author: 'Ada' }} sectionName="Market" num={3} total={9} />;
stubLocalStorage();
afterEach(() => vi.restoreAllMocks());

describe('<SlidePicture> without a canvas', () => {
  it('draws the slide as HTML with the setting off, asking for no canvas', () => {
    generalSettings.write({ ...generalSettings.defaults, drawOnCanvas: false });
    const asked = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const { container } = render(view);
    expect(container.querySelector('canvas')).toBeNull();
    expect(container.textContent).toContain('Hello');
    expect(container.textContent).toContain('03 / 09');
    expect(asked).not.toHaveBeenCalled();
  });

  it('draws HTML by default too, where the browser cannot draw a canvas', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const { container } = render(view);
    expect(container.querySelector('canvas')).toBeNull();
    expect(container.textContent).toContain('Hello');
  });

  it('draws the `fallback` in place of HTML, where one is given', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const { container } = render(<SlidePicture slide={slide} deck={{}} fallback={<b>Tile</b>} />);
    expect(container.innerHTML).toBe('<b>Tile</b>');
  });
});
