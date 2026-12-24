// The editor toolbar at every width (Figma: Tablet · Editor, Desktop · Editor): the row fits, and scrolls only when
// what always stays on it (and what the host adds) does not.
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
import { boxOf, hitAtMiddle, inside } from './helpers/hitTest.js';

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
// Pressable: a box big enough to aim at, and a press at its middle lands on it. A disabled control takes no pointer
// events, so a press there reaches what is under it; it is checked for being drawn inside its container instead.
function pressable(node) {
  const box = boxOf(node);
  if (box.width < 24 || box.height < 24) return false;
  if (node.disabled) return inside(box, boxOf(node.closest('.toolbar, [role="group"][aria-label="More tools"]')));
  return hitAtMiddle(node);
}
const nameOf = (button) => button.getAttribute('aria-label') || button.title || button.textContent.trim();
const namesIn = (node) => [...node.querySelectorAll('button')].map(nameOf);
const MORE = { name: 'More tools' };

// Every control the toolbar has when there is room for all of them, and the width they take, rounded down: the
// width is fractional where the fonts make it so, and "1 px short" must be at least a whole pixel short.
let everything;
let natural;
beforeAll(() => {
  const toolbar = open(1600);
  everything = namesIn(toolbar);
  natural = Math.floor(toolbar.clientWidth - toolbar.querySelector('.spacer').getBoundingClientRect().width);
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
      if (button.closest('[role="group"][aria-label="More tools"]')) continue;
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
    const tray = await screen.findByRole('group', MORE);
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
    const tray = await screen.findByRole('group', MORE);
    await user.click(within(tray).getByTitle('Add chart'));
    const menu = await screen.findByRole('menu', { name: 'Chart type' });
    await user.click(within(menu).getAllByRole('menuitem')[0]);
    await waitFor(() => expect(onDeckChange).toHaveBeenCalled());
  });
});

// Just short of room, the last group to go and More tools trade places: the row must settle, not flip between them.
describe('a pixel or a few short of room', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('settles %i px short, with the row fitting', (short) => {
    const errors = vi.spyOn(console, 'error');
    const toolbar = open(natural - short);
    expect(toolbar.scrollWidth).toBeLessThanOrEqual(toolbar.clientWidth);
    expect(within(toolbar).getByRole('button', MORE)).toBeTruthy();
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});

describe('when the room changes', () => {
  const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

  it('brings every group back as the window widens, and sends them away again as it narrows', async () => {
    const toolbar = open(660);
    const host = toolbar.closest('.stagecraft-editor').parentElement;
    expect(within(toolbar).getByRole('button', MORE)).toBeTruthy();
    host.style.width = '1600px';
    await settle();
    await waitFor(() => expect(within(toolbar).queryByRole('button', MORE)).toBeNull());
    expect(namesIn(toolbar)).toEqual(everything);
    host.style.width = '1024px';
    await settle();
    await waitFor(() => expect(toolbar.scrollWidth).toBeLessThanOrEqual(toolbar.clientWidth));
    expect(within(toolbar).getByRole('button', MORE)).toBeTruthy();
  });

  it('closes the tray when everything is back on the row', async () => {
    const user = userEvent.setup();
    const toolbar = open(1024);
    const host = toolbar.closest('.stagecraft-editor').parentElement;
    await user.click(within(toolbar).getByRole('button', MORE));
    await screen.findByRole('group', MORE);
    host.style.width = '1600px';
    await waitFor(() => expect(screen.queryByRole('group', MORE)).toBeNull());
    host.style.width = '1024px';
    await waitFor(() => expect(within(toolbar).getByRole('button', MORE)).toHaveAttribute('aria-expanded', 'false'));
  });
});

describe('the tray', () => {
  it('closes once a control in it has acted, and stays open while a picker in it is open', async () => {
    const user = userEvent.setup();
    const onOpenExport = vi.fn();
    const toolbar = open(660, 800, { onOpenExport });
    await user.click(within(toolbar).getByRole('button', MORE));
    let tray = await screen.findByRole('group', MORE);
    await user.click(within(tray).getByTitle('Add chart'));
    expect(await screen.findByRole('menu', { name: 'Chart type' })).toBeTruthy();
    expect(screen.getByRole('group', MORE)).toBeTruthy();
    await user.keyboard('{Escape}');
    tray = screen.getByRole('group', MORE);
    await user.click(within(tray).getByRole('button', { name: 'Export' }));
    expect(onOpenExport).toHaveBeenCalled();
    expect(screen.queryByRole('group', MORE)).toBeNull();
  });

  // The table size grid commits from its own key and touch handlers, with no click for the tray to see.
  it('closes when a table size is picked from the keyboard', async () => {
    const user = userEvent.setup();
    const toolbar = open(660, 800);
    await user.click(within(toolbar).getByRole('button', MORE));
    const tray = await screen.findByRole('group', MORE);
    await user.click(within(tray).getByTitle('Add table'));
    await screen.findByRole('grid');
    await user.keyboard('{ArrowRight}{ArrowDown}{Enter}');
    await waitFor(() => expect(document.querySelectorAll('.canvas-area .el-hit').length).toBe(1));
    expect(screen.queryByRole('group', MORE)).toBeNull();
  });
});


describe('what the host adds or puts on the row', () => {
  const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const editor = (props) => (
    <div style={{ position: 'fixed', left: 0, top: 0, width: 700, height: 800, overflow: 'hidden' }}>
      <StagecraftEditor defaultDeck={deck} onPresent={() => {}} style={{ height: '100%' }} {...props} />
    </div>
  );

  it('brings back actions the host adds after the row has settled, once there is room', async () => {
    const view = render(editor({}));
    view.rerender(editor({ onOpenExport: () => {}, onComment: () => {} }));
    const toolbar = view.container.querySelector('.toolbar');
    toolbar.closest('.stagecraft-editor').parentElement.style.width = '1440px';
    await settle();
    await waitFor(() => expect(within(toolbar).queryByRole('button', MORE)).toBeNull());
    expect(pressable(within(toolbar).getByRole('button', { name: 'Export' }))).toBe(true);
  });

  it('lets the row scroll to Present when what always stays does not fit', async () => {
    const view = render(editor({ slots: { toolbarExtras: <div data-testid="wide-extra" style={{ width: 900, flex: 'none' }} /> } }));
    const toolbar = view.container.querySelector('.toolbar');
    await settle();
    // A script can scroll a clipped box; a finger can only scroll one whose overflow scrolls.
    expect(toolbar.scrollWidth).toBeGreaterThan(toolbar.clientWidth);
    expect(getComputedStyle(toolbar).overflowX).toBe('auto');
    toolbar.scrollLeft = toolbar.scrollWidth;
    expect(pressable(within(toolbar).getByRole('button', { name: 'Present' }))).toBe(true);
  });
});

describe('focus in the tray', () => {
  it('goes back to More tools when a control in the tray acts from the keyboard', async () => {
    const user = userEvent.setup();
    const toolbar = open(660);
    const more = within(toolbar).getByRole('button', MORE);
    more.focus();
    await user.keyboard('{Enter}');
    const tray = await screen.findByRole('group', MORE);
    within(tray).getByRole('button', { name: 'Export' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('group', MORE)).toBeNull();
    expect(document.activeElement).toBe(within(toolbar).getByRole('button', MORE));
  });

  it('goes back to More tools when Escape closes the tray', async () => {
    const user = userEvent.setup();
    const toolbar = open(660);
    await user.click(within(toolbar).getByRole('button', MORE));
    const tray = await screen.findByRole('group', MORE);
    within(tray).getAllByRole('button')[0].focus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('group', MORE)).toBeNull();
    expect(document.activeElement).toBe(within(toolbar).getByRole('button', MORE));
  });
});
