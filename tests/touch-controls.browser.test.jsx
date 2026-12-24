// The rail, inspector and Design panel controls a finger has to hit (Figma: Tablet · Editor). Their sizes come from
// the density tokens, so the Touch values a touch screen sets are put on the editor root here and the boxes are
// measured in a real browser with the shipped stylesheets. A desktop density must keep what it had.
import React from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { SAMPLE_DECK } from '../packages/core/src/data/deck.js';
import { injectChromeSheets } from './helpers/chromeCss.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';

beforeAll(() => injectChromeSheets(slidesCss));
useDesktopPage();
afterEach(cleanup);

// The Figma Density collection's Touch mode, as main.css sets it under (pointer: coarse).
const TOUCH = { '--ctrl-h': '44px', '--ctrl-h-sm': '36px', '--ctrl-h-lg': '52px', '--topbar-h': '48px', '--toolbar-h': '48px', '--statusbar-h': '48px', '--left-w': '240px', '--right-w': '312px', '--pane-pad': '16px 16px' };

function open(tokens = {}) {
  const view = render(
    <div style={{ position: 'fixed', left: 0, top: 0, width: 1194, height: 834, overflow: 'hidden' }}>
      <StagecraftEditor defaultDeck={SAMPLE_DECK} style={{ height: '100%', ...tokens }} />
    </div>,
  );
  return view.container;
}
const box = (node) => node.getBoundingClientRect();
const toggles = (container) => [...container.querySelectorAll('.sec-row button[aria-expanded]')];
const newSection = () => screen.getByRole('button', { name: 'New section' });
const tabs = () => screen.getAllByRole('tab').filter((tab) => tab.closest('.inspector-tabs'));
const swatches = (container) => [...container.querySelectorAll('.swatch-grid .swatch')];

describe('a section header', () => {
  it.each([['a desktop', {}], ['Touch', TOUCH]])('is pressable over its whole height on %s', (_, tokens) => {
    const container = open(tokens);
    expect(toggles(container).length).toBeGreaterThan(1);
    for (const toggle of toggles(container)) {
      const row = toggle.closest('.sec-row');
      expect(box(toggle).height).toBeGreaterThanOrEqual(row.clientHeight - 1);
    }
  });

  it('is a full control tall on Touch', () => {
    const container = open(TOUCH);
    expect(toggles(container).length).toBeGreaterThan(1);
    for (const toggle of toggles(container)) expect(box(toggle).height).toBeGreaterThanOrEqual(44);
  });
});

describe('New section', () => {
  it('is a control tall on Touch', () => {
    open(TOUCH);
    expect(box(newSection()).height).toBeGreaterThanOrEqual(44);
  });

  // On a desktop its text and padding are already taller than a control (26 px), so the minimum changes nothing.
  it('is as tall as its text and padding on a desktop', () => {
    open();
    const height = box(newSection()).height;
    expect(height).toBeGreaterThan(26);
    expect(height).toBeLessThan(36);
  });
});

describe('the inspector tabs', () => {
  it('are a large control tall: 32 px on a desktop, 52 on Touch', () => {
    open();
    for (const tab of tabs()) expect(box(tab).height).toBe(32);
    cleanup();
    open(TOUCH);
    expect(tabs().length).toBe(5);
    for (const tab of tabs()) expect(box(tab).height).toBe(52);
  });
});

describe('the theme swatches', () => {
  // No density token sizes them: Figma has them at 28 px in the desktop and the tablet frame.
  it('are 28 px, 10 px apart, with a press area that reaches halfway to the next one', () => {
    const container = open();
    const all = swatches(container);
    expect(all.length).toBeGreaterThan(3);
    for (const swatch of all) expect([box(swatch).width, box(swatch).height]).toEqual([28, 28]);
    expect(box(all[1]).left - box(all[0]).right).toBe(10);
    // A press in the gap, 4 px outside a swatch, still lands on that swatch.
    const first = box(all[0]);
    expect(document.elementFromPoint(first.right + 4, first.top + 14)).toBe(all[0]);
    expect(document.elementFromPoint(first.left + 14, first.bottom + 4)).toBe(all[0]);
  });
});

describe('a section row', () => {
  it.each([['a desktop', {}, 26], ['Touch', TOUCH, 44]])('is one control tall on %s, and stays so while it is renamed', async (_, tokens, height) => {
    const container = open(tokens);
    const row = container.querySelector('.sec-row');
    expect(row.clientHeight).toBe(height);
    await userEvent.click(within(row).getByRole('button', { name: /^Rename:/ }));
    const field = row.querySelector('input');
    expect(field).toBeTruthy();
    expect(row.clientHeight).toBe(height);
    // 2 px above and below the field.
    expect(box(field).height).toBe(height - 4);
  });
});

describe('the status bar zoom buttons', () => {
  // Each density's bar is its control height and a little room: 24, 28, 32 and, on Touch, 48 px.
  const DENSITIES = [
    ['Compact', { '--ctrl-h': '22px', '--statusbar-h': '24px' }, 22],
    ['Default', {}, 26],
    ['Cozy', { '--ctrl-h': '30px', '--statusbar-h': '32px' }, 30],
    ['Touch', TOUCH, 44],
  ];
  it.each(DENSITIES)('are one control square and inside the bar on %s', (_, tokens, size) => {
    const container = open(tokens);
    const bar = box(container.querySelector('.statusbar'));
    const buttons = ['Zoom out', 'Zoom in', 'Fit slide'].map((name) => screen.getByRole('button', { name }));
    for (const button of buttons) {
      const b = box(button);
      expect([b.width, b.height]).toEqual([size, size]);
      expect(b.top).toBeGreaterThanOrEqual(bar.top);
      expect(b.bottom).toBeLessThanOrEqual(bar.bottom);
      expect(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2).closest('button')).toBe(button);
    }
  });
});
