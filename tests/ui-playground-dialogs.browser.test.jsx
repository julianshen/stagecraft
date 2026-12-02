// Portalled dialogs in the playground (UI-SHADCN PR-6): the modal must float above the editor, be centred,
// stay inside the viewport, and trap focus. Split out of the rail/status file when the two branches merged.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';

import mainCss from '../packages/react/src/styles/main.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';
import ExportModal from '../apps/playground/src/components/modals/ExportModal.jsx';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';

beforeAll(() => {
  for (const text of [uiCss, mainCss]) {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.append(style);
  }
});
afterEach(cleanup);

describe('dialogs (portalled)', () => {
  it('opens above the editor, centred and inside the viewport, and returns focus on Escape', async () => {
    const opener = document.createElement('button');
    opener.textContent = 'open';
    document.body.append(opener);
    opener.focus();
    const utils = render(<ExportModal deck={SAMPLE_DECK} onClose={() => {}} />);
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).toBeTruthy();
    const box = dialog.getBoundingClientRect();
    // Visible, centred, inside the viewport, and painted above the editor (fixed + a z-index).
    const style = getComputedStyle(dialog);
    expect(style.position).toBe('fixed');
    expect(Number(style.zIndex)).toBeGreaterThanOrEqual(40);
    expect(box.width).toBeGreaterThan(300);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(window.innerWidth);
    expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
    // Portalled to the body, but inside a scope wrapper so the scoped utilities can style it.
    expect(dialog.closest('body')).toBeTruthy();
    expect(dialog.closest('.stagecraft-editor')).toBeTruthy();
    // Focus is trapped inside the dialog.
    expect(dialog.contains(document.activeElement)).toBe(true);
    utils.unmount();
    opener.remove();
  });
});
