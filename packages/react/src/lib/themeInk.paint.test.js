import { afterEach, expect, it, vi } from 'vitest';
import { themeInk } from './themeInk.js';

afterEach(() => vi.unstubAllGlobals());

it('gives the ink as a hex colour, in a browser without OffscreenCanvas too', () => {
  vi.stubGlobal('OffscreenCanvas', undefined);
  const el = document.body.appendChild(document.createElement('div'));
  const ink = (value) => { el.style.setProperty('--ink', value); return themeInk(el); };
  expect([ink('oklch(1 0 0)'), ink('rgb(255 0 0)'), ink('no colour'), ink('')]).toEqual(['#ffffff', '#ff0000', '#15171c', '#15171c']);
  el.remove();
});
