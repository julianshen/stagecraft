import { expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import SlideSurface from './SlideSurface.jsx';
import { generalSettings } from '../../lib/generalSettings.js';
import { stubLocalStorage } from '../../../../../tests/helpers/localStorage.js';

// How the stage works is tests/canvas-editor.browser.test.jsx's; here, that a slide can be edited without it.
stubLocalStorage();
const asked = vi.hoisted(() => vi.fn());
vi.mock('./stage/StageSlide.jsx', () => { asked(); throw new Error('offline'); });
vi.mock('../../lib/drawsOnCanvas.js', () => ({ canDrawOnCanvas: () => true }));

const show = () => render(<SlideSurface slide={{ id: 's', layout: 'blank', elements: [] }} deckCtx={{}} zoom={62} renderSlide={() => <p>the slide</p>} />);

it('does not fetch the stage with the setting off', () => {
  expect(show().getByText('the slide')).toBeInTheDocument();
  expect(asked).not.toHaveBeenCalled();
});

it('edits the slide as HTML while the stage loads, and when it cannot be loaded', async () => {
  generalSettings.write({ ...generalSettings.defaults, canvasEditor: true });
  const { getByText } = show();
  expect(getByText('the slide')).toBeInTheDocument();
  await waitFor(() => expect(asked).toHaveBeenCalled());
  await new Promise((resolve) => { setTimeout(resolve, 20); });
  expect(getByText('the slide')).toBeInTheDocument();
});
