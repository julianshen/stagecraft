// The editor toolbar at every width (Figma: Tablet · Editor, Desktop · Editor): the row never scrolls or clips.
// Groups that do not fit move, least used first, behind More tools (⋯), whose tray holds the same controls;
// Undo and Redo, Properties on a tablet, and Present stay on the row. Checked in a real browser with the
// shipped stylesheets, by hit-testing where a press would land.
import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { injectChromeSheets } from './helpers/chromeCss.js';
import { useDesktopPage } from './helpers/desktopPage.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';

beforeAll(() => injectChromeSheets(slidesCss));
useDesktopPage();
afterEach(cleanup);

const deck = { theme: 'indigo', title: 'Deck', sections: [{ id: 'sec', name: 'Main', slides: ['one'] }], slides: [{ id: 'one', layout: 'text', title: 'One', body: 'Body' }] };

function open(width, height = 800, props = {}) {
  const view = render(
    <div style={{ position: 'fixed', left: 0, top: 0, width, height, overflow: 'hidden' }}>
      <StagecraftEditor defaultDeck={deck} onPresent={() => {}} onOpenExport={() => {}} onComment={() => {}} style={{ height: '100%' }} {...props} />
    </div>,
  );
  return view.container.querySelector('.toolbar');
}
const boxOf = (node) => node.getBoundingClientRect();
// A disabled control takes no pointer events, so a press there reaches what is under it; it is checked for being
// drawn inside its container instead.
const drawnInside = (box, outer, slack = 0.5) => box.left >= outer.left - slack && box.right <= outer.right + slack && box.top >= outer.top - slack && box.bottom <= outer.bottom + slack;
function pressable(node) {
  const box = boxOf(node);
  if (node.disabled) return drawnInside(box, boxOf(node.closest('.toolbar, [role="toolbar"]')));
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  return Boolean(hit && (hit === node || node.contains(hit)));
}
const nameOf = (button) => button.getAttribute('aria-label') || button.title || button.textContent.trim();
const namesIn = (node) => [...node.querySelectorAll('button')].map(nameOf);
const MORE = { name: 'More tools' };

// Every control the toolbar has when there is room for all of them, and the width they take.
let everything;
let natural;
beforeAll(() => {
  const toolbar = open(1600);
  everything = namesIn(toolbar);
  natural = Math.ceil(toolbar.clientWidth - toolbar.querySelector('.spacer').getBoundingClientRect().width);
  cleanup();
});

describe('with room for everything (1440)', () => {
  it('shows every control on the row and no More tools', () => {
    const toolbar = open(1440);
    expect(within(toolbar).queryByRole('button', MORE)).toBeNull();
    expect(toolbar.scrollWidth).toBeLessThanOrEqual(toolbar.clientWidth);
  });
});

describe.each([
  ['a narrow desktop window', 1024, 'wide'],
  // A window a few pixels narrower than the whole row; the row's width depends on the fonts, so it is measured.
  ['a desktop window just short of room', () => natural - 10, 'wide'],
  ['a tablet held upright', 834, 'tablet'],
  ['a tablet', 768, 'tablet'],
  ['the narrowest tablet', 660, 'tablet'],
])('on %s', (_, size, layout) => {
  const width = () => (typeof size === 'function' ? size() : size);
  it('fits the row, with every control on it pressable and Present always there', () => {
    const toolbar = open(width());
    expect(toolbar.scrollWidth).toBeLessThanOrEqual(toolbar.clientWidth);
    for (const button of toolbar.querySelectorAll('button')) {
      if (button.closest('[role="toolbar"][aria-label="More tools"]')) continue;
      expect(pressable(button), nameOf(button)).toBe(true);
    }
    for (const name of ['Undo', 'Redo', 'Present', ...(layout === 'tablet' ? ['Properties'] : [])]) {
      expect(pressable(within(toolbar).getByRole('button', { name })), name).toBe(true);
    }
  });

  it('keeps every other control under More tools', async () => {
    const user = userEvent.setup();
    const toolbar = open(width());
    const onRow = namesIn(toolbar);
    await user.click(within(toolbar).getByRole('button', MORE));
    const tray = await screen.findByRole('toolbar', MORE);
    const inTray = namesIn(tray);
    const hidden = everything.filter((name) => !onRow.includes(name) && name !== 'Properties');
    expect(hidden.length).toBeGreaterThan(0);
    expect(inTray).toEqual(expect.arrayContaining(hidden));
    for (const button of tray.querySelectorAll('button')) expect(pressable(button), nameOf(button)).toBe(true);
  });
});

describe('a picker in the tray', () => {
  it('opens over the tray and adds what is picked', async () => {
    const user = userEvent.setup();
    const onDeckChange = vi.fn();
    const toolbar = open(660, 800, { deck, defaultDeck: undefined, onDeckChange });
    await user.click(within(toolbar).getByRole('button', MORE));
    const tray = await screen.findByRole('toolbar', MORE);
    await user.click(within(tray).getByTitle('Add chart'));
    const menu = await screen.findByRole('menu', { name: 'Chart type' });
    await user.click(within(menu).getAllByRole('menuitem')[0]);
    await waitFor(() => expect(onDeckChange).toHaveBeenCalled());
  });
});
