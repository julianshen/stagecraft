// The context menu must be a floating panel at the pointer (UI-SHADCN PR-3, review U1).
//
// The deleted `.ctx` rules carried the positioning; when it moved into the component the menu became a
// static block that docked under the canvas and pushed the status bar up. This test opens it at a known
// point and asserts geometry, not classes: position, width, icon containment, viewport clamp, and that
// the chrome around it has not moved.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { useState } from 'react';

import { Menu } from '../packages/react/src/components/ui/Primitives.jsx';

import { editorChromeCss } from './helpers/editorChromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';
import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';

// The editor's own stylesheets, in the shipped order — the geometry under test is theirs.
beforeAll(() => {
  for (const text of [uiCss, editorChromeCss, slidesCss]) {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.append(style);
  }
});

afterEach(cleanup);

// Pin the editor to the viewport origin: the browser harness page is small (414x896) and the assertions
// are about the editor's own layout, not the harness's.
function mount() {
  const utils = render(
    <div style={{ position: 'fixed', inset: 0 }}>
      <StagecraftEditor defaultDeck={SAMPLE_DECK} style={{ height: '100%' }} />
    </div>,
  );
  const area = utils.container.querySelector('.canvas-area');
  const statusbar = utils.container.querySelector('.statusbar');
  return { ...utils, area, statusbar };
}

const openAt = (area, offsetX, offsetY) => {
  const rect = area.getBoundingClientRect();
  const clientX = rect.left + offsetX;
  const clientY = rect.top + offsetY;
  fireEvent.contextMenu(area, { clientX, clientY, bubbles: true });
  const menu = document.querySelector('.ctx');
  expect(menu).toBeTruthy();
  return { menu, rect, clientX, clientY };
};

describe('context menu geometry', () => {
  it('opens at the pointer, floats above the canvas, and leaves the chrome alone', () => {
    const { area, statusbar } = mount();
    const statusBefore = statusbar.getBoundingClientRect();
    const { menu, clientX, clientY } = openAt(area, 40, 40);
    const box = menu.getBoundingClientRect();

    // At the pointer — or shifted by exactly as much as it takes to stay inside the viewport (the
    // harness is 414 px wide, narrower than the editor's rails, so the horizontal clamp does fire).
    const expectedLeft = Math.min(clientX, window.innerWidth - 8 - box.width);
    expect(Math.abs(box.left - expectedLeft)).toBeLessThanOrEqual(2);
    expect(Math.abs(box.top - clientY)).toBeLessThanOrEqual(2);
    // A menu, not a full-width block.
    expect(box.width).toBeGreaterThanOrEqual(200);
    expect(box.width).toBeLessThanOrEqual(280);
    // Not a full-bleed block: narrower than the viewport it floats in.
    expect(box.width).toBeLessThan(window.innerWidth - 16);
    // Floating: painted above the editor, not stacked under it.
    expect(Number(getComputedStyle(menu).zIndex)).toBeGreaterThan(0);
    expect(getComputedStyle(menu).position).toBe('absolute');

    // Nothing around it moved: the status bar keeps its place, the canvas keeps its height.
    const statusAfter = statusbar.getBoundingClientRect();
    expect(Math.round(statusAfter.top)).toBe(Math.round(statusBefore.top));
    expect(Math.round(statusAfter.bottom)).toBe(Math.round(statusBefore.bottom));

    // Every row's icon sits inside that row's box (the clipping the review caught).
    for (const row of menu.querySelectorAll('.ctx-item')) {
      const rowBox = row.getBoundingClientRect();
      for (const icon of row.querySelectorAll('.ico')) {
        const iconBox = icon.getBoundingClientRect();
        expect(iconBox.left).toBeGreaterThanOrEqual(rowBox.left - 0.5);
        expect(iconBox.right).toBeLessThanOrEqual(rowBox.right + 0.5);
      }
      expect(rowBox.right).toBeLessThanOrEqual(box.right + 0.5);
    }
  });

  it('stays inside the viewport when opened near the right and bottom edges', () => {
    const { area } = mount();
    const rect = area.getBoundingClientRect();
    const { menu } = openAt(area, rect.width - 12, rect.height - 12);
    const box = menu.getBoundingClientRect();
    expect(box.right).toBeLessThanOrEqual(window.innerWidth);
    expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
  });

  it('moves its focus row without using the accent colour', () => {
    const { area } = mount();
    const { menu } = openAt(area, 40, 40);
    const rows = [...menu.querySelectorAll('.ctx-item')];
    expect(rows.length).toBeGreaterThan(1);
    const active = rows.find(row => row.className.includes('bg-accent'));
    expect(active).toBeTruthy();
    // The highlight is the neutral surface (bg-accent = --bg-3), not the accent wash or accent text.
    expect(active.className).not.toContain('accent-wash');
    expect(active.className).not.toContain('text-primary');
    expect(menu.getAttribute('role')).toBe('menu');
  });
});

// Codex's PR-3 review (P2): the menu was a div with role="menu" and role="menuitem" children that were all
// tabIndex={-1}, focus parked on the container, and arrows moving only a highlight — so nothing was named
// and nothing was announced as it moved. These cases pin the two missing halves: a name, and an active item
// exposed to assistive technology.
describe('context menu semantics', () => {
  const announced = menu => {
    const id = menu.getAttribute('aria-activedescendant');
    expect(id).toBeTruthy();
    const row = document.getElementById(id);
    // The active id always names a real menuitem, never a header or a separator.
    expect(row).toBeTruthy();
    expect(row.getAttribute('role')).toBe('menuitem');
    expect(menu.contains(row)).toBe(true);
    return row;
  };

  it('names the menu and announces the active row through aria-activedescendant', () => {
    const { area } = mount();
    const { menu } = openAt(area, 40, 40);

    const label = menu.getAttribute('aria-label');
    expect(label).toBe('Canvas actions');
    expect(screen.getByRole('menu', { name: 'Canvas actions' })).toBe(menu);

    // Focus stays on the menu (the container owns the key handling), and the row is announced.
    expect(document.activeElement).toBe(menu);
    const first = announced(menu);
    expect(first.hasAttribute('data-highlighted')).toBe(true);

    // Arrows move the announced item, and exactly one row stays highlighted.
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    const second = announced(menu);
    expect(second).not.toBe(first);
    expect(first.hasAttribute('data-highlighted')).toBe(false);
    expect(menu.querySelectorAll('[data-highlighted]')).toHaveLength(1);
    expect(second.hasAttribute('data-highlighted')).toBe(true);

    // Home / End land on the first and last actionable row.
    fireEvent.keyDown(menu, { key: 'End' });
    expect(announced(menu)).toBe([...menu.querySelectorAll('[role="menuitem"]')].at(-1));
    fireEvent.keyDown(menu, { key: 'Home' });
    expect(announced(menu)).toBe(menu.querySelector('[role="menuitem"]'));

    // Wrapping backwards from the first row skips headers and separators.
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(announced(menu)).toBe([...menu.querySelectorAll('[role="menuitem"]')].at(-1));
  });

  it('never activates a header or a separator', () => {
    const items = [
      { header: 'Edit' },
      { label: 'Cut', onClick: () => {} },
      '-',
      { label: 'Copy', onClick: () => {} },
      { label: 'Paste', onClick: () => {} },
      '-',
    ];
    const { container } = render(<Menu items={items} style={{ left: 0, top: 0 }} onClose={() => {}} label="Selection actions" />);
    const menu = container.querySelector('[role="menu"]');
    expect(screen.getByRole('menu', { name: 'Selection actions' })).toBe(menu);
    expect(menu.querySelectorAll('[role="separator"]')).toHaveLength(2);
    expect(menu.querySelectorAll('[role="menuitem"]')).toHaveLength(3);

    // Down through every row: the announced id is always one of the three menuitems.
    const seen = new Set();
    for (let i = 0; i < 6; i += 1) {
      fireEvent.keyDown(menu, { key: 'ArrowDown' });
      seen.add(announced(menu).textContent);
    }
    expect([...seen].sort()).toEqual(['Copy', 'Cut', 'Paste']);
  });

  it('keeps focus on an outside input when a pointer press dismisses the menu', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [open, setOpen] = useState(false);
      return <div onClick={event => {
        if (event.target.matches('input')) setOpen(false);
      }}>
        <button type="button" onClick={() => setOpen(true)}>Open menu</button>
        <input aria-label="Inspector field" />
        {open && <Menu items={[{ label: 'Copy' }]} style={{ left: 0, top: 0 }} onClose={() => setOpen(false)} label="Actions" />}
      </div>;
    }

    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open menu' });
    const input = screen.getByRole('textbox', { name: 'Inspector field' });
    await user.click(opener);
    await screen.findByRole('menu', { name: 'Actions' });

    await user.click(input);
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'Actions' })).toBeNull());
    expect(document.activeElement).toBe(input);
  });

  it('returns focus to the opener when Escape closes the menu', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [open, setOpen] = useState(false);
      return <div>
        <button type="button" onClick={() => setOpen(true)}>Open menu</button>
        {open && <Menu items={[{ label: 'Copy' }]} style={{ left: 0, top: 0 }} onClose={() => setOpen(false)} label="Actions" />}
      </div>;
    }

    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open menu' });
    await user.click(opener);
    await screen.findByRole('menu', { name: 'Actions' });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'Actions' })).toBeNull());
    expect(opener).toHaveFocus();
  });
});
