// The context menu must be a floating panel at the pointer (UI-SHADCN PR-3, review U1).
//
// The deleted `.ctx` rules carried the positioning; when it moved into the component the menu became a
// static block that docked under the canvas and pushed the status bar up. This test opens it at a known
// point and asserts geometry, not classes: position, width, icon containment, viewport clamp, and that
// the chrome around it has not moved.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';

import mainCss from '../packages/react/src/styles/main.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';
import { StagecraftEditor } from '../packages/react/src/StagecraftEditor.jsx';
import { SAMPLE_DECK } from '@stagecraft/core/data/deck.js';

// The editor's own stylesheets, in the shipped order — the geometry under test is theirs.
beforeAll(() => {
  for (const text of [uiCss, mainCss]) {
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
