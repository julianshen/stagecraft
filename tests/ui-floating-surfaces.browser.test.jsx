// Floating surfaces must float (UI-SHADCN stack review, S1/S2).
//
// Two regressions shipped because no test asserted *position*: the command palette rendered as a block under
// the status bar with no scrim, and toolbar popovers anchored to the editor root instead of their trigger.
// Geometry only — a class name is not evidence that a panel is where it belongs.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

import mainCss from '../packages/react/src/styles/main.css?raw';
import uiCss from '../packages/react/src/styles/ui.css?raw';
import { Popover, PopoverContent, PopoverTrigger } from '../packages/react/src/ui/popover.jsx';

beforeAll(() => {
  for (const text of [uiCss, mainCss]) {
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
});
