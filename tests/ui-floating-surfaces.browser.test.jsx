// Floating surfaces must float (UI-SHADCN stack review, S1/S2).
//
// Two regressions shipped because no test asserted *position*: the command palette rendered as a block under
// the status bar with no scrim, and toolbar popovers anchored to the editor root instead of their trigger.
// Geometry only — a class name is not evidence that a panel is where it belongs.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import { editorChromeCss } from './helpers/editorChromeCss.js';
import slidesCss from '../packages/react/src/styles/slides.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';
import { Popover, PopoverContent, PopoverTrigger } from '../packages/react/src/ui/popover.jsx';
import TableSizePicker from '../packages/react/src/components/editor/menus/TableSizePicker.jsx';
import { CommandPalette } from '../packages/react/src/components/ui/CommandPalette.jsx';

beforeAll(() => {
  for (const text of [uiCss, editorChromeCss, slidesCss]) {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.append(style);
  }
});
afterEach(cleanup);

const TOOLBAR_ROW = { position: 'fixed', left: 120, top: 90, display: 'flex', gap: 8 };

describe('toolbar popover anchoring', () => {
  const Harness = () => {
    const [open, setOpen] = useState(false);
    return (
      <div className="stagecraft-editor" data-theme="light">
        <div style={TOOLBAR_ROW}>
          <button type="button">Undo</button>
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger><button type="button">Layout</button></PopoverTrigger>
            <PopoverContent><span data-testid="panel">Cover</span></PopoverContent>
          </Popover>
          <button type="button">Redo</button>
        </div>
      </div>
    );
  };

  it('renders under its own trigger, inside the viewport', () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Layout' });
    fireEvent.click(trigger);
    const panel = screen.getByTestId('panel').parentElement;
    const triggerBox = trigger.getBoundingClientRect();
    const panelBox = panel.getBoundingClientRect();

    expect(getComputedStyle(panel).position).toBe('fixed');
    // Below the trigger it belongs to, and horizontally aligned with it — not with the editor root.
    expect(panelBox.top).toBeGreaterThanOrEqual(triggerBox.bottom);
    expect(Math.abs(panelBox.left - triggerBox.left)).toBeLessThanOrEqual(1);
    // Inside the viewport.
    expect(panelBox.left).toBeGreaterThanOrEqual(0);
    expect(panelBox.right).toBeLessThanOrEqual(window.innerWidth + 1);
    expect(panelBox.bottom).toBeLessThanOrEqual(window.innerHeight + 1);
  });

  it('closes on an outside press (a real pointer sequence)', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Layout' }));
    expect(screen.getByTestId('panel')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.queryByTestId('panel')).toBeNull();
  });
});

// The table size picker is the one toolbar picker whose panel had no shot and no geometry case (B1).
describe('table size picker', () => {
  it('opens its grid under its own trigger, inside the viewport', async () => {
    const { container } = render(
      <div className="stagecraft-editor" data-theme="light">
        <div style={{ position: 'fixed', left: 140, top: 96, display: 'flex' }}>
          <TableSizePicker onPick={() => {}} />
        </div>
      </div>,
    );
    const trigger = container.querySelector('button[title="Add table"]');
    expect(trigger).toBeTruthy();
    fireEvent.click(trigger);
    expect(await screen.findByRole('status')).toHaveTextContent('1 × 1 table');
    const panel = screen.getByRole('grid', { name: 'Insert table size' });
    const triggerBox = trigger.getBoundingClientRect();
    const panelBox = panel.getBoundingClientRect();
    expect(panelBox.top).toBeGreaterThanOrEqual(triggerBox.bottom - 1);
    expect(panelBox.left).toBeGreaterThanOrEqual(0);
    expect(panelBox.right).toBeLessThanOrEqual(window.innerWidth + 1);
    expect(panelBox.bottom).toBeLessThanOrEqual(window.innerHeight + 1);
    expect(panel.querySelectorAll('[role="gridcell"]').length).toBe(64);
  });
});

// R7: the palette's placement test went with the `placement` variant move; the contract still matters.
describe('command palette placement', () => {
  it('is fixed near the top, and its scrim covers the viewport', () => {
    render(
      <div className="stagecraft-editor" data-theme="light">
        <CommandPalette getCommands={() => [{ id: 'a', label: 'Add slide', run: () => {} }]} onClose={() => {}} />
      </div>,
    );
    const dialog = screen.getByRole('dialog');
    const box = dialog.getBoundingClientRect();
    expect(getComputedStyle(dialog).position).toBe('fixed');
    expect(box.top).toBeLessThan(window.innerHeight / 2);
    expect(Math.abs(box.left - (window.innerWidth - box.width) / 2)).toBeLessThanOrEqual(2);
    const scrim = document.querySelector('.bg-scrim');
    expect(scrim).toBeTruthy();
    expect(getComputedStyle(scrim).position).toBe('fixed');
  });
});
