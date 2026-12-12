// A list that opens, or redraws, under a pointer the user isn't moving must keep its keyboard row. Chromium
// replays a mouse move at the resting pointer after a layout change, so a row that takes the highlight on
// mouseenter steals it from the keyboard (B2, and the same handler in the context menu and command palette).
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from 'vitest/browser';

import { injectChromeSheets, parkPointer } from './helpers/chromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import { Menu } from '../packages/react/src/components/ui/Primitives.jsx';
import { CommandPalette } from '../packages/react/src/components/ui/CommandPalette.jsx';

beforeAll(() => injectChromeSheets(slidesCss));
beforeEach(parkPointer);
afterEach(cleanup);

// Measure before the list goes away: a detached row has an empty box.
const centre = element => {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
};
const rest = async position => {
  await userEvent.hover(document.documentElement, {
    position,
    force: true,
  });
};
// The replayed move lands on the next frame after layout.
const frames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

describe('lists opened under a resting pointer', () => {
  const items = ['Cut', 'Copy', 'Paste', 'Delete'].map(label => ({ label, onClick: () => {} }));
  const menu = () => render(
    <div className="stagecraft-editor" data-theme="light" style={{ position: 'relative', height: 400 }}>
      <Menu label="Element" items={items} style={{ left: 40, top: 40 }} onClose={() => {}} />
    </div>,
  );

  it('keeps the context menu on its first row, and follows the pointer once it moves', async () => {
    const first = menu();
    const at = centre(screen.getByRole('menuitem', { name: 'Delete' }));
    first.unmount();
    await rest(at);
    menu();
    await frames();
    const list = screen.getByRole('menu', { name: 'Element' });
    const row = name => screen.getByRole('menuitem', { name });
    expect(list).toHaveAttribute('aria-activedescendant', row('Cut').id);
    // One row looks chosen: the row under the resting pointer paints like any idle row.
    const fill = name => getComputedStyle(row(name)).backgroundColor;
    expect(fill('Delete')).toBe(fill('Paste'));
    expect(fill('Cut')).not.toBe(fill('Paste'));
    await userEvent.hover(row('Copy'));
    expect(list).toHaveAttribute('aria-activedescendant', row('Copy').id);
  });

  const commands = ['Add slide', 'Duplicate slide', 'Delete slide', 'Present'].map((label, i) => ({ id: `c${i}`, label, run: () => {} }));
  const palette = () => render(
    <div className="stagecraft-editor" data-theme="light">
      <CommandPalette getCommands={query => commands.filter(c => c.label.toLowerCase().includes(query.toLowerCase()))} onClose={() => {}} />
    </div>,
  );

  it('keeps the command palette on its first command, and follows the pointer once it moves', async () => {
    const first = palette();
    const at = centre(await screen.findByRole('option', { name: 'Present' }));
    first.unmount();
    await rest(at);
    palette();
    await frames();
    const option = name => screen.getByRole('option', { name });
    expect(option('Add slide')).toHaveAttribute('aria-selected', 'true');
    expect(option('Present')).toHaveAttribute('aria-selected', 'false');
    const fill = name => getComputedStyle(option(name)).backgroundColor;
    expect(fill('Present')).toBe(fill('Delete slide'));
    expect(fill('Add slide')).not.toBe(fill('Delete slide'));
    await userEvent.hover(option('Duplicate slide'));
    expect(option('Duplicate slide')).toHaveAttribute('aria-selected', 'true');
  });

  // A pointer that only shifts inside the row it is already over hasn't chosen anything new.
  const nudge = async element => {
    const box = element.getBoundingClientRect();
    await userEvent.hover(element, { position: { x: box.width / 2 + 3, y: box.height / 2 } });
  };

  it('keeps a context menu arrow move when the pointer only shifts within its row', async () => {
    menu();
    const list = screen.getByRole('menu', { name: 'Element' });
    const row = name => screen.getByRole('menuitem', { name });
    await userEvent.hover(row('Copy'));
    expect(list).toHaveAttribute('aria-activedescendant', row('Copy').id);
    await userEvent.keyboard('{ArrowDown}');
    expect(list).toHaveAttribute('aria-activedescendant', row('Paste').id);
    await nudge(row('Copy'));
    expect(list).toHaveAttribute('aria-activedescendant', row('Paste').id);
    await userEvent.hover(row('Delete'));
    expect(list).toHaveAttribute('aria-activedescendant', row('Delete').id);
  });

  it('keeps a command palette arrow move when the pointer only shifts within its row', async () => {
    palette();
    const option = name => screen.getByRole('option', { name });
    await userEvent.hover(await screen.findByRole('option', { name: 'Duplicate slide' }));
    expect(option('Duplicate slide')).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{ArrowDown}');
    expect(option('Delete slide')).toHaveAttribute('aria-selected', 'true');
    await nudge(option('Duplicate slide'));
    expect(option('Delete slide')).toHaveAttribute('aria-selected', 'true');
    await userEvent.hover(option('Present'));
    expect(option('Present')).toHaveAttribute('aria-selected', 'true');
  });

  it('lets the pointer take a command that a filter hid and brought back under it', async () => {
    palette();
    const option = name => screen.getByRole('option', { name });
    await userEvent.hover(await screen.findByRole('option', { name: 'Delete slide' }));
    expect(option('Delete slide')).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('x');
    expect(screen.queryByRole('option')).toBeNull();
    await userEvent.keyboard('{Backspace}');
    expect(option('Add slide')).toHaveAttribute('aria-selected', 'true');
    await nudge(option('Delete slide'));
    expect(option('Delete slide')).toHaveAttribute('aria-selected', 'true');
  });
});
