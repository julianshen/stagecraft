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

  fireEvent.click(trigger);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByText('Cover')).toBeNull();

  fireEvent.click(trigger);
  act(() => { fireEvent.mouseDown(document.body); });
  expect(screen.queryByText('Cover')).toBeNull();
});
