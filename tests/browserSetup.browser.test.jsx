import { afterEach, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import { startFile } from './helpers/browserSetup.js';

const placed = [];
function place(tag, css) {
  const node = document.createElement(tag);
  node.style.cssText = `position: fixed; left: 0; top: 0; ${css}`;
  document.body.append(node);
  placed.push(node);
  return node;
}
afterEach(() => placed.splice(0).forEach(node => node.remove()));

// A Vitest worker runs many files on one page, so wherever one file leaves the mouse, an element the next file
// draws there matches :hover (FLAKE-C6A115: a toolbar trigger rendered under a resting pointer).
it('starts each file with the pointer resting on nothing', async () => {
  const left = place('button', 'width: 200px; height: 40px;');
  await userEvent.hover(left);
  await expect.poll(() => left.matches(':hover')).toBe(true);

  await startFile();

  await expect.poll(() => left.matches(':hover')).toBe(false);
  const next = place('div', 'width: 100vw; height: 100vh;');
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
  expect(document.querySelectorAll(':hover')).toHaveLength(0);
  expect(next.matches(':hover')).toBe(false);
});

// The files on one page share its storage too: phone-routes left the Custom AI provider chosen, and the style sweep,
// when it ran next, found the settings page with one control fewer.
it('starts each file with nothing stored by the file before', async () => {
  localStorage.setItem('stagecraft.ai', JSON.stringify({ provider: 'custom' }));

  await startFile();

  expect(localStorage).toHaveLength(0);
});
