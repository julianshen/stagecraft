import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

import { Popover, PopoverContent, PopoverTrigger } from './popover.jsx';

const Harness = ({ onOutside } = {}) => {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={next => { setOpen(next); onOutside?.(next); }}>
      <PopoverTrigger><button type="button">Layout</button></PopoverTrigger>
      <PopoverContent><span>Cover</span></PopoverContent>
    </Popover>
  );
};

afterEach(cleanup);

it('opens on the trigger and closes on a second press (not reopen)', () => {
  render(<Harness />);
  const trigger = screen.getByRole('button', { name: 'Layout' });
  expect(trigger.getAttribute('aria-expanded')).toBe('false');

  fireEvent.click(trigger);
  expect(screen.getByText('Cover')).toBeTruthy();
  expect(trigger.getAttribute('aria-expanded')).toBe('true');

  // The regression this pins: the outside-mousedown handler used to fire on the trigger too, closing the
  // panel and letting the same click reopen it, so the popover never closed.
  fireEvent.mouseDown(trigger);
  fireEvent.click(trigger);
  expect(screen.queryByText('Cover')).toBeNull();
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
});

it('closes on Escape and on a press outside', () => {
  render(<Harness />);
  const trigger = screen.getByRole('button', { name: 'Layout' });

  // Escape is handled by the content's own handler; an outside *press* needs a real PointerEvent, which
  // jsdom does not implement — that half lives in tests/ui-floating-surfaces.browser.test.jsx.
  fireEvent.click(trigger);
  fireEvent.keyDown(screen.getByText('Cover'), { key: 'Escape' });
  expect(screen.queryByText('Cover')).toBeNull();

  fireEvent.click(trigger);
  act(() => { fireEvent.mouseDown(document.body); });
  expect(screen.queryByText('Cover')).toBeNull();
});

it('keeps the ARIA the caller puts on the trigger', () => {
  const Harness = () => {
    const [open, setOpen] = useState(false);
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger><button type="button" aria-haspopup="menu" aria-controls="panel">Layout</button></PopoverTrigger>
        <PopoverContent><span>Cover</span></PopoverContent>
      </Popover>
    );
  };
  render(<Harness />);
  const trigger = screen.getByRole('button', { name: 'Layout' });
  // Seven callers pass "menu"; the primitive used to overwrite it with "true" after their props.
  expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
  expect(trigger.getAttribute('aria-controls')).toBe('panel');
});
