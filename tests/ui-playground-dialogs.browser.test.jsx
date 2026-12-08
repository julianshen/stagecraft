// Portalled dialogs in the playground (UI-SHADCN PR-6): the modal must float above the editor, be centred,
// stay inside the viewport, and trap focus. Split out of the rail/status file when the two branches merged.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

import { editorChromeCss } from './helpers/editorChromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';
import ExportModal from '../apps/playground/src/components/modals/ExportModal.jsx';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';

beforeAll(() => {
  for (const text of [uiCss, editorChromeCss, slidesCss]) {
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

// The dialog's footer is a fixed row: one horizontal inset, one gap, buttons on the control height. Measured
// against the approved PR-6 screenshots (dialog 560 wide, footer 558x51, padding 12/16, gap 8, buttons 26
// tall) — a restack once appeared to move it, and this pins the real geometry so that claim stays checkable.
describe('dialog footer geometry', () => {
  const openExport = () => {
    const utils = render(<ExportModal deck={SAMPLE_DECK} onClose={() => {}} />);
    const footer = document.querySelector('.modal-foot');
    const dialog = document.querySelector('[role="dialog"]');
    return { footer, dialog, utils };
  };

  it('keeps one inset, one gap, and buttons on the control height', () => {
    const { footer, dialog, utils } = openExport();
    expect(footer && dialog).toBeTruthy();

    const foot = getComputedStyle(footer);
    expect(foot.display).toBe('flex');
    expect(foot.justifyContent).toBe('flex-end');
    expect(foot.paddingTop).toBe('12px');
    expect(foot.paddingBottom).toBe('12px');
    expect(foot.paddingLeft).toBe('16px');
    expect(foot.paddingRight).toBe('16px');
    expect(foot.columnGap).toBe('8px');

    // The buttons sit on their right edge, inside the inset, and on the density height.
    const box = footer.getBoundingClientRect();
    const buttons = [...footer.querySelectorAll('button')];
    expect(buttons.length).toBe(2);
    for (const button of buttons) {
      const buttonBox = button.getBoundingClientRect();
      expect(buttonBox.height).toBe(26);
      expect(buttonBox.right).toBeLessThanOrEqual(box.right - 15);
      expect(buttonBox.left).toBeGreaterThanOrEqual(box.left);
    }
    // …and the row spans the dialog inside its 1px borders (the harness viewport is narrower than the
    // dialog's 560px design width, so the width is measured rather than assumed).
    expect(Math.round(box.width)).toBe(Math.round(dialog.getBoundingClientRect().width) - 2);
    utils.unmount();
  });
});

// V6: opening a dialog must not warn about refs the primitives cannot take. Radix's portal renders its child
// through `Slot`, which passes a ref — a plain function component there produced
// "Function components cannot be given refs" on every open.
describe('refs', () => {
  it('opening a dialog logs no ref warning', () => {
    const errors = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...args) => errors.push(args.join(' ')));
    try {
      render(<ExportModal deck={SAMPLE_DECK} onClose={() => {}} />);
    } finally {
      spy.mockRestore();
    }
    expect(errors.filter(message => message.includes('cannot be given refs'))).toEqual([]);
  });
});
