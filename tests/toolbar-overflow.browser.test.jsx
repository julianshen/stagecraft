// The editor toolbar at every width (Figma: Tablet · Editor, Desktop · Editor): the row fits, and scrolls only when
// what always stays on it (and what the host adds) does not.
// Groups that do not fit move, least used first, behind More tools (⋯), whose tray holds the same controls;
// Undo and Redo, Properties on a tablet, and Present stay on the row. Checked in a real browser with the
// shipped stylesheets, by hit-testing where a press would land.
import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { page } from 'vitest/browser';

import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { Popover, PopoverContent, PopoverTrigger } from '../packages/react/src/ui/popover.jsx';
import { injectChromeSheets } from './helpers/chromeCss.js';
import { useDesktopPage, usePageSize } from './helpers/desktopPage.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import { boxOf, hitAtMiddle, inside } from './helpers/hitTest.js';
import { handleCount } from './helpers/slideStage.js';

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
// The Touch density's sizes (main.css, `pointer: coarse`), set here because the test browser has a mouse.
const TOUCH = { '--ctrl-h': '44px', '--ctrl-h-sm': '36px', '--ctrl-h-lg': '52px', '--topbar-h': '48px', '--toolbar-h': '48px', '--statusbar-h': '48px', '--left-w': '240px', '--right-w': '312px', '--pane-pad': '16px 16px', '--swatch-gap': '16px' };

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
    // Layout and Theme show their value on the row, and their name before it in the tray.
    for (const name of hidden) expect(inTray.some((shownName) => shownName === name || shownName.endsWith(` ${name}`)), name).toBe(true);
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

  it('stays open when a tool that is not built yet is pressed, by pointer or from the keyboard', async () => {
    const user = userEvent.setup();
    const toolbar = open(660);
    await user.click(within(toolbar).getByRole('button', MORE));
    const tray = await screen.findByRole('group', MORE);
    const soon = within(tray).getByRole('button', { name: /Animation timeline/ });
    expect(soon).toHaveAttribute('aria-disabled', 'true');
    await user.click(soon);
    expect(screen.getByRole('group', MORE)).toBe(tray);
    soon.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('group', MORE)).toBe(tray);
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
    await waitFor(() => expect(handleCount()).toBe(8));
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

// A finger never sees a tooltip, so in the tray every control shows its name beside its icon (Figma: Tablet · Editor ·
// portrait, More tools open). On the row the same controls stay icons.
describe('the names in the tray', () => {
  const shown = (button) => button.innerText.trim().split('\n')[0].trim();
  // Every piece of text in the button is drawn whole, inside the button.
  const whole = (button) => [...button.querySelectorAll('span')].filter((span) => span.textContent.trim() && !span.children.length)
    .every((span) => span.scrollWidth <= span.clientWidth && inside(boxOf(span), boxOf(button)));
  async function openTray(width, height, props) {
    const toolbar = open(width, height, props);
    await userEvent.setup().click(within(toolbar).getByRole('button', MORE));
    return screen.findByRole('group', MORE);
  }

  it.each([[660, 800], [1024, 768]])('shows the name of every control, whole, at %i px', async (width, height) => {
    const tray = await openTray(width, height);
    const buttons = [...tray.querySelectorAll(':scope > [data-tray-part] > button')];
    expect(buttons.length).toBeGreaterThan(8);
    for (const button of buttons) {
      expect(shown(button), nameOf(button)).not.toBe('');
      // A control named by a label or a tooltip shows that name, without its shortcut.
      if (button.getAttribute('aria-label') || button.title) expect(nameOf(button).startsWith(shown(button)), `${nameOf(button)} shows "${shown(button)}"`).toBe(true);
      expect(whole(button), nameOf(button)).toBe(true);
      expect(inside(boxOf(button), boxOf(tray)), nameOf(button)).toBe(true);
    }
  });

  it('keeps the shortcut out of the name it shows, and says what is coming soon', async () => {
    const tray = await openTray(1024, 768);
    expect(shown(within(tray).getByRole('button', { name: /^Bring to front/ }))).toBe('Bring to front');
    const soon = within(tray).getByRole('button', { name: /^Version history/ });
    expect(shown(soon)).toBe('Version history');
    expect(soon.querySelector('.soon-tag')).not.toBeNull();
  });

  // The narrowest tablet at touch sizes, with a host's own control taking room on the row: the drawing tools, Layout
  // and Theme are in the tray as well.
  it('names the tools, Layout and Theme when they are in the tray too', async () => {
    const tray = await openTray(660, 900, { style: { height: '100%', ...TOUCH }, slots: { toolbarExtras: <div style={{ width: 260, flex: 'none' }} /> } });
    const parts = [...tray.querySelectorAll(':scope > [data-tray-part]')].map((part) => part.dataset.trayPart);
    expect(parts).toEqual(expect.arrayContaining(['tools', 'design']));
    const names = [...tray.querySelectorAll(':scope > [data-tray-part] > button')].map(shown);
    expect(names).toEqual(expect.arrayContaining(['Select', 'Shapes', 'Text box', 'Image', 'Pen', 'Components', 'Layout', 'Theme']));
    for (const button of tray.querySelectorAll(':scope > [data-tray-part] > button')) {
      expect(boxOf(button).height, nameOf(button)).toBeGreaterThanOrEqual(44);
      expect(whole(button), nameOf(button)).toBe(true);
      expect(pressable(button), nameOf(button)).toBe(true);
    }
    // The value of each is still there, after its name.
    expect(within(tray).getByRole('button', { name: /^Theme/ }).textContent).toContain('Indigo');
  });

  it('leaves the same controls as icons on the row', () => {
    const toolbar = open(1600);
    for (const name of ['Align left', 'Auto-arrange', 'Components']) expect(within(toolbar).getByRole('button', { name }).innerText.trim(), name).toBe('');
    expect(within(toolbar).getByTitle('Add text').innerText.trim()).toBe('');
  });

  it.each([['portrait', 834, 1194], ['landscape', 1194, 834]])('is finger-sized and on screen on an iPad held %s', async (_, width, height) => {
    const tray = await openTray(width, height, { style: { height: '100%', ...TOUCH } });
    const box = boxOf(tray);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(width);
    expect(box.bottom).toBeLessThanOrEqual(height);
    for (const button of tray.querySelectorAll(':scope > [data-tray-part] > button')) {
      expect(boxOf(button).height, nameOf(button)).toBeGreaterThanOrEqual(44);
      expect(shown(button), nameOf(button)).not.toBe('');
      expect(whole(button), nameOf(button)).toBe(true);
      expect(pressable(button), nameOf(button)).toBe(true);
    }
  });
});

// A small window of an iPad, at touch sizes: the tray is taller than the room under its button.
describe('in a window too short for what opens', () => {
  const SHORT = { width: 660, height: 560 };
  usePageSize(SHORT.width, SHORT.height);
  async function openShort() {
    const toolbar = open(SHORT.width, SHORT.height, { style: { height: '100%', ...TOUCH } });
    const user = userEvent.setup();
    const more = within(toolbar).getByRole('button', MORE);
    await user.click(more);
    return { user, more, tray: await screen.findByRole('group', MORE) };
  }

  it('leaves More tools in reach, which closes the tray again', async () => {
    const { user, more, tray } = await openShort();
    expect(tray.scrollHeight).toBeGreaterThan(tray.clientHeight);
    expect(pressable(more)).toBe(true);
    expect(boxOf(tray).top).toBeGreaterThanOrEqual(boxOf(more).bottom);
    expect(boxOf(tray).bottom).toBeLessThanOrEqual(SHORT.height);
    await user.click(more);
    expect(screen.queryByRole('group', MORE)).toBeNull();
  });

  it('scrolls the tray to its last control, and keeps it there when the window moves', async () => {
    const { tray } = await openShort();
    const last = [...tray.querySelectorAll('button')].at(-1);
    expect(pressable(last)).toBe(false);
    tray.scrollTop = tray.scrollHeight;
    const scrolled = tray.scrollTop;
    expect(scrolled).toBeGreaterThan(0);
    act(() => { window.dispatchEvent(new Event('resize')); });
    await waitFor(() => expect(pressable(last)).toBe(true));
    expect(tray.scrollTop).toBe(scrolled);
  });

  // An iPad shows no scrollbar, and the tray can end just where a row does: a shade says there is more that way.
  it('shades the edge of the tray there is more beyond, and no other', async () => {
    const { tray } = await openShort();
    const edges = async () => {
      const image = new Image();
      image.src = `data:image/png;base64,${await page.screenshot({ element: tray, save: false })}`;
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      const light = (y) => ctx.getImageData(Math.round(image.width / 2), y, 1, 1).data[0];
      const plain = Math.max(light(8), light(image.height - 9)); // the tray's own colour, further in
      return { top: light(2) < plain - 8, bottom: light(image.height - 3) < plain - 8 };
    };
    expect(await edges()).toEqual({ top: false, bottom: true });
    tray.scrollTop = tray.scrollHeight;
    expect(await edges()).toEqual({ top: true, bottom: false });
  });

  it('opens a picker in the tray beside its button', async () => {
    const { user, tray } = await openShort();
    const chart = within(tray).getByTitle('Add chart');
    await user.click(chart);
    const menu = boxOf(await screen.findByRole('menu', { name: 'Chart type' })), button = boxOf(chart);
    expect(menu.top >= button.bottom || menu.bottom <= button.top).toBe(true);
    expect(menu.top).toBeGreaterThanOrEqual(0);
    expect(menu.bottom).toBeLessThanOrEqual(SHORT.height);
  });

  it.each([['below', 150], ['above', 380]])('opens a panel that fits on neither side %s its button, where there is more room', (side, top) => {
    render(
      <div className="stagecraft-editor">
        <Popover open onOpenChange={() => {}} label="Tall">
          <PopoverTrigger><button style={{ position: 'fixed', left: 20, top, width: 80, height: 30 }}>Open</button></PopoverTrigger>
          <PopoverContent role="group" aria-label="Tall"><div style={{ height: 900, width: 100 }} /></PopoverContent>
        </Popover>
      </div>,
    );
    const panel = boxOf(screen.getByRole('group', { name: 'Tall' })), button = boxOf(screen.getByRole('button', { name: 'Open' }));
    if (side === 'below') expect([panel.top, panel.bottom]).toEqual([button.bottom + 4, SHORT.height - 8]);
    else expect([panel.top, panel.bottom]).toEqual([8, button.top - 4]);
  });
});
