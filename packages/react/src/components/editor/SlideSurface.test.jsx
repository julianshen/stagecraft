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

const show = () => render(<SlideSurface stage slide={{ id: 's', layout: 'blank', elements: [] }} deckCtx={{}} zoom={62} renderSlide={() => <p>the slide</p>} />);

it('does not fetch the stage with the setting off', () => {
  generalSettings.write({ ...generalSettings.defaults, editOnCanvas: false });
  expect(show().getByText('the slide')).toBeInTheDocument();
  expect(asked).not.toHaveBeenCalled();
});

it('edits the slide as HTML while the stage loads, and when it cannot be loaded', async () => {
  localStorage.clear(); // on by default
  const { getByText, container } = show();
  expect(getByText('the slide')).toBeInTheDocument();
  expect(container.querySelector('.slide-frame')).toHaveAttribute('inert'); // what is begun here would be lost to the stage
  await waitFor(() => expect(asked).toHaveBeenCalled());
  await waitFor(() => expect(container.querySelector('.slide-frame')).not.toHaveAttribute('inert'));
  expect(getByText('the slide')).toBeInTheDocument();
});
